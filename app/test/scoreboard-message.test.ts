import { describe, expect, it } from 'vitest'

import { scoreboardMessage } from '@/features/league/brag'

describe('scoreboardMessage', () => {
  it('says the record in percentages, against the traders copied, with an invite', () => {
    const m = scoreboardMessage({ paid: 3, scored: 4, theirsPct: 9, yoursPct: 12.5 }, 'https://x.test/i/ABC123')
    expect(m).toContain('3 of my 4 tails paid, +12.5% on average.')
    expect(m).toContain('The traders I copied made +9.0% on the same calls.')
    expect(m).toContain('Join my crew and copy along: https://x.test/i/ABC123')
    expect(m).not.toMatch(/\$/)
  })

  it('reads right for one tail, and without a crew or a comparison', () => {
    const m = scoreboardMessage({ paid: 1, scored: 1, theirsPct: null, yoursPct: null })
    expect(m).toBe('Copying real trades on Tailgate: 1 of my 1 tail paid.')
  })
})
