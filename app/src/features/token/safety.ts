import type { TokenSheet } from '@/features/api/api-types'
import { groupDigits } from '@/features/ui/format'

/** Below this much liquidity even a small tail moves the price, and exits get hard. */
export const THIN_POOL_USD = 50_000
/** Below this, with no honeypot reading either, nothing vouches for the token at all. */
export const UNVETTED_POOL_USD = 5_000
/** Above this price impact the user confirms; above the block level the tail is refused. */
export const CONFIRM_IMPACT_PCT = 5
export const BLOCK_IMPACT_PCT = 15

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
  if (s.safety.mintAuthorityRevoked === false)
    flags.push({ body: 'Its creator can still mint more, diluting what you hold.', title: 'Mint authority active' })
  if (s.safety.freezeAuthorityRevoked === false)
    flags.push({
      body: "Its creator can still freeze anyone's tokens, so you might not be able to sell.",
      title: 'Freeze authority active',
    })
  if (s.safety.top10HolderPct != null && s.safety.top10HolderPct > 50)
    flags.push({
      body: `The top 10 wallets hold ${s.safety.top10HolderPct.toFixed(0)}%, so a few sellers can sink it.`,
      title: 'Concentrated holders',
    })
  return flags
}

/** How many checks have a reading, and how many of those flagged. */
export function safetyTally(s: TokenSheet) {
  const readings: (boolean | null)[] = [
    s.pool ? s.pool.reserveUsd < THIN_POOL_USD : true,
    s.safety.honeypot === 'yes' ? true : s.safety.honeypot === 'no' ? false : null,
    s.safety.gtScore != null ? s.safety.gtScore < 50 : null,
    s.safety.mintAuthorityRevoked == null ? null : !s.safety.mintAuthorityRevoked,
    s.safety.freezeAuthorityRevoked == null ? null : !s.safety.freezeAuthorityRevoked,
    s.safety.top10HolderPct == null ? null : s.safety.top10HolderPct > 50,
  ]
  return { flagged: readings.filter((r) => r === true).length, known: readings.filter((r) => r != null).length }
}

export type BuyBlock = 'honeypot' | 'unvetted' | 'impact'

/** Why Tailgate refuses to help buy this token, or null when the user may decide. */
export function buyBlock(s: TokenSheet, impactPct: number | null): BuyBlock | null {
  if (s.safety.honeypot === 'yes') return 'honeypot'
  if (s.safety.honeypot !== 'no' && (!s.pool || s.pool.reserveUsd < UNVETTED_POOL_USD)) return 'unvetted'
  if (impactPct != null && impactPct > BLOCK_IMPACT_PCT) return 'impact'
  return null
}
