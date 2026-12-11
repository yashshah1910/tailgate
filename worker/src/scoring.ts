import type { Trade } from './trades'

/** To rank, an athlete puts at least this much into at least two tokens in the week. */
export const MIN_RANKED_VOLUME_USD = 50
export const MIN_RANKED_POSITIONS = 2
const WEEK_MS = 7 * 24 * 3600 * 1000

/** What it takes to rank, sent with every table so the app's wording always matches the scoring. */
export const RANK_RULES = { minStakeUsd: MIN_RANKED_VOLUME_USD, minTokens: MIN_RANKED_POSITIONS } as const

/** Monday 00:00 UTC of the week containing `ts`. */
export function weekStart(ts: number): number {
  const d = new Date(ts)
  const day = (d.getUTCDay() + 6) % 7 // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)
}

export function weekRange(ts: number) {
  const start = weekStart(ts)
  return { start, end: start + WEEK_MS }
}

export interface TokenResult {
  tokenAddress: string
  boughtUsd: number
  realizedUsd: number
  unrealizedUsd: number
  pnlUsd: number
  returnPct: number
}

export interface WeeklyScore {
  wallet: string
  boughtUsd: number
  pnlUsd: number
  /** Return on money put in this week, in percent. */
  roiPct: number
  winRate: number | null
  trades: number
  best: TokenResult | null
  ranked: boolean
}

/**
 * Scores one athlete's week. Only positions opened this week count:
 * buys in the week set an average cost per token, sells in the week realise PnL against it
 * (sells beyond what was bought this week belong to older positions and are ignored),
 * and whatever is still held is marked at `prices`. Anomalous trades are excluded. A `capped`
 * token (a thin pool) only ever counts against you: its price marks a position down, never above
 * its cost, and a realized gain in it counts as nothing.
 */
export function scoreWeek(
  wallet: string,
  trades: Trade[],
  prices: Record<string, number>,
  range: { start: number; end: number },
  capped: Set<string> = new Set(),
): WeeklyScore {
  // Callers with many athletes should pass only this wallet's trades (see tradesByWallet).
  const inWeek = trades
    .filter((t) => t.wallet === wallet && !t.isAnomalous && t.blockTs >= range.start && t.blockTs < range.end)
    .sort((a, b) => a.blockTs - b.blockTs)

  const byToken = new Map<string, { boughtAmt: number; boughtUsd: number; soldAmt: number; realizedUsd: number }>()
  for (const t of inWeek) {
    const p = byToken.get(t.tokenAddress) ?? { boughtAmt: 0, boughtUsd: 0, soldAmt: 0, realizedUsd: 0 }
    if (t.side === 'buy') {
      p.boughtAmt += t.tokenAmount
      p.boughtUsd += t.volumeUsd
    } else if (p.boughtAmt > p.soldAmt) {
      const amt = Math.min(t.tokenAmount, p.boughtAmt - p.soldAmt)
      const avgCost = p.boughtUsd / p.boughtAmt
      p.realizedUsd += amt * (t.volumeUsd / t.tokenAmount - avgCost)
      p.soldAmt += amt
    }
    byToken.set(t.tokenAddress, p)
  }

  const results: TokenResult[] = []
  for (const [tokenAddress, p] of byToken) {
    if (p.boughtUsd <= 0) continue
    const held = p.boughtAmt - p.soldAmt
    const avgCost = p.boughtUsd / p.boughtAmt
    const quoted = prices[tokenAddress]
    const thin = capped.has(tokenAddress)
    const price = quoted != null && thin ? Math.min(quoted, avgCost) : quoted
    // Sold into a thin pool: a gain there is one a side wallet can make up by pumping it first, so
    // it doesn't count; a loss does.
    if (thin) p.realizedUsd = Math.min(p.realizedUsd, 0)
    // No current price: value the open part at cost rather than guess.
    const unrealizedUsd = price != null ? held * (price - avgCost) : 0
    const pnlUsd = p.realizedUsd + unrealizedUsd
    results.push({
      tokenAddress,
      boughtUsd: p.boughtUsd,
      realizedUsd: p.realizedUsd,
      unrealizedUsd,
      pnlUsd,
      returnPct: (pnlUsd / p.boughtUsd) * 100,
    })
  }

  const boughtUsd = sum(results.map((r) => r.boughtUsd))
  const pnlUsd = sum(results.map((r) => r.pnlUsd))
  const best = results.reduce<TokenResult | null>((b, r) => (b == null || r.returnPct > b.returnPct ? r : b), null)
  return {
    wallet,
    boughtUsd,
    pnlUsd,
    roiPct: boughtUsd > 0 ? (pnlUsd / boughtUsd) * 100 : 0,
    winRate: results.length ? results.filter((r) => r.pnlUsd > 0).length / results.length : null,
    trades: inWeek.length,
    best,
    ranked: boughtUsd >= MIN_RANKED_VOLUME_USD && results.length >= MIN_RANKED_POSITIONS,
  }
}

/** Ranked athletes first (by ROI), then everyone below the minimum volume. */
export function rankScores(scores: WeeklyScore[]): WeeklyScore[] {
  return [...scores].sort((a, b) => Number(b.ranked) - Number(a.ranked) || b.roiPct - a.roiPct || b.pnlUsd - a.pnlUsd)
}

function sum(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0)
}

/**
 * A score as another athlete may see it. When the athlete hides amounts, only percentages remain:
 * dollar figures become null, and the best call keeps just its token and return.
 */
export function publicScore(s: WeeklyScore, hideAmounts: boolean) {
  if (!hideAmounts) return s
  return {
    ...s,
    boughtUsd: null,
    pnlUsd: null,
    best: s.best ? { tokenAddress: s.best.tokenAddress, returnPct: s.best.returnPct } : null,
  }
}

/** Splits trades by wallet once, so scoring N athletes doesn't scan every trade N times. */
export function tradesByWallet(trades: Trade[]) {
  const out = new Map<string, Trade[]>()
  for (const t of trades) {
    const list = out.get(t.wallet)
    if (list) list.push(t)
    else out.set(t.wallet, [t])
  }
  return out
}
