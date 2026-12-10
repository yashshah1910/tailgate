import type { FeedItem } from '@/features/api/api-types'

/** A feed entry: one trade, or a run of the same athlete buying (or selling) the same token. */
export interface FeedEntry extends FeedItem {
  /** How many trades this entry stands for. */
  count: number
  /** When its oldest trade happened (the same as `at` for a single trade). */
  firstAt: number
  /**
   * On a sell that took the trader out of a buy shown further down: that buy, folded in, so the
   * feed tells the trade once, in at one price and out at another.
   */
  roundTrip?: { buyAt: number; buyPriceUsd: number; buys: number; pct: number | null }
}

const RUN_WINDOW_MS = 3 * 3600_000

/**
 * Traders often ladder into a position with several small swaps a minute apart. Showing each
 * one buries the rest of the crew, so a run of same-side trades on one token by one athlete
 * within a few hours becomes one entry, priced at its volume-weighted average.
 * `items` must be newest first, as the API returns them.
 */
export function groupFeed(items: FeedItem[]): FeedEntry[] {
  const out: (Omit<FeedEntry, 'firstAt'> & { oldestAt: number; weight: number; priceSum: number })[] = []
  for (const item of items) {
    const prev = out[out.length - 1]
    if (
      prev &&
      prev.athlete.wallet === item.athlete.wallet &&
      prev.token.address === item.token.address &&
      prev.side === item.side &&
      prev.oldestAt - item.at <= RUN_WINDOW_MS
    ) {
      const w = item.volumeUsd ?? 1
      prev.count += 1
      prev.oldestAt = item.at
      prev.weight += w
      prev.priceSum += item.priceUsd * w
      prev.priceUsd = prev.priceSum / prev.weight
      prev.tokenAmount =
        prev.tokenAmount != null && item.tokenAmount != null ? prev.tokenAmount + item.tokenAmount : null
      prev.volumeUsd = prev.volumeUsd != null && item.volumeUsd != null ? prev.volumeUsd + item.volumeUsd : null
      prev.kudos += item.kudos
      prev.youGaveKudos = prev.youGaveKudos || item.youGaveKudos
      prev.isAnomalous = prev.isAnomalous || item.isAnomalous
      prev.changePct = prev.nowPriceUsd != null ? (prev.nowPriceUsd / prev.priceUsd - 1) * 100 : prev.changePct
      // The run is out only once its oldest buy is (the exit rule counts every buy after it), and
      // its round trip is against the run's average price, not the newest buy's.
      prev.soldAt = item.soldAt ?? null
      prev.soldPriceUsd = item.soldPriceUsd ?? null
      prev.soldPct =
        prev.soldAt != null && prev.soldPriceUsd != null && prev.priceUsd > 0
          ? (prev.soldPriceUsd / prev.priceUsd - 1) * 100
          : null
      continue
    }
    const w = item.volumeUsd ?? 1
    out.push({ ...item, count: 1, oldestAt: item.at, priceSum: item.priceUsd * w, weight: w })
  }
  return pairRoundTrips(
    out.map(({ oldestAt, weight: _w, priceSum: _p, ...entry }) => ({ ...entry, firstAt: oldestAt })),
  )
}

/**
 * A buy and the sale that got the trader out of it (by the server's half-sold rule) become one
 * entry at the sale's place: the newer news, with the whole trade on it. Who tailed and cheered
 * the buy carries over. A buy whose sale isn't loaded, or a sale that was only a trim, stays as is.
 */
export function pairRoundTrips(entries: FeedEntry[]): FeedEntry[] {
  const folded = new Set<FeedEntry>()
  const out: FeedEntry[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    if (folded.has(e)) continue
    if (e.side !== 'sell') {
      out.push(e)
      continue
    }
    // The newest buy of theirs in this token, older than this sale, that this sale got them out of.
    const buy = entries
      .slice(i + 1)
      .find(
        (b) =>
          !folded.has(b) &&
          b.side === 'buy' &&
          b.athlete.wallet === e.athlete.wallet &&
          b.token.address === e.token.address &&
          b.soldAt != null &&
          b.soldAt >= e.firstAt &&
          b.soldAt <= e.at,
      )
    if (!buy) {
      out.push(e)
      continue
    }
    folded.add(buy)
    out.push({
      ...e,
      kudos: e.kudos + buy.kudos,
      roundTrip: { buyAt: buy.at, buyPriceUsd: buy.priceUsd, buys: buy.count, pct: buy.soldPct ?? null },
      tails: (e.tails ?? 0) + (buy.tails ?? 0),
      youGaveKudos: e.youGaveKudos || buy.youGaveKudos,
      youTailed: !!(e.youTailed || buy.youTailed),
    })
  }
  return out
}

const DEX_NAMES: Record<string, string> = {
  meteora: 'Meteora',
  orca: 'Orca',
  pancakeswap: 'PancakeSwap',
  'pump-fun': 'Pump.fun',
  pumpswap: 'PumpSwap',
  raydium: 'Raydium',
  stonkfun: 'Stonk.fun',
  zerofi: 'ZeroFi',
}

/** CoinGecko's DEX ids ("meteora-dlmm-pro", "pump-fun") as the names people know. */
export function dexName(id: string | null) {
  if (!id) return null
  const key = id.toLowerCase().replace(/_/g, '-')
  if (DEX_NAMES[key]) return DEX_NAMES[key]
  const family = key.split('-')[0]!
  return DEX_NAMES[family] ?? family.charAt(0).toUpperCase() + family.slice(1)
}

/** A feed row: a post, or a fold standing in for more posts from the same athlete. */
export type FeedRow = { kind: 'post'; entry: FeedEntry } | { kind: 'more'; key: string; name: string; hidden: number }

/**
 * One busy trader shouldn't bury everyone else. After `keep` posts in a row from the same
 * athlete, the rest of that streak folds into a "more" row until `expanded` has its key.
 */
export function foldStreaks(entries: FeedEntry[], expanded: ReadonlySet<string>, keep = 2): FeedRow[] {
  const rows: FeedRow[] = []
  for (let i = 0; i < entries.length;) {
    const wallet = entries[i]!.athlete.wallet
    let j = i
    while (j < entries.length && entries[j]!.athlete.wallet === wallet) j++
    const streak = entries.slice(i, j)
    // Keyed by the streak's oldest post, so a fresh trade landing on top doesn't refold it.
    const key = `${wallet}:${streak[streak.length - 1]!.id}`
    const shown = expanded.has(key) || streak.length <= keep + 1 ? streak : streak.slice(0, keep)
    for (const entry of shown) rows.push({ kind: 'post', entry })
    if (shown.length < streak.length)
      rows.push({
        kind: 'more',
        key,
        name: streak[0]!.athlete.name ?? 'this athlete',
        hidden: streak.length - shown.length,
      })
    i = j
  }
  return rows
}
