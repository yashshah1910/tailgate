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
