import { describe, expect, it } from 'vitest'

import type { FeedItem } from '@/features/api/api-types'
import { dexName, groupFeed } from '@/features/feed/group'

const H = 3600_000
let n = 0
function item(over: Partial<FeedItem> & { wallet?: string } = {}): FeedItem {
  const { wallet = 'alice', ...rest } = over
  return {
    id: String(n++),
    athlete: { wallet, name: wallet, verified: false, isDemoWallet: false },
    side: 'buy',
    token: { address: 'TOK', symbol: 'TOK', name: 'Token', imageUrl: null },
    tokenAmount: 100,
    volumeUsd: 100,
    priceUsd: 1,
    nowPriceUsd: 2,
    changePct: 100,
    dex: 'pump-fun',
    txHash: 'sig',
    at: 10 * H,
    isAnomalous: false,
    kudos: 0,
    youGaveKudos: false,
    ...rest,
  }
}

describe('groupFeed', () => {
  it('folds a run of the same athlete, token and side into one post', () => {
    const out = groupFeed([
      item({ at: 10 * H, priceUsd: 1, volumeUsd: 100 }),
      item({ at: 9 * H, priceUsd: 3, volumeUsd: 300, kudos: 2 }),
    ])
    expect(out).toHaveLength(1)
    expect(out[0]!.count).toBe(2)
    expect(out[0]!.volumeUsd).toBe(400)
    // Volume-weighted entry: (1*100 + 3*300) / 400 = 2.5, now at 2 -> -20%.
    expect(out[0]!.priceUsd).toBeCloseTo(2.5)
    expect(out[0]!.changePct).toBeCloseTo(-20)
    expect(out[0]!.kudos).toBe(2)
  })

  it('keeps trades apart across athletes, sides, tokens or more than 3 hours', () => {
    const out = groupFeed([
      item({ at: 10 * H }),
      item({ at: 10 * H - 1, wallet: 'bob' }),
      item({ at: 9 * H, side: 'sell' }),
      item({ at: 8 * H, token: { address: 'OTHER', symbol: 'O', name: 'O', imageUrl: null } }),
      item({ at: 8 * H - 1 }),
      item({ at: 4 * H }),
    ])
    expect(out.map((e) => e.count)).toEqual([1, 1, 1, 1, 1, 1])
  })

  it('remembers that you gave kudos to any trade in the run', () => {
    const out = groupFeed([item({ at: 10 * H }), item({ at: 9 * H, youGaveKudos: true })])
    expect(out[0]!.youGaveKudos).toBe(true)
  })

  it('hides the total when any trade in the run hides its amount', () => {
    const out = groupFeed([item({ at: 10 * H }), item({ at: 9 * H, volumeUsd: null, tokenAmount: null })])
    expect(out[0]!.volumeUsd).toBeNull()
  })
})

describe('dexName', () => {
  it('names known venues and tidies unknown slugs', () => {
    expect(dexName('pump-fun')).toBe('Pump.fun')
    expect(dexName('raydium-clmm')).toBe('Raydium')
    expect(dexName('somedex_v2')).toMatch(/^Somedex/)
    expect(dexName(null)).toBeNull()
  })
})
