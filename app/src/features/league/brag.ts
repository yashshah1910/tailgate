import { formatPct, ordinal } from '@/features/ui/format'

export interface Brag {
  id: string
  inviteCode: string
  roiPct: number
  rank: number | null
}

/** The words that go out with the link: your own week, in percentages, and a dare. */
export function bragMessage(b: Brag, crewName: string, link: string) {
  const where = b.rank ? `${ordinal(b.rank)} in ${crewName} this week` : `trading in ${crewName} this week`
  return `I'm ${where}, ${formatPct(b.roiPct)} on real on-chain trades. Think you can beat me?\n\n${link}`
}

/**
 * Your tail record as a message: whether copying your crew paid, in percentages, against the
 * traders you copied on the same calls. With a crew of your own, an invite to it.
 */
export function scoreboardMessage(
  s: { paid: number; scored: number; yoursPct: number | null; theirsPct: number | null },
  link?: string | null,
) {
  const avg = s.yoursPct != null ? `, ${formatPct(s.yoursPct)} on average` : ''
  const them = s.theirsPct != null ? ` The traders I copied made ${formatPct(s.theirsPct)} on the same calls.` : ''
  const join = link ? `\n\nJoin my crew and copy along: ${link}` : ''
  return `Copying real trades on Tailgate: ${s.paid} of my ${s.scored} ${s.scored === 1 ? 'tail' : 'tails'} paid${avg}.${them}${join}`
}
