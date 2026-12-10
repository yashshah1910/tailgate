import { describe, expect, it } from 'vitest'

import type { FeedItem } from '@/features/api/api-types'
import { dexName, foldStreaks, groupFeed } from '@/features/feed/group'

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

describe('foldStreaks', () => {
  const streak = (wallet: string, k: number) =>
    groupFeed([]).concat(
      Array.from({ length: k }, (_, i) => ({ ...item({ wallet, at: 100 * H - i * 4 * H }), count: 1 })),
    )

  it('folds a long streak from one athlete after two posts', () => {
    const rows = foldStreaks([...streak('alice', 6), ...streak('bob', 1)], new Set())
    expect(rows.map((r) => r.kind)).toEqual(['post', 'post', 'more', 'post'])
    expect(rows[2]).toMatchObject({ kind: 'more', hidden: 4, name: 'alice' })
  })

  it('shows a streak of three in full rather than hiding one post', () => {
    expect(foldStreaks(streak('alice', 3), new Set()).every((r) => r.kind === 'post')).toBe(true)
  })

  it('unfolds a streak once its key is expanded', () => {
    const entries = streak('alice', 6)
    const more = foldStreaks(entries, new Set()).find((r) => r.kind === 'more')!
    expect(foldStreaks(entries, new Set([more.kind === 'more' ? more.key : '']))).toHaveLength(6)
  })

  it('keeps a streak open when a newer trade from the same athlete arrives', () => {
    const entries = streak('alice', 6)
    const more = foldStreaks(entries, new Set()).find((r) => r.kind === 'more')!
    const open = new Set([more.kind === 'more' ? more.key : ''])
    expect(foldStreaks([...streak('alice', 1), ...entries], open)).toHaveLength(7)
  })
})
