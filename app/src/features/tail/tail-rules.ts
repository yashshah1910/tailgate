/** Pure rules for tailing a trade, kept apart from storage and UI so they can be tested. */

export interface PendingTail {
  /** Empty while the wallet is open: the swap may be sent, but we don't have its signature yet. */
  signature: string
  /** The blockhash's last valid block height, as a decimal string. */
  lastValidBlockHeight: string
  at: number
  /** The wallet that signs it, so a lost signature can be looked up in its history. */
  owner?: string
  /** The chain's slot just before the wallet opened: anything of the owner's from here on is a candidate. */
  minSlot?: string
  /** The crewmate's trade this follows, when it goes the same way, so it can be reported once it lands. */
  tradeId?: string
  /** Whether it buys or sells the token, so the result is worded right even after a restart. */
  mode?: 'buy' | 'sell'
  /** For a sale, the percent of your holding it sells: under half is a trim, not getting out. */
  share?: number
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
export function signingTail(
  lastValidBlockHeight: number | bigint,
  owner: string,
  extra: { minSlot?: bigint; tradeId?: string; mode?: 'buy' | 'sell'; share?: number } = {},
  now = Date.now(),
): PendingTail {
  return {
    ...newPendingTail('', lastValidBlockHeight, now),
    owner,
    ...(extra.minSlot != null ? { minSlot: String(extra.minSlot) } : {}),
    ...(extra.tradeId ? { tradeId: extra.tradeId } : {}),
    ...(extra.mode ? { mode: extra.mode } : {}),
    ...(extra.share != null ? { share: extra.share } : {}),
  }
}

/** Mobile Wallet Adapter answers that mean the wallet never sent anything. */
const NOT_SENT_CODES = new Set<string | number>([
  -1, // authorization failed
  -2, // invalid payloads
  -3, // not signed: the user declined
  -5, // too many payloads
  -100, // origin attestation failed
  'ERROR_AUTHORIZATION_FAILED',
  'ERROR_INVALID_PAYLOADS',
  'ERROR_NOT_SIGNED',
  'ERROR_TOO_MANY_PAYLOADS',
  'ERROR_WALLET_NOT_FOUND',
  'ERROR_ASSOCIATION_CANCELLED',
  'ERROR_SESSION_TIMEOUT',
  'ERROR_SECURE_CONTEXT_REQUIRED',
])
const DECLINED_TEXT = /declin|reject|cancel|denied|not signed/i

/**
 * True when a wallet error proves nothing was sent, so the tail can be unlocked at once.
 * Anything else (a dropped session, "not submitted") might have gone out, so the caller waits
 * for the blockhash to expire instead.
 */
export function walletSentNothing(err: unknown) {
  if (!(err instanceof Error)) return false
  const code = (err as { code?: unknown }).code
  if (typeof code === 'string' || typeof code === 'number') {
    if (NOT_SENT_CODES.has(code)) return true
    if (code === 'ERROR_SESSION_CLOSED' || code === -4 || code === 'ERROR_NOT_SUBMITTED') return false
  }
  return DECLINED_TEXT.test(err.message)
}

export type TailMode = 'buy' | 'sell' | 'checking' | 'unknown'

/**
 * What tailing a trade means for you. A buy is tailed by buying. A sell is tailed by selling what
 * you hold, so until your balance is known there is no honest offer to make.
 */
export function tailMode(
  side: 'buy' | 'sell',
  holding: { status: 'pending' | 'error' | 'success'; amount?: bigint },
  connected: boolean,
): TailMode {
  if (side === 'buy') return 'buy'
  if (!connected) return 'buy'
  if (holding.status === 'pending') return 'checking'
  if (holding.status === 'error') return 'unknown'
  return (holding.amount ?? 0n) > 0n ? 'sell' : 'buy'
}

/**
 * Price impact as the user feels it: what the tokens are worth at the market price versus what
 * goes in. Catches a quote whose reported impact is implausibly low. Null without a price.
 */
export function estimatedImpactPct(inUsd: number, outTokens: number | null, priceUsd: number | null) {
  if (!(inUsd > 0) || outTokens == null || priceUsd == null || !(priceUsd > 0)) return null
  return Math.max(0, (1 - (outTokens * priceUsd) / inUsd) * 100)
}

/** Slippage allowed for a swap: thin pools move more between quote and landing, so allow more. */
export function slippageBps(poolUsd: number | null | undefined) {
  if (poolUsd == null || poolUsd < 50_000) return 300
  if (poolUsd < 500_000) return 150
  return 100
}

/** The confirm sheet's title, naming where the flags come from: the token, or this trade's price. */
export function confirmTitle(tokenFlags: number, priceFlags: number) {
  if (!tokenFlags) return 'Check the price first'
  const token = tokenFlags === 1 ? 'One flag on this token' : `${tokenFlags} flags on this token`
  return priceFlags ? `${token}, and the price` : token
}

/** The result line's first word, from what the swap did rather than what the panel shows now. */
export function resultWord(did: 'buy' | 'sell' | null | undefined, side: 'buy' | 'sell', following = true) {
  if (did === 'sell') return 'Sold.'
  if ((did === 'buy' && side === 'sell') || !following) return 'Bought.'
  return 'Tailed.'
}

/** "Routed by Jupiter through 3 pools": the route without a list of venue names. */
export function routeLine(labels: string[]) {
  const pools = labels.length
  const venues = [...new Set(labels)]
  return `Routed by Jupiter through ${venues.length === 1 ? venues[0] : `${pools} ${pools === 1 ? 'pool' : 'pools'}`}`
}

/** Jupiter's own impact figure, plus the market-price estimate only when it says something more. */
export function impactLine(quoted: number | null, felt: number | null, slippageBps: number) {
  const base = `Price impact ${quoted != null ? `${quoted.toFixed(2)}%` : '—'}, max slippage ${slippageBps / 100}%`
  return felt != null && felt > (quoted ?? 0) + 2 ? `${base}. About ${felt.toFixed(0)}% above CoinGecko's price.` : base
}

/** Selling this percent of what you hold or more is getting out, as the server counts exits. */
export const EXIT_SHARE_PCT = 50

/** How long a trade can be tailed: the server counts tails of trades up to a day old. */
export const TAIL_WINDOW_MS = 24 * 3600_000

/** Past this move since the trade, copying it is chasing: the price you'd get isn't theirs. */
export const CHASE_PCT = 30

export function canTail(at: number, now = Date.now()) {
  return now - at < TAIL_WINDOW_MS
}

/**
 * What a scout's trade offers on the feed. A fresh buy near their price is worth copying; one that
 * has since moved a lot only says how far, so nobody chases it by reflex. Sells and day-old trades
 * offer nothing: you rarely hold a scout's token, and an old move is history.
 */
export function scoutChip(
  trade: { side: 'buy' | 'sell'; at: number; changePct: number | null; soldAt?: number | null },
  now = Date.now(),
): 'tail' | 'moved' | 'out' | null {
  if (trade.side !== 'buy' || !canTail(trade.at, now)) return null
  // They've already sold it: copying the buy now means holding what they left.
  if (trade.soldAt != null) return 'out'
  return trade.changePct != null && Math.abs(trade.changePct) >= CHASE_PCT ? 'moved' : 'tail'
}

/** The chase rule against two prices: theirs, and now. Unknown prices never block a tail. */
export function tooFarToCopy(theirPrice: number, nowPrice: number | null | undefined) {
  if (!(theirPrice > 0) || nowPrice == null || !(nowPrice > 0)) return false
  return Math.abs((nowPrice / theirPrice - 1) * 100) >= CHASE_PCT
}

/** The verdict on copying: "2 of 3 tails paid, +8.4% on average", or null before any can be scored. */
export function tailVerdict(s: { tails: number; scored: number; paid: number; averagePct: number | null }) {
  if (!s.scored || s.averagePct == null) return null
  const avg = `${s.averagePct > 0 ? '+' : s.averagePct < 0 ? '−' : ''}${Math.abs(s.averagePct).toFixed(1)}%`
  return `${s.paid} of ${s.scored} ${s.scored === 1 ? 'tail' : 'tails'} paid, ${avg} on average`
}

/** Your record copying one trader: "You've tailed them 4 times: 3 paid, +11.0% on average". */
export function copyRecord(l: { tails: number; scored: number; paid: number; averagePct: number | null }) {
  if (!l.tails) return null
  const times = l.tails === 1 ? 'once' : `${l.tails} times`
  if (!l.scored || l.averagePct == null) return `You've tailed them ${times}`
  const avg = `${l.averagePct > 0 ? '+' : l.averagePct < 0 ? '−' : ''}${Math.abs(l.averagePct).toFixed(1)}%`
  return l.scored === 1
    ? `You've tailed them ${times}: ${l.paid ? 'it paid' : "it didn't pay"}, ${avg}`
    : `You've tailed them ${times}: ${l.paid} of ${l.scored} paid, ${avg} on average`
}

/** How long a trader's exit stays news on the feed: after that it's in your report only. */
export const EXIT_NEWS_MS = 3 * 24 * 3600_000

/**
 * The tails whose trader has since sold what you copied them buying, while you haven't: the exit
 * alert, shown in the app so it works without push. Newest exit first, one per token, leaving out
 * tokens you're done with (`done`: token → when you sold it here or chose to keep holding).
 */
export function openExits<
  T extends {
    tradeId: string
    side: 'buy' | 'sell'
    leaderSoldAt: number | null
    youSold: boolean
    token: { address: string }
  },
>(items: T[], now = Date.now(), withinMs = Infinity, done: ReadonlyMap<string, number> = new Map()) {
  const seen = new Set<string>()
  return items
    .filter(
      (i) =>
        i.side === 'buy' &&
        i.leaderSoldAt != null &&
        !i.youSold &&
        now - i.leaderSoldAt < withinMs &&
        !((done.get(i.token.address) ?? -Infinity) >= i.leaderSoldAt),
    )
    .sort((a, b) => b.leaderSoldAt! - a.leaderSoldAt!)
    .filter((i) => !seen.has(i.token.address) && !!seen.add(i.token.address))
}
