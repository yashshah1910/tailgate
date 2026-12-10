import { useLocalSearchParams } from 'expo-router'
import { useRef } from 'react'

import type { TokenSheet } from '@/features/api/api-types'
import { TailPanel } from '@/features/tail/tail-panel'
import { CHASE_PCT, canTail, tooFarToCopy } from '@/features/tail/tail-rules'
import { TokenScreen } from '@/features/token/token-screen'

/** The token screen as a route: shared by the feed and Me stacks. */
export function TokenRoute() {
  const { mint, crew, side, trade, at, moved, price, exit } = useLocalSearchParams<{
    mint: string
    crew?: string
    side?: string
    trade?: string
    /** When the trade happened: past the tail window, or unknown, it opens as a plain buy. */
    at?: string
    /** Set when the price has moved too far since the trade to copy it at their price. */
    moved?: string
    /** Their price, when opened from a push: the chase rule is checked against the sheet's price. */
    price?: string
    /** Opened from a trader's exit you're holding through: the screen reads as a sale. */
    exit?: string
  }>()
  const candidate = trade && at && !moved && canTail(Number(at)) ? trade : undefined
  // Why this move, opened from the feed, can't be tailed: shown above the panel so a plain buy
  // never looks like a tail that silently didn't count.
  const reasonFor = (sheet: TokenSheet) => {
    if (!trade || exit) return undefined
    if (moved || (candidate && tooFarToCopy(Number(price), sheet.priceUsd)))
      return `The price has moved ${CHASE_PCT}% or more since their ${side === 'sell' ? 'sale' : 'buy'}, so this is a plain trade at today's price and won't count as a tail.`
    if (!candidate) return "Their move is over a day old, so this is a plain trade and won't count as a tail."
    if (side !== 'sell' && sheet.tradeSoldAt != null)
      return "They've sold most of this since, so buying now is a plain buy, not a tail of their move."
    return undefined
  }
  // Decided on the first sheet and kept: the sheet refreshes every 30 seconds, and a price
  // crossing the chase line mustn't turn Tail into Buy under your thumb.
  const decided = useRef<{ following?: string; reason?: string } | null>(null)
  const decide = (sheet: TokenSheet) => {
    if (!decided.current) {
      const reason = reasonFor(sheet)
      decided.current = { following: reason ? undefined : candidate, reason }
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
          note={decide(sheet).reason}
          sheet={sheet}
          side={side === 'sell' ? 'sell' : 'buy'}
          tradeId={following(sheet)}
        />
      )}
    />
  )
}
