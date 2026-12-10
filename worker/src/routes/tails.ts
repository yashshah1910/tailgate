import { createSolanaRpc, signature as toSignature } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ParsedTx } from '../kudos'
import { requireSession, type AppEnv } from '../session'
import { checkTailTx } from '../tails'

export const tails = new Hono<AppEnv>()
tails.use('*', requireSession)

/**
 * Records that the caller tailed a trade, after checking the swap on chain. The feed then shows
 * how many crewmates followed each move.
 */
tails.post('/', async (c) => {
  const body = await c.req.json<{ tradeId?: string; signature?: string }>()
  if (!body.tradeId || !body.signature) throw new HTTPException(400, { message: 'tradeId and signature are required.' })
  const trade = await c.env.DB.prepare('SELECT wallet, token_address FROM trades WHERE id = ?')
    .bind(body.tradeId)
    .first<{ wallet: string; token_address: string }>()
  if (!trade) throw new HTTPException(404, { message: 'Trade not found.' })
  if (trade.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't tail your own trade." })

  let sig: ReturnType<typeof toSignature>
  try {
    sig = toSignature(body.signature)
  } catch {
    throw new HTTPException(400, { message: 'That is not a Solana transaction signature.' })
  }
  let tx: ParsedTx | null
  try {
    tx = (await createSolanaRpc(c.env.SOLANA_RPC_URL)
      .getTransaction(sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .send()) as unknown as ParsedTx | null
  } catch {
    throw new HTTPException(503, { message: 'Could not reach Solana. Try again.' })
  }
  const check = checkTailTx(tx, c.var.wallet, trade.token_address)
  // Not indexed yet is worth retrying (503); anything else is final (400).
  if (!check.ok) throw new HTTPException(tx ? 400 : 503, { message: check.reason })

  await c.env.DB.prepare('INSERT OR IGNORE INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(body.signature, c.var.wallet, body.tradeId, Date.now())
    .run()
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM tails WHERE trade_id = ?').bind(body.tradeId).first<{ n: number }>()
  return c.json({ ok: true, tails: count?.n ?? 0 })
})
