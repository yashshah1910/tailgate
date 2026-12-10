import { describe, expect, it } from 'vitest'

import {
  displaySymbol,
  formatAmount,
  formatPrice,
  formatUsd,
  groupDigits,
  moveCaption,
  ordinal,
  rosterCount,
  spokenPct,
  timeAgo,
  trackRecordLine,
} from '@/features/ui/format'
import { bragMessage } from '@/features/league/brag'

describe('groupDigits', () => {
  it('groups in threes without Intl, trimming trailing zeros', () => {
    expect(groupDigits(5000)).toBe('5,000')
    expect(groupDigits(1234567.5, 2)).toBe('1,234,567.5')
    expect(groupDigits(-3027)).toBe('-3,027')
    expect(groupDigits(12.0, 2)).toBe('12')
  })
})

describe('formatUsd', () => {
  it('uses one rule for when to shorten, so side-by-side figures match', () => {
    expect(formatUsd(8878, { signed: true })).toBe('+$8.9k')
    expect(formatUsd(-8878)).toBe('−$8.9k')
    expect(formatUsd(48_140)).toBe('$48.1k')
    expect(formatUsd(3000)).toBe('$3k')
    expect(formatUsd(535)).toBe('$535')
    expect(formatUsd(9.5)).toBe('$9.50')
    expect(formatUsd(10)).toBe('$10')
    expect(formatUsd(2_500_000)).toBe('$2.50M')
  })

  it('rolls over at the boundary instead of showing $1000k', () => {
    expect(formatUsd(999.7)).toBe('$1k')
    expect(formatUsd(999_960)).toBe('$1.00M')
  })
})

describe('formatPrice and formatAmount', () => {
  it('group big prices and keep small ones precise', () => {
    expect(formatPrice(3027.456)).toBe('$3,027.46')
    expect(formatPrice(133.8)).toBe('$133.80')
    expect(formatPrice(5)).toBe('$5.00')
    expect(formatPrice(0.00001234)).toBe('$0.00001234')
    expect(formatAmount(1500)).toBe('1.5k')
    expect(formatAmount(999_960)).toBe('1.00M')
    expect(formatPrice(1.2e-7)).toBe('$0.00000012')
    expect(formatPrice(0.5)).toBe('$0.50')
    expect(formatAmount(0.12345)).toBe('0.1235')
  })
})

describe('timeAgo', () => {
  it('keeps the phrase together so it never wraps mid-way', () => {
    expect(timeAgo(0, 15 * 60_000)).toBe('15\u00A0min\u00A0ago')
    expect(timeAgo(0, 3 * 3600_000)).not.toMatch(/ /)
  })
})

describe('displaySymbol', () => {
  it('capitalises an all-lowercase ticker and keeps deliberate mixed case', () => {
    expect(displaySymbol('coc')).toBe('COC')
    expect(displaySymbol('jitoSOL')).toBe('jitoSOL')
    expect(displaySymbol(null)).toBeNull()
  })
})

describe('moveCaption', () => {
  it('says whether a sell got out in time or too soon, so the colour reads right', () => {
    expect(moveCaption('sell', 8)).toBe('missed since\nthey sold')
    expect(moveCaption('sell', -8)).toBe('dodged since\nthey sold')
    expect(moveCaption('sell', 0.01)).toBe('since they\nsold')
    expect(moveCaption('buy', -8)).toBe('since they\nbought')
  })

  it('reads a flat move as no change', () => {
    expect(spokenPct(-0.02)).toBe('no change')
  })
})

describe('ordinal', () => {
  it('handles the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '103rd',
      '111th',
    ])
  })
})

describe('rosterCount', () => {
  it('counts scouts apart from athletes', () => {
    expect(rosterCount(1)).toBe('1 athlete')
    expect(rosterCount(3, 0)).toBe('3 athletes')
    expect(rosterCount(1, 2)).toBe('1 athlete, 2 scouts')
    expect(rosterCount(2, 1)).toBe('2 athletes, 1 scout')
  })
})

describe('formatPrice under a dollar', () => {
  it('keeps cents and never leaves a bare decimal point', () => {
    expect(formatPrice(0.5)).toBe('$0.50')
    expect(formatPrice(0.12)).toBe('$0.12')
    expect(formatPrice(0.99999)).toBe('$1.00')
    expect(formatPrice(0.0001062)).toBe('$0.0001062')
  })
})

describe('bragMessage', () => {
  it('shares place and return, never dollars', () => {
    const msg = bragMessage(
      { id: 'x', inviteCode: 'FRND42', rank: 2, roiPct: 41.3 },
      'Sunday Degens',
      'https://t/i/FRND42?s=x',
    )
    expect(msg).toContain("I'm 2nd in Sunday Degens this week, +41.3%")
    expect(msg).not.toMatch(/\$/)
  })
})

describe('trackRecordLine', () => {
  it('reads as profit and hit rate', () => {
    expect(trackRecordLine({ realizedUsd: 41_230, unrealizedUsd: 0, tokens: 14, wins: 9, closed: 14 })).toBe(
      '+$41.2k overall, 9 of 14 tokens sold at a profit',
    )
    expect(
      trackRecordLine({ realizedUsd: 452_900, unrealizedUsd: -273_200, tokens: 79, wins: null, closed: null }),
    ).toBe('+$179.7k overall across 79 tokens')
    expect(trackRecordLine({ realizedUsd: 8100, tokens: 1, wins: 1, closed: 1 })).toBe(
      '+$8.1k overall, 1 of 1 token sold at a profit',
    )
  })
})
