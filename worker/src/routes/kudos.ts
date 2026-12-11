import { createSolanaRpc, signature as toSignature } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { checkKudosTx, type ParsedTx } from '../kudos'
import { requireSession, type AppEnv } from '../session'
import { sharesCrew } from './tails'

export const kudos = new Hono<AppEnv>()
kudos.use('*', requireSession)

/**
 * Where devnet kudos are checked. Solana's public endpoints can refuse calls from Workers, so a
 * provider's devnet is used when there is one: SOLANA_DEVNET_RPC_URL, else the mainnet key's
 * devnet twin at providers that offer one (Helius: same key, devnet host), else the public one.
 */
export function devnetRpcUrl(env: { SOLANA_RPC_URL?: string; SOLANA_DEVNET_RPC_URL?: string }) {
  if (env.SOLANA_DEVNET_RPC_URL) return env.SOLANA_DEVNET_RPC_URL
  try {
    const url = new URL(env.SOLANA_RPC_URL ?? '')
    if (url.hostname === 'mainnet.helius-rpc.com') {
      url.hostname = 'devnet.helius-rpc.com'
      return url.toString()
    }
  } catch {
    // No mainnet URL to derive from.
  }
  return 'https://api.devnet.solana.com'
}

/**
 * Records a kudos after checking its transaction on chain. The app signs and sends it
 * (memo, plus an SKR transfer on mainnet); the server only counts what it can verify.
 */
kudos.post('/', async (c) => {
  const body = await c.req.json<{ tradeId?: string; signature?: string; cluster?: 'mainnet' | 'devnet' }>()
  if (!body.tradeId || !body.signature) throw new HTTPException(400, { message: 'tradeId and signature are required.' })
  const trade = await c.env.DB.prepare('SELECT wallet FROM trades WHERE id = ?').bind(body.tradeId).first<{ wallet: string }>()
  // Your own trade says so: it tells you nothing you don't know.
  if (trade?.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't give yourself kudos." })
  // One answer for a trade Tailgate doesn't hold and one outside your crews, given before the
  // signature is looked at: anything else would confirm which wallets Tailgate tracks.
  if (!trade || !(await sharesCrew(c.env.DB, c.var.wallet, trade.wallet)))
    throw new HTTPException(403, { message: 'You can only give kudos on trades in your feed.' })

  let sig: ReturnType<typeof toSignature>
  try {
    sig = toSignature(body.signature)
  } catch {
    // A malformed signature will never verify; don't tell the app to retry it.
    throw new HTTPException(400, { message: 'That is not a Solana transaction signature.' })
  }
  const rpc = createSolanaRpc(body.cluster === 'devnet' ? devnetRpcUrl(c.env) : c.env.SOLANA_RPC_URL)
  let tx: ParsedTx | null
  try {
    tx = (await rpc
      .getTransaction(sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .send()) as unknown as ParsedTx | null
  } catch {
    throw new HTTPException(503, { message: 'Could not reach Solana. Try again.' })
  }
  const check = checkKudosTx(tx, c.var.wallet, trade.wallet, body.tradeId)
  // Not indexed yet is worth retrying with the same signature (503); anything else is final (400).
  if (!check.ok) throw new HTTPException(tx ? 400 : 503, { message: check.reason })

  // Only crewmates' kudos count (the public demo crew, or scouting someone, doesn't make you a crewmate), so throwaway
  // wallets can't pump a stranger's count. Practice kudos (devnet, no SKR) are kept but not counted.
  const crewmates = await c.env.DB.prepare(
    `SELECT 1 FROM crew_members a JOIN crew_members b ON b.crew_id = a.crew_id JOIN crews k ON k.id = a.crew_id
     WHERE a.wallet = ? AND b.wallet = ? AND k.is_demo = 0 AND a.scouted_by IS NULL AND b.scouted_by IS NULL LIMIT 1`,
  )
    .bind(c.var.wallet, trade.wallet)
    .first()
  const counted = body.cluster !== 'devnet' && check.skr && crewmates != null
  if (counted) {
    // Another transaction's kudos, that is: the same one sent again is a retry, answered below.
    const already = await c.env.DB.prepare(
      'SELECT 1 FROM kudos WHERE from_wallet = ? AND trade_id = ? AND counted = 1 AND tx_signature != ?',
    )
      .bind(c.var.wallet, body.tradeId, body.signature)
      .first()
    if (already) throw new HTTPException(409, { message: 'You already gave kudos for this trade.' })
  }
  const insert = (asCounted: boolean) =>
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO kudos (tx_signature, from_wallet, to_wallet, trade_id, created_at, counted) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(body.signature, c.var.wallet, trade.wallet, body.tradeId, Date.now(), asCounted ? 1 : 0)
      .run()
  if ((await insert(counted)).meta.changes === 0) {
    const stored = await c.env.DB.prepare('SELECT from_wallet, trade_id, counted FROM kudos WHERE tx_signature = ?')
      .bind(body.signature)
      .first<{ from_wallet: string; trade_id: string; counted: number }>()
    // The same kudos sent again (a retry): answer as before.
    if (stored && stored.from_wallet === c.var.wallet && stored.trade_id === body.tradeId) {
      const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM kudos WHERE trade_id = ? AND counted = 1')
        .bind(body.tradeId)
        .first<{ n: number }>()
      return c.json({ ok: true, skr: check.skr, counted: stored.counted === 1, kudos: n?.n ?? 0 })
    }
    if (stored) throw new HTTPException(409, { message: 'That transaction already counted as another kudos.' })
    // Another kudos for this trade landed at the same moment and took the one counted place: keep
    // this one on record, uncounted, and say so rather than claim it counted.
    await insert(false)
    throw new HTTPException(409, { message: "You already gave kudos for this trade, so this one didn't count." })
  }
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM kudos WHERE trade_id = ? AND counted = 1')
    .bind(body.tradeId)
    .first<{ n: number }>()
  return c.json({ ok: true, skr: check.skr, counted, kudos: count?.n ?? 0 })
})
