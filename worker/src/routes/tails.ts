import { createSolanaRpc, signature as toSignature } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { requireSession, type AppEnv } from '../session'
import { CoinGecko } from '../coingecko'
import { leaderNameSql, visibleSql } from '../leader-name'
import { liveRow } from '../live-rows'
import { chainHoldings, CLOSES_SQL, exitsOf, ownExits } from '../exits'
import { YOU_SOLD_BY_TAIL_SQL, YOUR_TAIL_AT, yourTailExitSql } from '../push'
import { syncMembers } from './crews'
import { CHASE_PCT, checkTailTx, TAIL_WINDOW_MS, type TailTx } from '../tails'

export const tails = new Hono<AppEnv>()
tails.use('*', requireSession)

/**
 * Records that the caller tailed a trade, after checking the swap on chain. The feed then shows
 * how many crewmates followed each move.
 */
/** How soon after your swap a report is, for CoinGecko's price then to stand in for yours. */
const CHASE_CHECK_MS = 2 * 60_000

/**
 * How long after its swap a tail can be reported. The app reports at once, or when you reopen the
 * token after a restart; a later report could be one picked because it won, so it doesn't count.
 */
export const REPORT_WINDOW_MS = 2 * 3600_000

/** Whether `me` may tail `trader`: a crewmate (or a wallet their crew scouts), or anyone in the demo crew. */
export async function sharesCrew(db: D1Database, me: string, trader: string) {
  return !!(await db
    .prepare(
      `SELECT 1 FROM crew_members a JOIN crew_members b ON a.crew_id = b.crew_id
       WHERE a.wallet = ? AND a.scouted_by IS NULL AND b.wallet = ? AND ${liveRow('b')}
       UNION ALL SELECT 1 FROM crew_members m JOIN crews k ON k.id = m.crew_id WHERE k.is_demo = 1 AND m.wallet = ?
       LIMIT 1`,
    )
    .bind(me, trader, trader)
    .first())
}

/**
 * A practice tail: no swap, no money. Held to a real tail's rules (a buy from your crews, not one
 * they'd already got out of), then scored on Me as if you'd bought at the price of the moment.
 */
tails.post('/practice', async (c) => {
  const body = await c.req.json<{ tradeId?: string }>()
  if (!body.tradeId) throw new HTTPException(400, { message: 'tradeId is required.' })
  const trade = await c.env.DB.prepare('SELECT wallet, token_address, side, block_ts, price_usd FROM trades WHERE id = ?')
    .bind(body.tradeId)
    .first<{ wallet: string; token_address: string; side: string; block_ts: number; price_usd: number | null }>()
  if (!trade || !(await sharesCrew(c.env.DB, c.var.wallet, trade.wallet)))
    throw new HTTPException(403, { message: 'You can only tail trades from your crews.' })
  if (trade.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't tail your own trade." })
  if (trade.side !== 'buy') throw new HTTPException(400, { message: 'Practice tails are for buys.' })
  // Already practised: the same tail again, whatever has happened since.
  const again = await c.env.DB.prepare('SELECT 1 FROM practice_tails WHERE wallet = ? AND trade_id = ?')
    .bind(c.var.wallet, body.tradeId)
    .first()
  if (again) return c.json({ ok: true })
  // A real tail's window and chase rule too, or a week-old buy that has since run 10x could be
  // "practised" for a guaranteed win at the trader's price.
  if (Date.now() > trade.block_ts + TAIL_WINDOW_MS)
    throw new HTTPException(400, { message: 'Practice tails are for buys from the last 24 hours.' })
  // Your entry is the price now, as a real copy's would be. Without one there's nothing honest to
  // start from (the trader's entry would hand you their move), so it waits for CoinGecko.
  const now = await new CoinGecko(c.env)
    .tokenPrices([trade.token_address])
    .then((p) => p[trade.token_address])
    .catch(() => undefined)
  if (now == null || !(now > 0))
    throw new HTTPException(503, { message: "Couldn't get today's price from CoinGecko. Try again in a minute." })
  if (trade.price_usd && trade.price_usd > 0 && Math.abs((now / trade.price_usd - 1) * 100) >= CHASE_PCT)
    throw new HTTPException(400, { message: `The price has moved ${CHASE_PCT}% or more from theirs.` })
  if ((await exitsOf(c.env.DB, [{ ...trade, id: body.tradeId }], chainHoldings(c.env.SOLANA_RPC_URL))).has(body.tradeId))
    throw new HTTPException(400, { message: "They'd already sold most of it." })
  await c.env.DB.prepare('INSERT OR IGNORE INTO practice_tails (wallet, trade_id, created_at, price_usd) VALUES (?, ?, ?, ?)')
    .bind(c.var.wallet, body.tradeId, Date.now(), now)
    .run()
  return c.json({ ok: true })
})

/** At most this many practice tails are listed and scored. */
const MY_PRACTICE = 20

tails.post('/', async (c) => {
  // A sale's share of your holding is read from the transaction (checkTailTx), not taken from here.
  const body = await c.req.json<{ tradeId?: string; signature?: string }>()
  if (!body.tradeId || !body.signature) throw new HTTPException(400, { message: 'tradeId and signature are required.' })
  const trade = await c.env.DB.prepare('SELECT wallet, token_address, side, block_ts, price_usd FROM trades WHERE id = ?')
    .bind(body.tradeId)
    .first<{ wallet: string; token_address: string; side: string; block_ts: number; price_usd: number | null }>()
  // Same answer as a trade outside your crews: a 404 would confirm Tailgate holds a wallet's trades.
  if (!trade) throw new HTTPException(403, { message: 'You can only tail trades from your crews.' })
  if (trade.wallet === c.var.wallet) throw new HTTPException(400, { message: "You can't tail your own trade." })
  // Tails are a crew signal: only someone who shares a crew with the trader can add one. The tailer
  // must really be in the crew; the trader may be a member or a wallet it scouts. The public demo
  // crew is everyone's, so its traders can be tailed (and scored) by anyone.
  if (!(await sharesCrew(c.env.DB, c.var.wallet, trade.wallet)))
    throw new HTTPException(403, { message: 'You can only tail trades from your crews.' })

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
  const share = check.share
  // A retry of a tail already counted is fine at any age; a first report is held to the window.
  const known = await c.env.DB.prepare('SELECT 1 FROM tails WHERE tx_signature = ?').bind(body.signature).first()
  if (!known && Date.now() - Number(tx!.blockTime) * 1000 > REPORT_WINDOW_MS)
    throw new HTTPException(400, {
      message: 'Reported too late to count. A tail is scored only when reported within two hours of its swap.',
    })
  // The chase rule, held on the server too: CHASE_PCT or more from their price, a copy isn't
  // theirs to score. CoinGecko's price now stands in for yours, so it's only checked while the
  // report is fresh: a tail resumed after a restart, hours on, is judged by the app's check at
  // signing instead. When the price can't be read, the tail isn't refused for it.
  // Buys only: following a trader out is the point of "Sell too", and a crash is exactly when
  // the price is far from where they sold.
  const fresh = Date.now() - Number(tx!.blockTime) * 1000 < CHASE_CHECK_MS
  if (trade.side === 'buy' && fresh && trade.price_usd && trade.price_usd > 0) {
    const now = await new CoinGecko(c.env)
      .tokenPrices([trade.token_address])
      .then((p) => p[trade.token_address])
      .catch(() => undefined)
    if (now != null && now > 0 && Math.abs((now / trade.price_usd - 1) * 100) >= CHASE_PCT)
      throw new HTTPException(400, {
        message: `The price had moved ${CHASE_PCT}% or more from theirs.`,
      })
  }
  // A buy the trader had already got out of (half sold, the feed's rule) before your swap isn't a
  // tail of their move: the app opens it as a plain buy, and the server holds the same line.
  if (trade.side === 'buy') {
    const out = (await exitsOf(c.env.DB, [{ ...trade, id: body.tradeId }], chainHoldings(c.env.SOLANA_RPC_URL))).get(body.tradeId)
    if (out != null && out.at <= Number(tx!.blockTime) * 1000) throw new HTTPException(400, { message: "They'd already sold most of it." })
  }

  const inserted = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO tails (tx_signature, wallet, trade_id, created_at, share) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(body.signature, c.var.wallet, body.tradeId, Date.now(), trade.side === 'sell' ? share : null)
    .run()
  if (!inserted.meta.changes) {
    // Already recorded: fine if it was this same tail reported again (a retry), refused if the one
    // swap is being counted against a second trade.
    const prior = await c.env.DB.prepare('SELECT wallet, trade_id FROM tails WHERE tx_signature = ?')
      .bind(body.signature)
      .first<{ wallet: string; trade_id: string }>()
    if (prior && (prior.trade_id !== body.tradeId || prior.wallet !== c.var.wallet))
      throw new HTTPException(409, { message: 'That swap already counts as a tail of another trade.' })
    // Not this swap at all: you'd tailed this trade before with another one, and only that one counts.
    if (!prior)
      throw new HTTPException(409, {
        message: 'You already tailed this move. Your first tail is the one scored; this swap is a plain buy.',
      })
  }
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM tails WHERE trade_id = ?').bind(body.tradeId).first<{ n: number }>()
  return c.json({ ok: true, tails: count?.n ?? 0 })
})

/** At most this many recent tails are scored: enough to judge copying, small enough for one price call. */
const MY_TAILS = 50

/**
 * Did tailing pay? Every tail you made, newest first, scored at your sale (or CoinGecko's current price while you hold) from the
 * price you got (your own swap, once synced; until then the trader's price). A buy pays when the
 * price rose since; a sell pays when it fell. The trader's own move is alongside, to compare.
 */
tails.get('/mine', async (c) => {
  const me = c.var.wallet
  // The phone's background exit check, about every 15 minutes all day: stored exits only, no
  // syncs and no CoinGecko price call (so today's results come back null).
  const alertsOnly = c.req.query('alerts') === '1'
  const load = async () =>
    (
      await c.env.DB.prepare(
        `SELECT tl.trade_id, tl.created_at, t.wallet AS leader, t.side, t.price_usd AS their_price, t.token_address,
         k.symbol, k.name AS token_name, k.image_url,
         (SELECT m.price_usd FROM trades m WHERE m.tx_hash = tl.tx_signature AND m.wallet = tl.wallet
            AND m.token_address = t.token_address LIMIT 1) AS your_price,
         ${leaderNameSql('t.wallet', 'tl.wallet')} AS leader_name,
         -- When they sold what you tailed them buying, if you can still see them.
         CASE WHEN t.side = 'buy' AND ${visibleSql('t.wallet', 'tl.wallet')} THEN 1 ELSE 0 END AS sees_exit,
         t.block_ts AS their_at,
         -- Your own exit from a buy you tailed (a sale before you tailed doesn't count).
         -- From when your own exit counts; the exit itself is worked out in code (ownExits).
         CASE WHEN t.side = 'buy' THEN ${YOUR_TAIL_AT} END AS your_from,
         CASE WHEN t.side = 'buy' THEN ${yourTailExitSql('price_usd')} END AS tail_exit,
         CASE WHEN t.side = 'buy' THEN ${yourTailExitSql('block_ts')} END AS tail_exit_at,
         CASE WHEN t.side = 'buy' AND ${YOU_SOLD_BY_TAIL_SQL} THEN 1 ELSE 0 END AS sold_by_tail,
         -- A sell you tailed that closes a buy you tailed earlier: scored on that buy, not again.
         ${CLOSES_SQL} AS closes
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
          sees_exit: number
          their_at: number
          your_from: number | null
          tail_exit: number | null
          tail_exit_at: number | null
          sold_by_tail: number
          closes: number
        }>()
    ).results
  // When they sold what you tailed them buying, if you can still see them: worked out in code (exitsOf).
  const withExits = async () => {
    const rows = await load()
    const exits = await exitsOf(
      c.env.DB,
      rows
        .filter((r) => r.side === 'buy' && r.sees_exit === 1)
        .map((r) => ({ block_ts: r.their_at, id: r.trade_id, token_address: r.token_address, wallet: r.leader })),
      chainHoldings(c.env.SOLANA_RPC_URL),
    )
    const own = await ownExits(
      c.env.DB,
      me,
      rows
        .filter((r) => r.side === 'buy' && r.your_from != null)
        .map((r) => ({ from: r.your_from!, id: r.trade_id, token_address: r.token_address })),
    )
    return rows.map((r) => {
      // Your own sells by the half-sold rule first, else a sell you tailed that isn't synced yet.
      const mine = own.get(r.trade_id)
      return {
        ...r,
        leader_sell: exits.get(r.trade_id) ?? null,
        your_exit: mine?.priceUsd ?? r.tail_exit,
        your_exit_at: mine ? mine.at : r.tail_exit_at,
      }
    })
  }
  let rows = await withExits()
  const practiceRows = (
    await c.env.DB.prepare(
      `SELECT p.trade_id, p.created_at, p.price_usd AS your_price, t.wallet AS leader, t.price_usd AS their_price, t.token_address, t.block_ts AS their_at,
         k.symbol, k.name AS token_name, k.image_url, ${leaderNameSql('t.wallet', 'p.wallet')} AS leader_name,
         CASE WHEN ${visibleSql('t.wallet', 'p.wallet')} THEN 1 ELSE 0 END AS sees_exit
       FROM practice_tails p JOIN trades t ON t.id = p.trade_id LEFT JOIN tokens k ON k.address = t.token_address
       WHERE p.wallet = ? ORDER BY p.created_at DESC LIMIT ?`,
    )
      .bind(me, MY_PRACTICE)
      .all<{
        trade_id: string
        created_at: number
        your_price: number | null
        leader: string
        their_price: number
        token_address: string
        their_at: number
        symbol: string | null
        token_name: string | null
        image_url: string | null
        leader_name: string | null
        sees_exit: number
      }>()
  ).results
  const practiceExits = await exitsOf(
    c.env.DB,
    practiceRows
      .filter((r) => r.sees_exit === 1)
      .map((r) => ({ block_ts: r.their_at, id: r.trade_id, token_address: r.token_address, wallet: r.leader })),
    chainHoldings(c.env.SOLANA_RPC_URL),
  )
  // Your price comes from your own swap, synced like any wallet's. Someone who only tails the demo
  // crew isn't synced by anything else, so a tail from the last day still waiting on it after a
  // couple of minutes pulls your trades now: briefly, then in the background, announcing them like
  // any sync does (throttled per wallet inside syncWallet).
  const age = (r: { created_at: number }) => Date.now() - r.created_at
  // Likewise just after a trader you tailed sold and you haven't: you may have sold too, not yet synced.
  const pending = (r: (typeof rows)[number]) =>
    (r.your_price == null && age(r) > 2 * 60_000 && age(r) < 24 * 3600_000) ||
    (r.leader_sell != null && r.your_exit_at == null && Date.now() - r.leader_sell.at < 30 * 60_000)
  if (!alertsOnly && rows.some(pending) && (await syncMembers(c, [me]))) rows = await withExits()
  const priced = alertsOnly ? [] : [...new Set([...rows, ...practiceRows].map((r) => r.token_address))]
  const prices: Record<string, number> = priced.length ? await new CoinGecko(c.env).tokenPrices(priced).catch(() => ({})) : {}
  const items = rows
    .filter((r) => r.closes !== 1)
    .map((r) => {
      const now = prices[r.token_address]
      const entry = r.your_price ?? r.their_price
      const leaderSell = r.leader_sell ? { at: r.leader_sell.at, id: r.leader_sell.id, price: r.leader_sell.avgPriceUsd } : null
      // A round trip is scored at its exit, not today's price: yours at your sale, theirs at theirs.
      const pct = (from: number, to: number | null | undefined) => (to != null && to > 0 && from > 0 ? (to / from - 1) * 100 : null)
      const move = (from: number) => pct(from, now)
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
        resultPct: r.your_exit != null ? pct(entry, r.your_exit) : signed(move(entry)),
        theirResultPct: leaderSell ? pct(r.their_price, leaderSell.price) : signed(move(r.their_price)),
        /** You've closed this buy: the result is locked in at your sale. */
        closed: r.your_exit != null,
        /** They sold what you tailed them buying; null while they hold (or for a sell you tailed). */
        leaderSoldAt: leaderSell?.at ?? null,
        /** Their sell, so "sell too" opens as a tail of it and is scored. */
        leaderSellId: leaderSell?.id ?? null,
        /** You've sold it since, so their exit is no longer news to you. */
        // Sold by your own sale, or by tailing anyone's sell: either way, not yours to sell again.
        youSold: r.your_exit_at != null || r.sold_by_tail === 1,
      }
    })
  // Whose calls are worth copying: the same tally per trader, the most-tailed first.
  const byLeader = new Map<string, typeof items>()
  for (const i of items) byLeader.set(i.leader.wallet, [...(byLeader.get(i.leader.wallet) ?? []), i])
  // Results are scored over the recent tails; how many times you've tailed someone counts them all.
  const everyone = (
    await c.env.DB.prepare(
      `SELECT t.wallet, SUM(CASE WHEN ${CLOSES_SQL} THEN 0 ELSE 1 END) AS n, ${leaderNameSql('t.wallet', '?1')} AS name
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
  // Practice: bought at the price when you practised, held to now. Their side is from their own
  // buy, at their exit once they're out.
  const practiceItems = practiceRows.map((r) => {
    const now = prices[r.token_address]
    const exit = practiceExits.get(r.trade_id)
    const move = (from: number | null, to: number | null | undefined) =>
      to != null && to > 0 && from != null && from > 0 ? (to / from - 1) * 100 : null
    const pct = (to: number | null | undefined) => move(r.your_price ?? r.their_price, to)
    const theirs = (to: number | null | undefined) => move(r.their_price, to)
    return {
      tradeId: r.trade_id,
      at: r.created_at,
      token: { address: r.token_address, symbol: r.symbol, name: r.token_name, imageUrl: r.image_url },
      leader: { wallet: r.leader, name: r.leader_name },
      resultPct: pct(now),
      theirResultPct: exit ? theirs(exit.avgPriceUsd) : theirs(now),
      leaderSoldAt: exit?.at ?? null,
    }
  })
  return c.json({
    items,
    leaders,
    summary: { ...tally(items), tails: [...counts.values()].reduce((x, y) => x + y, 0) },
    practice: { items: practiceItems, summary: tally(practiceItems) },
  })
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
