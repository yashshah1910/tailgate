/** How far the current price is above (+) or below (−) a crewmate's entry, in percent. */
export function premiumVsEntryPct(nowPrice: number | null, entryPrice: number | null | undefined) {
  if (nowPrice == null || entryPrice == null || entryPrice <= 0) return null
  return (nowPrice / entryPrice - 1) * 100
}
