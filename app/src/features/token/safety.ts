import type { TokenSheet } from '@/features/api/api-types'
import { groupDigits } from '@/features/ui/format'

/** Below this much liquidity even a small tail moves the price, and exits get hard. */
export const THIN_POOL_USD = 50_000
/** Below this, with no honeypot reading either, nothing vouches for the token at all. */
export const UNVETTED_POOL_USD = 5_000
/** Above this price impact the user confirms; above the block level the tail is refused. */
export const CONFIRM_IMPACT_PCT = 5
export const BLOCK_IMPACT_PCT = 15

/** What each risky Token-2022 extension lets its owner do, in a holder's terms. */
export const EXTENSION_RISK: Record<string, string> = {
  defaultAccountState: 'New holders can start out frozen.',
  nonTransferable: "It can't be sent or sold at all.",
  pausableConfig: 'Its owner can pause every transfer, sells included.',
  permanentDelegate: "Its owner can move or burn tokens out of anyone's wallet.",
  transferFeeConfig: 'A fee is taken on every transfer.',
  transferHook: "Every transfer runs its owner's program, which can block sells.",
}

export interface SafetyFlag {
  title: string
  body: string
}

/**
 * The checks on the token sheet that raised a flag, worded for a confirm dialog.
 * The sheet and the tail button share this, so what the user saw is what they're asked about.
 */
export function safetyFlags(s: TokenSheet): SafetyFlag[] {
  const flags: SafetyFlag[] = []
  if (!s.pool)
    flags.push({ body: "There's no active pool, so you may not be able to sell it.", title: 'No pool found' })
  else if (s.pool.reserveUsd < THIN_POOL_USD)
    flags.push({
      body: `Only $${groupDigits(s.pool.reserveUsd)} sits in its deepest pool, so getting out can cost a lot.`,
      title: 'Thin liquidity',
    })
  if (s.safety.honeypot === 'yes')
    flags.push({ body: 'Buyers may not be able to sell it back.', title: 'Flagged as a honeypot' })
  if (s.safety.gtScore != null && s.safety.gtScore < 50)
    flags.push({
      body: `GeckoTerminal gives it ${Math.round(s.safety.gtScore)} out of 100.`,
      title: 'Low trust score',
    })
  // A regulated issuer keeps mint and freeze control by design: that is how shares are issued and
  // redeemed. It's shown on the sheet, not raised as a red flag.
  const issued = !!s.safety.issuer
  if (s.safety.mintAuthorityRevoked === false && !issued && !s.safety.bridge)
    flags.push({ body: 'Its creator can still mint more, diluting what you hold.', title: 'Mint authority active' })
  if (s.safety.freezeAuthorityRevoked === false && !issued)
    flags.push({
      body: "Its creator can still freeze anyone's tokens, so you might not be able to sell.",
      title: 'Freeze authority active',
    })
  // The server has already set aside the issuer's own compliance controls: anything left is flagged.
  const risky = s.safety.extensions ?? []
  if (risky.length)
    flags.push({
      body: risky.map((e) => EXTENSION_RISK[e] ?? e).join(' '),
      title: risky.length === 1 ? 'A risky token extension' : `${risky.length} risky token extensions`,
    })
  if (s.safety.top10HolderPct != null && s.safety.top10HolderPct > 50)
    flags.push({
      body: 'Pools included, so some of it may be liquidity. Still, a few big sellers can sink the price.',
      title: `Top 10 holders own ${s.safety.top10HolderPct.toFixed(0)}%`,
    })
  return flags
}

/** How many checks have a reading, and how many of those flagged. */
export function safetyTally(s: TokenSheet) {
  const readings: (boolean | null)[] = [
    s.pool ? s.pool.reserveUsd < THIN_POOL_USD : true,
    s.safety.honeypot === 'yes' ? true : s.safety.honeypot === 'no' ? false : null,
    s.safety.gtScore != null ? s.safety.gtScore < 50 : null,
    s.safety.mintAuthorityRevoked == null
      ? null
      : !s.safety.mintAuthorityRevoked && !s.safety.issuer && !s.safety.bridge,
    s.safety.freezeAuthorityRevoked == null ? null : !s.safety.freezeAuthorityRevoked && !s.safety.issuer,
    s.safety.top10HolderPct == null ? null : s.safety.top10HolderPct > 50,
    // As in safetyFlags: the issuer's own controls are already set aside, so anything left is a flag.
    s.safety.extensions == null ? null : s.safety.extensions.length > 0,
  ]
  const flagged = readings.filter((r) => r === true).length
  const known = readings.filter((r) => r != null).length
  return { flagged, known, missing: readings.length - known, total: readings.length }
}

/** The tally as the heading says it, counting every row shown, the ones without data included. */
export function tallyLabel(t: { flagged: number; known: number; missing: number }) {
  const noData = t.missing ? `, ${t.missing} no data` : ''
  if (!t.known) return 'No data yet'
  return t.flagged ? `${t.flagged} flagged${noData}` : `${t.known} passed${noData}`
}

/**
 * The chart's line, ending on the price shown above it, so the headline move, the line and its
 * colour all come from the same two numbers.
 */
export function chartToNow(chart: { t: number; close: number }[], priceUsd: number | null, now = Date.now()) {
  if (priceUsd == null || !chart.length) return chart
  const last = chart[chart.length - 1]!
  if (last.close === priceUsd) return chart
  return [...chart, { close: priceUsd, t: Math.max(now, last.t + 1) }]
}

export type BuyBlock = 'honeypot' | 'unvetted' | 'impact'

/** Why Tailgate refuses to help buy this token, or null when the user may decide. */
export function buyBlock(s: TokenSheet, impactPct: number | null): BuyBlock | null {
  if (s.safety.honeypot === 'yes') return 'honeypot'
  if (s.safety.honeypot !== 'no' && (!s.pool || s.pool.reserveUsd < UNVETTED_POOL_USD)) return 'unvetted'
  if (impactPct != null && impactPct > BLOCK_IMPACT_PCT) return 'impact'
  return null
}
