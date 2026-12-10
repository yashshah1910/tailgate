import { createSolanaRpc, signature as toSignature } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { requireSession, type AppEnv } from '../session'
import { CoinGecko } from '../coingecko'
import { leaderNameSql, visibleSql } from '../leader-name'
import { liveRow } from '../live-rows'
import { YOUR_TAIL_AT } from '../push'
import { syncMembers } from './crews'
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
  // Same answer as a trade outside your crews: a 404 would confirm Tailgate holds a wallet's trades.
  if (!trade) throw new HTTPException(403, { message: 'You can only tail trades from your crews.' })
  if (trade.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't tail your own trade." })
  // Tails are a crew signal: only someone who shares a crew with the trader can add one. The tailer
  // must really be in the crew; the trader may be a member or a wallet it scouts. The public demo
  // crew is everyone's, so its traders can be tailed (and scored) by anyone.
  const shared = await c.env.DB.prepare(
    `SELECT 1 FROM crew_members a JOIN crew_members b ON a.crew_id = b.crew_id
     WHERE a.wallet = ? AND a.scouted_by IS NULL AND b.wallet = ? AND ${liveRow('b')}
     UNION ALL SELECT 1 FROM crew_members m JOIN crews k ON k.id = m.crew_id WHERE k.is_demo = 1 AND m.wallet = ?
     LIMIT 1`,
  )
    .bind(c.var.wallet, trade.wallet, trade.wallet)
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

/** At most this many recent tails are scored: enough to judge copying, small enough for one price call. */
const MY_TAILS = 50

/**
 * Did tailing pay? Every tail you made, newest first, scored at CoinGecko's current price from the
 * price you got (your own swap, once synced; until then the trader's price). A buy pays when the
 * price rose since; a sell pays when it fell. The trader's own move is alongside, to compare.
 */
tails.get('/mine', async (c) => {
  const me = c.var.wallet
  const load = async () =>
    (
      await c.env.DB.prepare(
        `SELECT tl.trade_id, tl.created_at, t.wallet AS leader, t.side, t.price_usd AS their_price, t.token_address,
         k.symbol, k.name AS token_name, k.image_url,
         (SELECT m.price_usd FROM trades m WHERE m.tx_hash = tl.tx_signature AND m.wallet = tl.wallet
            AND m.token_address = t.token_address LIMIT 1) AS your_price,
         ${leaderNameSql('t.wallet', 'tl.wallet')} AS leader_name,
         -- When they sold what you tailed them buying, if you can still see them.
         CASE WHEN t.side = 'buy' AND ${visibleSql('t.wallet', 'tl.wallet')} THEN
           (SELECT s.id || ':' || s.block_ts FROM trades s WHERE s.wallet = t.wallet AND s.token_address = t.token_address
              AND s.side = 'sell' AND s.block_ts > t.block_ts ORDER BY s.block_ts, s.id LIMIT 1) END AS leader_sell,
         -- Sold since your own swap (a sale before you tailed doesn't count).
         EXISTS (SELECT 1 FROM trades y WHERE y.wallet = tl.wallet AND y.token_address = t.token_address
           AND y.side = 'sell' AND y.block_ts > ${YOUR_TAIL_AT}) AS you_sold
       FROM tails tl JOIN trades t ON t.id = tl.trade_id LEFT JOIN tokens k ON k.address = t.token_address
       WHERE tl.wallet = ? ORDER BY tl.created_at DESC LIMIT ?`,
      )
        .bind(me, MY_TAILS)
        .all<{
          trade_id: string
          created_at: number
          leader: string
          side: 'buy' | 'sell'
          their_price: number
          token_address: string
          symbol: string | null
          token_name: string | null
          image_url: string | null
          your_price: number | null
          leader_name: string | null
          leader_sell: string | null
          you_sold: number
        }>()
    ).results
  let rows = await load()
  // Your price comes from your own swap, synced like any wallet's. Someone who only tails the demo
  // crew isn't synced by anything else, so a tail from the last day still waiting on it after a
  // couple of minutes pulls your trades now: briefly, then in the background, announcing them like
  // any sync does (throttled per wallet inside syncWallet).
  const age = (r: { created_at: number }) => Date.now() - r.created_at
  // Likewise when a trader you tailed has sold and you haven't: your own sale may just not be in yet.
  const pending = (r: (typeof rows)[number]) =>
    (r.your_price == null && age(r) > 2 * 60_000 && age(r) < 24 * 3600_000) ||
    (r.leader_sell != null && r.you_sold !== 1 && Date.now() - Number(r.leader_sell.split(':').pop()) < 3 * 86_400_000)
  if (rows.some(pending)) {
    await syncMembers(c, [me])
    rows = await load()
  }
  const prices: Record<string, number> = rows.length
    ? await new CoinGecko(c.env).tokenPrices(rows.map((r) => r.token_address)).catch(() => ({}))
    : {}
  const items = rows.map((r) => {
    const now = prices[r.token_address]
    const entry = r.your_price ?? r.their_price
    const move = (from: number) => (now != null && from > 0 ? (now / from - 1) * 100 : null)
    // Good for you is up after a buy, down after a sell.
    const signed = (pct: number | null) => (pct == null ? null : r.side === 'buy' ? pct : -pct)
    return {
      tradeId: r.trade_id,
      at: r.created_at,
      side: r.side,
      token: { address: r.token_address, symbol: r.symbol, name: r.token_name, imageUrl: r.image_url },
      leader: { wallet: r.leader, name: r.leader_name },
      /** True until your own swap is synced: the trader's price stands in for yours. */
      estimated: r.your_price == null,
      resultPct: signed(move(entry)),
      theirResultPct: signed(move(r.their_price)),
      /** They sold what you tailed them buying; null while they hold (or for a sell you tailed). */
      leaderSoldAt: r.leader_sell ? Number(r.leader_sell.slice(r.leader_sell.lastIndexOf(':') + 1)) : null,
      /** Their sell, so "sell too" opens as a tail of it and is scored. */
      leaderSellId: r.leader_sell ? r.leader_sell.slice(0, r.leader_sell.lastIndexOf(':')) : null,
      /** You've sold it since, so their exit is no longer news to you. */
      youSold: r.you_sold === 1,
    }
  })
  // Whose calls are worth copying: the same tally per trader, the most-tailed first.
  const byLeader = new Map<string, typeof items>()
  for (const i of items) byLeader.set(i.leader.wallet, [...(byLeader.get(i.leader.wallet) ?? []), i])
  // Results are scored over the recent tails; how many times you've tailed someone counts them all.
  const everyone = (
    await c.env.DB.prepare(
      `SELECT t.wallet, COUNT(*) AS n, ${leaderNameSql('t.wallet', '?1')} AS name
       FROM tails tl JOIN trades t ON t.id = tl.trade_id WHERE tl.wallet = ?1 GROUP BY t.wallet`,
    )
      .bind(me)
      .all<{ wallet: string; n: number; name: string | null }>()
  ).results
  const counts = new Map(everyone.map((r) => [r.wallet, r.n]))
  // Everyone you've tailed gets a record, scored or not: a trader tailed only long ago still has one.
  const leaders = everyone
    .map((r) => ({ wallet: r.wallet, name: r.name, ...tally(byLeader.get(r.wallet) ?? []), tails: r.n }))
    .sort((a, b) => b.tails - a.tails || (b.averagePct ?? -Infinity) - (a.averagePct ?? -Infinity))
  return c.json({ items, leaders, summary: { ...tally(items), tails: [...counts.values()].reduce((x, y) => x + y, 0) } })
})

function tally(items: { resultPct: number | null }[]) {
  const scored = items.filter((i) => i.resultPct != null).map((i) => i.resultPct!)
  return {
    tails: items.length,
    scored: scored.length,
    paid: scored.filter((p) => p > 0).length,
    averagePct: scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null,
  }
}
