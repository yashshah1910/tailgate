import { useLocalSearchParams } from 'expo-router'
import { useRef } from 'react'

import type { TokenSheet } from '@/features/api/api-types'
import { TailPanel } from '@/features/tail/tail-panel'
import { useMyTails } from '@/features/tail/tail-report'
import { CHASE_PCT, canTail, tooFarToCopy } from '@/features/tail/tail-rules'
import { TokenScreen } from '@/features/token/token-screen'
import { timeAgo } from '@/features/ui/format'

/** The token screen as a route: shared by the feed and Me stacks. */
export function TokenRoute() {
  const { mint, crew, side, trade, at, moved, out, price, exit, guide } = useLocalSearchParams<{
    mint: string
    crew?: string
    side?: string
    trade?: string
    /** When the trade happened: past the tail window, or unknown, it opens as a plain buy. */
    at?: string
    /** Set when the price has moved too far since the trade to copy it at their price. */
    moved?: string
    /** Set when the trader has since sold most of the buy: it opens as a plain buy. */
    out?: string
    /** Their price, when opened from a push: the chase rule is checked against the sheet's price. */
    price?: string
    /** Opened from a trader's exit you're holding through: the screen reads as a sale. */
    exit?: string
    /** Opened from the first-run guide's "Show me one". */
    guide?: string
  }>()
  const candidate = trade && at && !moved && !out && canTail(Number(at)) ? trade : undefined
  // One tail per trade is scored: a second swap on the same move is a plain buy, and says so.
  const myTails = useMyTails().data
  const tailedAlready = !!trade && !!myTails?.items.some((t) => t.tradeId === trade)
  // Why this move, opened from the feed, can't be tailed: shown above the panel so a plain buy
  // never looks like a tail that silently didn't count.
  const reasonFor = (sheet: TokenSheet) => {
    if (!trade || exit) return undefined
    // Sold comes first: it's the reason that holds whatever the price has done since.
    if (out || (side !== 'sell' && sheet.tradeSoldAt != null))
      return `They sold most of it${sheet.tradeSoldAt != null ? ` ${timeAgo(sheet.tradeSoldAt)}` : ' since'}, so buying now is a plain buy, not a tail of their move.`
    if (moved || (candidate && tooFarToCopy(Number(price), sheet.priceUsd)))
      return `The price has moved ${CHASE_PCT}% or more since their ${side === 'sell' ? 'sale' : 'buy'}, so this is a plain trade at today's price and won't count as a tail.`
    if (!candidate) return "Their move is over a day old, so this is a plain trade and won't count as a tail."
    if (tailedAlready)
      return 'You already tailed this move, and that first tail is the one scored on Me. Buying more is a plain buy.'
    return undefined
  }
  // Decided on the first sheet and kept: the sheet refreshes every 30 seconds, and a price
  // crossing the chase line mustn't turn Tail into Buy under your thumb.
  // Kept per move: a screen reused for another token or trade decides afresh.
  const decided = useRef<{ key: string; following?: string; reason?: string } | null>(null)
  const decide = (sheet: TokenSheet) => {
    const key = `${mint}:${trade ?? ''}:${side ?? ''}`
    if (decided.current?.key !== key) {
      const reason = reasonFor(sheet)
      decided.current = { following: reason ? undefined : candidate, key, reason }
    }
    return decided.current
  }
  const following = (sheet: TokenSheet) => decide(sheet).following
  // Says what the panel below will do: tail, sell (a trader you tailed got out), or a plain trade.
  const heading = (sheet: TokenSheet) =>
    exit
      ? 'Before you sell'
      : following(sheet)
        ? side === 'sell'
          ? 'Before you tail this sell'
          : 'Before you tail'
        : side === 'sell'
          ? 'Before you trade'
          : 'Before you buy'
  return (
    <TokenScreen
      crewId={crew}
      heading={heading}
      tradeId={crew ? trade : undefined}
      mint={mint}
      tailButton={(sheet) => (
        <TailPanel
          guide={guide === '1'}
          note={decide(sheet).reason}
          sheet={sheet}
          side={side === 'sell' ? 'sell' : 'buy'}
          tradeId={following(sheet)}
        />
      )}
    />
  )
}
