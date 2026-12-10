/** Pure rules for tailing a trade, kept apart from storage and UI so they can be tested. */

export interface PendingTail {
  /** Empty while the wallet is open: the swap may be sent, but we don't have its signature yet. */
  signature: string
  /** The blockhash's last valid block height, as a decimal string. */
  lastValidBlockHeight: string
  at: number
}

export function newPendingTail(
  signature: string,
  lastValidBlockHeight: number | bigint,
  now = Date.now(),
): PendingTail {
  return { at: now, lastValidBlockHeight: String(lastValidBlockHeight), signature }
}

/** A quote older than `maxAgeMs` is refreshed before it is signed. */
export function isQuoteStale(updatedAt: number, maxAgeMs: number, now = Date.now()) {
  return now - updatedAt > maxAgeMs
}

/** True when a refreshed quote gives noticeably less (over 1%) than the one the user saw. */
export function quoteWorsened(shownOut: string, freshOut: string) {
  return BigInt(freshOut) * 100n < BigInt(shownOut) * 99n
}

/** Recorded before the wallet opens, so a crash mid-wallet still blocks a second tail. */
export function signingTail(lastValidBlockHeight: number | bigint, now = Date.now()): PendingTail {
  return newPendingTail('', lastValidBlockHeight, now)
}

/** Slippage allowed for a swap: thin pools move more between quote and landing, so allow more. */
export function slippageBps(poolUsd: number | null | undefined) {
  if (poolUsd == null || poolUsd < 50_000) return 300
  if (poolUsd < 500_000) return 150
  return 100
}
