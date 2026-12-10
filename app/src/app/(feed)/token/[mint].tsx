import { useLocalSearchParams } from 'expo-router'

import { TailPanel } from '@/features/tail/tail-panel'
import { canTail } from '@/features/tail/tail-rules'
import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew, side, trade, at, moved } = useLocalSearchParams<{
    mint: string
    crew?: string
    side?: string
    trade?: string
    /** When the trade happened: past the tail window, or unknown, it opens as a plain buy. */
    at?: string
    /** Set when the price has moved too far since the trade to copy it at their price. */
    moved?: string
  }>()
  const following = trade && at && !moved && canTail(Number(at)) ? trade : undefined
  return (
    <TokenScreen
      crewId={crew}
      following={!!following}
      mint={mint}
      tailButton={(sheet) => <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} tradeId={following} />}
    />
  )
}
