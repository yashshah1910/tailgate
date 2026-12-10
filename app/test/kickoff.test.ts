import { describe, expect, it } from 'vitest'

import { kickoffState, parseKickoff } from '@/features/feed/kickoff-rules'

describe('kickoffState', () => {
  it('starts on tailing a buy', () => {
    const s = kickoffState({}, false)
    expect(s).toMatchObject({ count: 0, next: 'tail', show: true })
  })

  it("doesn't tick the scoreboard before there's a tail on it", () => {
    const s = kickoffState({ scored: 1 }, false)
    expect(s.done.scored).toBe(false)
    expect(s.next).toBe('tail')
  })

  it('works in any order: the league can be seen first', () => {
    const s = kickoffState({ league: 1 }, true)
    expect(s.done).toEqual({ league: true, scored: false, tail: true })
    expect(s).toMatchObject({ count: 2, next: 'scored' })
  })

  it('finishes with all three, and stays until waved off', () => {
    expect(kickoffState({ league: 1, scored: 1 }, true)).toMatchObject({ count: 3, next: null, show: true })
    expect(kickoffState({ dismissed: 1, league: 1, scored: 1 }, true).show).toBe(false)
  })

  it('reads junk as nothing seen', () => {
    expect(parseKickoff('not json')).toEqual({})
    expect(parseKickoff(undefined)).toEqual({})
    expect(parseKickoff('null')).toEqual({})
  })
})
