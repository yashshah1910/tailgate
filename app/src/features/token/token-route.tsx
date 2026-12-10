import { useLocalSearchParams } from 'expo-router'

import type { TokenSheet } from '@/features/api/api-types'
import { TailPanel } from '@/features/tail/tail-panel'
import { canTail, tooFarToCopy } from '@/features/tail/tail-rules'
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
  // Decided once per sheet, for the heading and the panel alike.
  const following = (sheet: TokenSheet) =>
    candidate &&
    !tooFarToCopy(Number(price), sheet.priceUsd) &&
    // A buy the trader is out of (half sold, as the feed counts it) is never offered as a tail.
    !(side !== 'sell' && sheet.tradeSoldAt != null)
      ? candidate
      : undefined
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
        <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} tradeId={following(sheet)} />
      )}
    />
  )
}
