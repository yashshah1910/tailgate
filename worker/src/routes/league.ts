import { rememberTrending } from '../trending'
import { Hono } from 'hono'
import { CoinGecko } from '../coingecko'
import { RANK_RULES, rankScores, scoreWeek, tradesByWallet, weekRange } from '../scoring'
import { requireSession, type AppEnv } from '../session'
import { rowToTrade, type TradeRow } from '../sync'
import { TtlCache } from '../ttl-cache'

export const league = new Hono<AppEnv>()
league.use('*', requireSession)

/** Both tables are the same for everyone, so each isolate computes them at most once a minute. */
const tables = new TtlCache<Promise<unknown>>(8)
const TABLE_TTL_MS = 60_000

/** For tests: forget computed tables. */
export function clearLeagueTables() {
  tables.clear()
}

/**
 * The Seeker League: verified athletes only, one per Seeker Genesis Token.
 * Shows return on money put in this week, never dollar amounts.
 */
league.get('/seekers', async (c) => {
  const range = weekRange(Date.now())
  const table = await tables.wrap(`seekers:${range.start}`, TABLE_TTL_MS, () => seekerTable(c.env, range))
  return c.json({ ...table, rows: table.rows.map((r) => ({ ...r, isYou: r.wallet === c.var.wallet })) })
})

async function seekerTable(env: AppEnv['Bindings'], range: { start: number; end: number }) {
  const athletes = (
    await env.DB.prepare('SELECT wallet, skr_name FROM athletes WHERE sgt_mint IS NOT NULL AND in_seeker_league = 1').all<{
      wallet: string
      skr_name: string | null
    }>()
  ).results
  const trades = (
    await env.DB.prepare(
      'SELECT t.* FROM trades t JOIN athletes a ON a.wallet = t.wallet AND a.sgt_mint IS NOT NULL AND a.in_seeker_league = 1 WHERE t.block_ts >= ? AND t.block_ts < ?',
    )
      .bind(range.start, range.end)
      .all<TradeRow>()
  ).results.map(rowToTrade)
  const { marks, capped } = trades.length
    ? await new CoinGecko(env).tokenMarks(trades.map((t) => t.tokenAddress))
    : { capped: new Set<string>(), marks: {} }
  const names = new Map(athletes.map((a) => [a.wallet, a.skr_name]))
  const own = tradesByWallet(trades)
  const scores = rankScores(athletes.map((a) => scoreWeek(a.wallet, own.get(a.wallet) ?? [], marks, range, capped))).filter((s) => s.ranked)
  return {
    weekStart: range.start,
    weekEnd: range.end,
    rules: RANK_RULES,
    athletes: athletes.length,
    rows: scores.slice(0, 100).map((s, i) => ({
      rank: i + 1,
      wallet: s.wallet,
      name: names.get(s.wallet) ?? null,
      roiPct: s.roiPct,
      winRate: s.winRate,
      trades: s.trades,
      bestTokenAddress: s.best?.tokenAddress ?? null,
    })),
  }
}

/** Fewest distinct athletes behind a Pulse row, so it can't reveal one person's trade. */
export const PULSE_MIN_TRADERS = 3

/** Seeker Pulse: what verified Seeker owners bought and sold in the last 24 hours. */
league.get('/pulse', async (c) => c.json(await tables.wrap('pulse', TABLE_TTL_MS, () => pulse(c.env))))

async function pulse(env: AppEnv['Bindings']) {
  const since = Date.now() - 24 * 3600 * 1000
  const rows = (
    await env.DB.prepare(
      `SELECT t.token_address, k.symbol, k.name, k.image_url,
         COUNT(DISTINCT CASE WHEN t.side = 'buy' THEN t.wallet END) AS buyers,
         COUNT(DISTINCT CASE WHEN t.side = 'sell' THEN t.wallet END) AS sellers
       FROM trades t
       JOIN athletes a ON a.wallet = t.wallet AND a.sgt_mint IS NOT NULL AND a.in_seeker_league = 1
       LEFT JOIN tokens k ON k.address = t.token_address
       WHERE t.block_ts >= ? AND t.is_anomalous = 0
       GROUP BY t.token_address
       -- A token only shows once several athletes traded it, so no row points at one person.
       HAVING COUNT(DISTINCT t.wallet) >= ${PULSE_MIN_TRADERS}
       ORDER BY buyers - sellers DESC, buyers DESC
       LIMIT 15`,
    )
      .bind(since)
      .all<{
        token_address: string
        symbol: string | null
        name: string | null
        image_url: string | null
        buyers: number
        sellers: number
      }>()
  ).results
  const cg = new CoinGecko(env)
  const prices = rows.length ? await cg.tokenPrices(rows.map((r) => r.token_address)) : {}
  // What the whole chain is trading, so Pulse has something to show before many Seekers have traded.
  const trending = await cg.trendingTokens().catch(() => [])
  // A sheet opened from this list keeps working after the token falls out of it.
  await rememberTrending(env, trending).catch(() => undefined)
  return {
    since,
    trending,
    tokens: rows.map((r) => ({
      address: r.token_address,
      symbol: r.symbol,
      name: r.name,
      imageUrl: r.image_url,
      buyers: r.buyers,
      sellers: r.sellers,
      priceUsd: prices[r.token_address] ?? null,
    })),
  }
}
