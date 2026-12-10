import type { InfiniteData } from '@tanstack/react-query'

import type { FeedItem } from '@/features/api/api-types'

type FeedPages = InfiniteData<{ items: FeedItem[] }>

/**
 * The feed's cached tickets for `mint`, repriced at `nowPriceUsd`. The token sheet fetches a fresher
 * price than a feed loaded a minute ago; writing it back means the ticket you return to agrees with
 * the sheet you just read, instead of a memecoin's move showing two different numbers.
 */
export function repriceFeed(data: FeedPages | undefined, mint: string, nowPriceUsd: number): FeedPages | undefined {
  if (!data) return data
  let changed = false
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => {
      if (item.token.address !== mint || item.nowPriceUsd === nowPriceUsd) return item
      changed = true
      const changePct = item.priceUsd > 0 ? (nowPriceUsd / item.priceUsd - 1) * 100 : item.changePct
      return { ...item, changePct, nowPriceUsd }
    }),
  }))
  return changed ? { ...data, pages } : data
}
