import { describe, expect, it } from 'vitest'

import type { FeedItem } from '@/features/api/api-types'
import { repriceFeed } from '@/features/feed/sync-price'

const item = (id: string, mint: string, priceUsd: number, nowPriceUsd: number) =>
  ({ changePct: (nowPriceUsd / priceUsd - 1) * 100, id, nowPriceUsd, priceUsd, token: { address: mint } }) as FeedItem

describe('repriceFeed', () => {
  it("reprices only that token's tickets, from their own entry price", () => {
    const data = { pageParams: [undefined], pages: [{ items: [item('a', 'AC', 2, 1), item('b', 'X', 1, 1)] }] }
    const out = repriceFeed(data, 'AC', 0.5)!
    expect(out.pages[0]!.items[0]).toMatchObject({ changePct: -75, nowPriceUsd: 0.5 })
    expect(out.pages[0]!.items[1]).toBe(data.pages[0]!.items[1])
  })

  it('leaves the cache untouched when nothing changes', () => {
    const data = { pageParams: [undefined], pages: [{ items: [item('a', 'AC', 2, 1)] }] }
    expect(repriceFeed(data, 'AC', 1)).toBe(data)
    expect(repriceFeed(undefined, 'AC', 1)).toBeUndefined()
  })
})
