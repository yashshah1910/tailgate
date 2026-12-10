/**
 * Price impact of buying `usd` against a constant-product pool holding `reserveUsd` in total
 * (half on each side): impact = x / (R/2 + x). A rough guide shown before the real Jupiter quote.
 */
export function estimateImpactPct(usd: number, reserveUsd: number | null | undefined) {
  if (!reserveUsd || reserveUsd <= 0 || usd <= 0) return null
  return (usd / (reserveUsd / 2 + usd)) * 100
}

/** How far the current price is above (+) or below (−) a crewmate's entry, in percent. */
export function premiumVsEntryPct(nowPrice: number | null, entryPrice: number | null | undefined) {
  if (nowPrice == null || entryPrice == null || entryPrice <= 0) return null
  return (nowPrice / entryPrice - 1) * 100
}
