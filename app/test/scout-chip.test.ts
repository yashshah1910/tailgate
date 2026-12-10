import { describe, expect, it } from 'vitest'

import { canTail, scoutChip } from '@/features/tail/tail-rules'

const now = 1_000_000_000_000
const hour = 3600_000

describe("a scout's trade on the feed", () => {
  it('offers a tail on a fresh buy near their price', () => {
    expect(scoutChip({ at: now - hour, changePct: 12, side: 'buy' }, now)).toBe('tail')
    expect(scoutChip({ at: now - hour, changePct: null, side: 'buy' }, now)).toBe('tail')
  })

  it('only says how far it moved once copying would be chasing, up or down', () => {
    expect(scoutChip({ at: now - hour, changePct: 63.6, side: 'buy' }, now)).toBe('moved')
    expect(scoutChip({ at: now - hour, changePct: -71.2, side: 'buy' }, now)).toBe('moved')
  })

  it('offers nothing on sells or on trades past the tail window', () => {
    expect(scoutChip({ at: now - hour, changePct: 1, side: 'sell' }, now)).toBeNull()
    expect(scoutChip({ at: now - 25 * hour, changePct: 1, side: 'buy' }, now)).toBeNull()
    expect(canTail(now - 23 * hour, now)).toBe(true)
    expect(canTail(now - 24 * hour, now)).toBe(false)
  })
})

describe('the verdict on tailing', () => {
  it('waits for a scored tail, then counts the ones that paid', async () => {
    const { tailVerdict } = await import('@/features/tail/tail-rules')
    expect(tailVerdict({ averagePct: null, paid: 0, scored: 0, tails: 2 })).toBeNull()
    expect(tailVerdict({ averagePct: 8.44, paid: 2, scored: 3, tails: 3 })).toBe('2 of 3 tails paid, +8.4% on average')
    expect(tailVerdict({ averagePct: -12, paid: 0, scored: 1, tails: 1 })).toBe('0 of 1 tail paid, −12.0% on average')
  })
})

describe('your record copying one trader', () => {
  it('reads as a count until scored, then as a result', async () => {
    const { copyRecord } = await import('@/features/tail/tail-rules')
    expect(copyRecord({ averagePct: null, paid: 0, scored: 0, tails: 0 })).toBeNull()
    expect(copyRecord({ averagePct: null, paid: 0, scored: 0, tails: 1 })).toBe("You've tailed them once")
    expect(copyRecord({ averagePct: -4, paid: 0, scored: 1, tails: 1 })).toBe(
      "You've tailed them once: it didn't pay, −4.0%",
    )
    expect(copyRecord({ averagePct: 11, paid: 3, scored: 4, tails: 4 })).toBe(
      "You've tailed them 4 times: 3 of 4 paid, +11.0% on average",
    )
  })
})

describe('the chase rule from two prices', () => {
  it('blocks a tail only when both prices are known and 30% apart', async () => {
    const { tooFarToCopy } = await import('@/features/tail/tail-rules')
    expect(tooFarToCopy(1, 1.29)).toBe(false)
    expect(tooFarToCopy(1, 1.3)).toBe(true)
    expect(tooFarToCopy(1, 0.6)).toBe(true)
    expect(tooFarToCopy(NaN, 2)).toBe(false)
    expect(tooFarToCopy(1, null)).toBe(false)
  })
})

describe('exits to tell you about', () => {
  it("lists buys you tailed whose trader sold while you didn't: newest first, one per token, minus tokens you're done with", async () => {
    const { openExits } = await import('@/features/tail/tail-rules')
    const now = 1_000_000_000_000
    const t = (
      tradeId: string,
      leaderSoldAt: number | null,
      youSold = false,
      side: 'buy' | 'sell' = 'buy',
      token = tradeId,
    ) => ({
      leaderSoldAt,
      side,
      token: { address: token },
      tradeId,
      youSold,
    })
    const items = [
      t('held', now - 1000),
      t('old', now - 5 * 86_400_000),
      t('sold', now - 10, true),
      t('open', null),
      t('sell', now - 5, false, 'sell'),
      t('newer', now - 10),
      t('again', now - 20, false, 'buy', 'newer'),
    ]
    const ids = (xs: { tradeId: string }[]) => xs.map((i) => i.tradeId)
    expect(ids(openExits(items, now))).toEqual(['newer', 'held', 'old'])
    expect(ids(openExits(items, now, 3 * 86_400_000))).toEqual(['newer', 'held'])
    // Done with the token (sold here, or kept holding): every exit up to then goes, for every tail of it.
    expect(ids(openExits(items, now, Infinity, new Map([['newer', now - 5]])))).toEqual(['held', 'old'])
    // An exit after that is news again.
    expect(ids(openExits(items, now, Infinity, new Map([['newer', now - 15]])))).toEqual(['newer', 'held', 'old'])
  })
})

describe("a buy they've already sold", () => {
  it('shows as out, not as something to tail', async () => {
    const { scoutChip } = await import('@/features/tail/tail-rules')
    const now = 1_000_000_000_000
    expect(scoutChip({ at: now - 3600_000, changePct: 5, side: 'buy', soldAt: now - 600_000 }, now)).toBe('out')
    expect(scoutChip({ at: now - 3600_000, changePct: 5, side: 'buy', soldAt: null }, now)).toBe('tail')
  })
})

describe('a run of buys the trader got out of', () => {
  it('is out only when its oldest buy is, with the round trip against the run average', async () => {
    const { groupFeed } = await import('@/features/feed/group')
    const base = {
      athlete: { isScout: false, name: 'Bob', verified: false, wallet: 'bob' },
      changePct: 0,
      dex: null,
      isAnomalous: false,
      kudos: 0,
      note: null,
      nowPriceUsd: 1,
      side: 'buy' as const,
      tails: 0,
      token: { address: 'T', imageUrl: null, name: null, symbol: 'T' },
      tokenAmount: 100,
      txHash: null,
      youGaveKudos: false,
    }
    const newer = {
      ...base,
      at: 2_000,
      id: 'n',
      priceUsd: 2,
      soldAt: 5_000,
      soldPct: 50,
      soldPriceUsd: 3,
      volumeUsd: 200,
    }
    const older = {
      ...base,
      at: 1_000,
      id: 'o',
      priceUsd: 1,
      soldAt: 5_000,
      soldPct: 200,
      soldPriceUsd: 3,
      volumeUsd: 100,
    }
    const [run] = groupFeed([newer, older] as never)
    // Average price (2*200 + 1*100) / 300 = 1.667; sold at 3: +80%.
    expect(run!.count).toBe(2)
    expect(run!.soldPct).toBeCloseTo((3 / (500 / 300) - 1) * 100, 6)
    const [held] = groupFeed([newer, { ...older, soldAt: null, soldPct: null, soldPriceUsd: null }] as never)
    expect(held!.soldAt).toBeNull()
  })
})
