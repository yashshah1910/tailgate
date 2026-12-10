/**
 * The first run, as three plays: tail a buy, see it scored, check the league. Each is ticked by
 * doing it (a tail on record, the scoreboard seen with a tail on it, the league opened), so the
 * guide never asks for anything twice and any order works.
 */
export type KickoffPlay = 'tail' | 'scored' | 'league'

export const KICKOFF_PLAYS: readonly KickoffPlay[] = ['tail', 'scored', 'league']

/** What's been seen on this phone for one wallet. Times, so a later look could tell "when". */
export interface KickoffSeen {
  scored?: number
  league?: number
  dismissed?: number
}

export function parseKickoff(raw: string | undefined): KickoffSeen {
  try {
    const v = JSON.parse(raw ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as KickoffSeen) : {}
  } catch {
    return {}
  }
}

export interface KickoffState {
  done: Record<KickoffPlay, boolean>
  /** The first play not done yet; null once all three are. */
  next: KickoffPlay | null
  count: number
  /** Whether the guide belongs on the feed at all. */
  show: boolean
}

export function kickoffState(seen: KickoffSeen, hasTail: boolean): KickoffState {
  const done: Record<KickoffPlay, boolean> = {
    // Seeing the scoreboard only counts once there's a tail on it to see.
    league: !!seen.league,
    scored: hasTail && !!seen.scored,
    tail: hasTail,
  }
  const next = KICKOFF_PLAYS.find((p) => !done[p]) ?? null
  return {
    count: KICKOFF_PLAYS.filter((p) => done[p]).length,
    done,
    next,
    // Waved off, or finished and acknowledged (the "Done" tap is a dismissal too).
    show: !seen.dismissed,
  }
}
