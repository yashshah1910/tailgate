import { useLocalSearchParams } from 'expo-router'

import type { TokenSheet } from '@/features/api/api-types'
import { TailPanel } from '@/features/tail/tail-panel'
import { canTail, tooFarToCopy } from '@/features/tail/tail-rules'
import { TokenScreen } from '@/features/token/token-screen'

/** The token screen as a route: shared by the feed and Me stacks. */
export function TokenRoute() {
  const { mint, crew, side, trade, at, moved, price, wallet, exit } = useLocalSearchParams<{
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
    /** Whose trade, when opened from a push: a buy they've since sold opens as a plain buy. */
    wallet?: string
    /** Opened from a trader's exit you're holding through: the screen reads as a sale. */
    exit?: string
  }>()
  const candidate = trade && at && !moved && canTail(Number(at)) ? trade : undefined
  // Decided once per sheet, for the heading and the panel alike.
  const following = (sheet: TokenSheet) =>
    candidate &&
    !tooFarToCopy(Number(price), sheet.priceUsd) &&
    !(
      side !== 'sell' &&
      wallet &&
      sheet.entries.some((e) => e.wallet === wallet && e.side === 'sell' && e.at > Number(at))
    )
      ? candidate
      : undefined
  return (
    <TokenScreen
      crewId={crew}
      following={(sheet) => !!following(sheet)}
      selling={!!exit}
      mint={mint}
      tailButton={(sheet) => (
        <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} tradeId={following(sheet)} />
      )}
    />
  )
}
