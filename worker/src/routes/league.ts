import { Hono } from 'hono'
import { CoinGecko } from '../coingecko'
import { rankScores, scoreWeek, weekRange } from '../scoring'
import { requireSession, type AppEnv } from '../session'
import { rowToTrade, type TradeRow } from '../sync'

export const league = new Hono<AppEnv>()
league.use('*', requireSession)

/**
 * The Seeker League: verified athletes only, one per Seeker Genesis Token.
 * Shows return on money put in this week, never dollar amounts.
 */
league.get('/seekers', async (c) => {
  const range = weekRange(Date.now())
  const athletes = (
    await c.env.DB.prepare('SELECT wallet, skr_name FROM athletes WHERE sgt_mint IS NOT NULL').all<{ wallet: string; skr_name: string | null }>()
  ).results
  const trades = (
    await c.env.DB.prepare(
      'SELECT t.* FROM trades t JOIN athletes a ON a.wallet = t.wallet AND a.sgt_mint IS NOT NULL WHERE t.block_ts >= ? AND t.block_ts < ?',
    )
      .bind(range.start, range.end)
      .all<TradeRow>()
  ).results.map(rowToTrade)
  const prices = trades.length ? await new CoinGecko(c.env).tokenPrices(trades.map((t) => t.tokenAddress)) : {}
  const names = new Map(athletes.map((a) => [a.wallet, a.skr_name]))
  const scores = rankScores(athletes.map((a) => scoreWeek(a.wallet, trades, prices, range))).filter((s) => s.ranked)
  return c.json({
    weekStart: range.start,
    weekEnd: range.end,
    athletes: athletes.length,
    rows: scores.slice(0, 100).map((s, i) => ({
      rank: i + 1,
      wallet: s.wallet,
      name: names.get(s.wallet) ?? null,
      isYou: s.wallet === c.var.wallet,
      roiPct: s.roiPct,
      winRate: s.winRate,
      trades: s.trades,
      bestTokenAddress: s.best?.tokenAddress ?? null,
    })),
  })
})

/** Seeker Pulse: what verified Seeker owners bought and sold in the last 24 hours. */
league.get('/pulse', async (c) => {
  const since = Date.now() - 24 * 3600 * 1000
  const rows = (
    await c.env.DB.prepare(
      `SELECT t.token_address, k.symbol, k.name, k.image_url,
         COUNT(DISTINCT CASE WHEN t.side = 'buy' THEN t.wallet END) AS buyers,
         COUNT(DISTINCT CASE WHEN t.side = 'sell' THEN t.wallet END) AS sellers
       FROM trades t
       JOIN athletes a ON a.wallet = t.wallet AND a.sgt_mint IS NOT NULL
       LEFT JOIN tokens k ON k.address = t.token_address
       WHERE t.block_ts >= ? AND t.is_anomalous = 0
       GROUP BY t.token_address
       ORDER BY buyers - sellers DESC, buyers DESC
       LIMIT 15`,
    )
      .bind(since)
      .all<{ token_address: string; symbol: string | null; name: string | null; image_url: string | null; buyers: number; sellers: number }>()
  ).results
  const prices = rows.length ? await new CoinGecko(c.env).tokenPrices(rows.map((r) => r.token_address)) : {}
  return c.json({
    since,
    tokens: rows.map((r) => ({
      address: r.token_address,
      symbol: r.symbol,
      name: r.name,
      imageUrl: r.image_url,
      buyers: r.buyers,
      sellers: r.sellers,
      priceUsd: prices[r.token_address] ?? null,
    })),
  })
})
