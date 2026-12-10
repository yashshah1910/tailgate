import { useLocalSearchParams } from 'expo-router'

import { TailPanel } from '@/features/tail/tail-panel'
import { canTail } from '@/features/tail/tail-rules'
import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew, side, trade, at } = useLocalSearchParams<{
    mint: string
    crew?: string
    side?: string
    trade?: string
    /** When the trade happened: past the tail window it opens as a plain buy, not a tail. */
    at?: string
  }>()
  const following = trade && (!at || canTail(Number(at))) ? trade : undefined
  return (
    <TokenScreen
      crewId={crew}
      following={!!following}
      mint={mint}
      tailButton={(sheet) => <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} tradeId={following} />}
    />
  )
}
