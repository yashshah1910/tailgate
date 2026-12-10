import type { CoinGecko, PoolTrade, TrendingToken } from './coingecko'
import type { Env } from './env'

export interface ScoutIdea {
  wallet: string
  /** A nickname to scout them under, e.g. "TWO buyer". */
  label: string
  /** Why they're suggested, in a line. */
  reason: string
  boughtUsd: number
}

/** Trades in one pool's sample beyond this look like a bot or a market maker, not a trader to follow. */
const MAX_TRADES_PER_WALLET = 6

function dollars(v: number) {
  return '$' + Math.round(v).toLocaleString('en-US')
}

/**
 * The biggest buyers in today's trending pools: real wallets putting real money into what the
 * chain is trading, from CoinGecko's pool trades. Bots (many trades) and flippers (sold more than
 * they bought) are left out, and so is anything already known as a Tailgate account.
 */
export function pickIdeas(pools: { token: TrendingToken; trades: PoolTrade[] }[], exclude: Set<string>, limit = 5): ScoutIdea[] {
  const best = new Map<string, ScoutIdea>()
  for (const { token, trades } of pools) {
    const per = new Map<string, { buys: number; sells: number; n: number }>()
    for (const t of trades) {
      const w = per.get(t.wallet) ?? { buys: 0, sells: 0, n: 0 }
      w.n += 1
      if (t.side === 'buy') w.buys += t.volumeUsd
      else w.sells += t.volumeUsd
      per.set(t.wallet, w)
    }
    const symbol = token.symbol ?? token.name ?? 'this token'
    for (const [wallet, w] of per) {
      if (exclude.has(wallet) || w.n > MAX_TRADES_PER_WALLET || w.buys <= w.sells || w.buys < 1000) continue
      if ((best.get(wallet)?.boughtUsd ?? 0) >= w.buys) continue
      best.set(wallet, {
        wallet,
        label: `${symbol} buyer`.slice(0, 24),
        reason: `Bought ${dollars(w.buys)} of ${symbol}, trending today`,
        boughtUsd: w.buys,
      })
    }
  }
  return [...best.values()].sort((a, b) => b.boughtUsd - a.boughtUsd).slice(0, limit)
}

/** Ideas from the top three trending pools; an empty list if CoinGecko can't be reached. */
export async function scoutIdeas(env: Env, cg: CoinGecko) {
  const trending = await cg.trendingTokens(3).catch(() => [])
  const pools = await Promise.all(
    trending.map(async (token) => ({ token, trades: await cg.poolTrades(token.poolAddress, 1000).catch(() => []) })),
  )
  const wallets = [...new Set(pools.flatMap((p) => p.trades.map((t) => t.wallet)))]
  // Tailgate athletes choose who sees them: never suggested, whatever they bought.
  const athletes = new Set<string>()
  for (let i = 0; i < wallets.length; i += 90) {
    const group = wallets.slice(i, i + 90)
    const rows = await env.DB.prepare(`SELECT wallet FROM athletes WHERE wallet IN (${group.map(() => '?').join(',')})`)
      .bind(...group)
      .all<{ wallet: string }>()
    for (const r of rows.results) athletes.add(r.wallet)
  }
  return pickIdeas(pools, athletes)
}
