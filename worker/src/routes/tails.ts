import { createSolanaRpc, signature as toSignature } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { requireSession, type AppEnv } from '../session'
import { checkTailTx, type TailTx } from '../tails'

export const tails = new Hono<AppEnv>()
tails.use('*', requireSession)

/**
 * Records that the caller tailed a trade, after checking the swap on chain. The feed then shows
 * how many crewmates followed each move.
 */
tails.post('/', async (c) => {
  const body = await c.req.json<{ tradeId?: string; signature?: string }>()
  if (!body.tradeId || !body.signature) throw new HTTPException(400, { message: 'tradeId and signature are required.' })
  const trade = await c.env.DB.prepare('SELECT wallet, token_address, side, block_ts FROM trades WHERE id = ?')
    .bind(body.tradeId)
    .first<{ wallet: string; token_address: string; side: string; block_ts: number }>()
  if (!trade) throw new HTTPException(404, { message: 'Trade not found.' })
  if (trade.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't tail your own trade." })
  // Tails are a crew signal: only someone who shares a crew with the trader can add one.
  const shared = await c.env.DB.prepare(
    // The tailer must really be in the crew; the trader may be a member or a wallet it scouts.
    `SELECT 1 FROM crew_members a JOIN crew_members b ON a.crew_id = b.crew_id
     WHERE a.wallet = ? AND a.scouted_by IS NULL AND b.wallet = ? LIMIT 1`,
  )
    .bind(c.var.wallet, trade.wallet)
    .first()
  if (!shared) throw new HTTPException(403, { message: 'You can only tail trades from your crews.' })

  let sig: ReturnType<typeof toSignature>
  try {
    sig = toSignature(body.signature)
  } catch {
    throw new HTTPException(400, { message: 'That is not a Solana transaction signature.' })
  }
  let tx: TailTx
  try {
    tx = (await createSolanaRpc(c.env.SOLANA_RPC_URL)
      .getTransaction(sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .send()) as unknown as TailTx
  } catch {
    throw new HTTPException(503, { message: 'Could not reach Solana. Try again.' })
  }
  const check = checkTailTx(tx, c.var.wallet, trade)
  // Not indexed yet is worth retrying (503); anything else is final (400).
  if (!check.ok) throw new HTTPException(tx ? 400 : 503, { message: check.reason })

  const inserted = await c.env.DB.prepare('INSERT OR IGNORE INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(body.signature, c.var.wallet, body.tradeId, Date.now())
    .run()
  if (!inserted.meta.changes) {
    // Already recorded: fine if it was this same tail reported again (a retry), refused if the one
    // swap is being counted against a second trade.
    const prior = await c.env.DB.prepare('SELECT wallet, trade_id FROM tails WHERE tx_signature = ?')
      .bind(body.signature)
      .first<{ wallet: string; trade_id: string }>()
    if (prior && (prior.trade_id !== body.tradeId || prior.wallet !== c.var.wallet))
      throw new HTTPException(409, { message: 'That swap already counts as a tail of another trade.' })
  }
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM tails WHERE trade_id = ?').bind(body.tradeId).first<{ n: number }>()
  return c.json({ ok: true, tails: count?.n ?? 0 })
})
