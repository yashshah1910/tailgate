import { describe, expect, it } from 'vitest'
import { rankScores, scoreWeek, weekRange, weekStart, publicScore } from '../src/scoring'
import type { Trade } from '../src/trades'

const MON = Date.parse('2026-12-07T00:00:00Z')
const range = weekRange(MON + 3600_000)

let n = 0
function t(over: Partial<Trade>): Trade {
  return {
    id: String(n++),
    wallet: 'alice',
    blockTs: MON + 3600_000,
    txHash: 'sig',
    side: 'buy',
    tokenAddress: 'A',
    quoteAddress: 'SOL',
    tokenAmount: 100,
    priceUsd: 1,
    volumeUsd: 100,
    poolDex: null,
    isAnomalous: false,
    ...over,
  }
}

describe('weekStart', () => {
  it('starts weeks on Monday 00:00 UTC', () => {
    expect(weekStart(Date.parse('2026-12-10T15:00:00Z'))).toBe(MON)
    expect(weekStart(Date.parse('2026-12-13T23:59:00Z'))).toBe(MON)
    expect(weekStart(Date.parse('2026-12-14T00:00:00Z'))).toBe(Date.parse('2026-12-14T00:00:00Z'))
  })
})

describe('scoreWeek', () => {
  it('marks a thin token down but never up: a rug counts as the loss, a self-pump as nothing', () => {
    const rugged = scoreWeek('alice', [t({})], { A: 0.01 }, range, new Set(['A']))
    expect(rugged.pnlUsd).toBeLessThan(0)
    const pumped = scoreWeek('alice', [t({})], { A: 50 }, range, new Set(['A']))
    expect(pumped.pnlUsd).toBe(0)
  })

  it("doesn't count a gain realized in a thin pool, which a side wallet could pump first", () => {
    const sold = [t({}), t({ blockTs: MON + 7200_000, side: 'sell', volumeUsd: 1000 })]
    expect(scoreWeek('alice', sold, {}, range).pnlUsd).toBeGreaterThan(0)
    expect(scoreWeek('alice', sold, {}, range, new Set(['A'])).pnlUsd).toBe(0)
  })

  it('marks an open position to the current price', () => {
    const s = scoreWeek('alice', [t({})], { A: 1.5 }, range)
    expect(s.boughtUsd).toBe(100)
    expect(s.pnlUsd).toBeCloseTo(50)
    expect(s.roiPct).toBeCloseTo(50)
    expect(s.winRate).toBe(1)
    // One position isn't enough to rank.
    expect(s.ranked).toBe(false)
  })

  it('ranks only $50 or more across at least two tokens', () => {
    const two = [t({}), t({ tokenAddress: 'B' })]
    expect(scoreWeek('alice', two, {}, range).ranked).toBe(true)
    const small = [t({ volumeUsd: 20 }), t({ tokenAddress: 'B', volumeUsd: 20 })]
    expect(scoreWeek('alice', small, {}, range).ranked).toBe(false)
  })

  it('realises PnL on sells against the average cost of this week', () => {
    const trades = [
      t({ tokenAmount: 100, volumeUsd: 100 }), // cost 1.00
      t({ tokenAmount: 100, volumeUsd: 300, blockTs: MON + 2 * 3600_000 }), // cost 3.00, avg 2.00
      t({ side: 'sell', tokenAmount: 100, volumeUsd: 250, blockTs: MON + 3 * 3600_000 }), // +50 realised
    ]
    const s = scoreWeek('alice', trades, { A: 2 }, range)
    expect(s.pnlUsd).toBeCloseTo(50) // 100 left at cost 2, price 2
    expect(s.roiPct).toBeCloseTo(12.5)
  })

  it('ignores sells of tokens bought before this week', () => {
    const s = scoreWeek('alice', [t({ side: 'sell', tokenAmount: 50, volumeUsd: 500 })], {}, range)
    expect(s.boughtUsd).toBe(0)
    expect(s.pnlUsd).toBe(0)
    expect(s.ranked).toBe(false)
  })

  it('excludes anomalous trades, other wallets and other weeks', () => {
    const trades = [t({ isAnomalous: true }), t({ wallet: 'bob' }), t({ blockTs: MON - 1 }), t({ blockTs: range.end })]
    expect(scoreWeek('alice', trades, { A: 2 }, range).trades).toBe(0)
  })

  it('values an open position at cost when there is no price', () => {
    expect(scoreWeek('alice', [t({})], {}, range).pnlUsd).toBe(0)
  })

  it('does not rank weeks under the minimum volume', () => {
    expect(scoreWeek('alice', [t({ volumeUsd: 10, tokenAmount: 10 })], { A: 5 }, range).ranked).toBe(false)
  })

  it('picks the best call by percent return', () => {
    const s = scoreWeek('alice', [t({}), t({ tokenAddress: 'B' })], { A: 1.1, B: 3 }, range)
    expect(s.best?.tokenAddress).toBe('B')
    expect(s.best?.returnPct).toBeCloseTo(200)
  })
})

describe('rankScores', () => {
  it('puts ranked athletes first, ordered by ROI', () => {
    const base = { boughtUsd: 100, pnlUsd: 0, winRate: null, trades: 1, best: null }
    const ranked = rankScores([
      { ...base, wallet: 'small', roiPct: 900, ranked: false },
      { ...base, wallet: 'b', roiPct: 5, ranked: true },
      { ...base, wallet: 'a', roiPct: 20, ranked: true },
    ])
    expect(ranked.map((s) => s.wallet)).toEqual(['a', 'b', 'small'])
  })
})

describe('publicScore', () => {
  const s = {
    wallet: 'w',
    boughtUsd: 120,
    pnlUsd: 30,
    roiPct: 25,
    winRate: 0.5,
    trades: 3,
    best: { tokenAddress: 'T', boughtUsd: 100, realizedUsd: 20, unrealizedUsd: 10, pnlUsd: 30, returnPct: 30 },
    ranked: true,
  }

  it('keeps everything when amounts are visible', () => {
    expect(publicScore(s, false)).toEqual(s)
  })

  it('drops every dollar figure when the athlete hides amounts', () => {
    const p = publicScore(s, true)
    expect(p.boughtUsd).toBeNull()
    expect(p.pnlUsd).toBeNull()
    expect(p.best).toEqual({ tokenAddress: 'T', returnPct: 30 })
    expect(p.roiPct).toBe(25)
    expect(JSON.stringify(p)).not.toMatch(/Usd":\d/)
  })
})
