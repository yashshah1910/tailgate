import { useLocalSearchParams } from 'expo-router'

import { TailPanel } from '@/features/tail/tail-panel'
import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew, side, trade } = useLocalSearchParams<{
    mint: string
    crew?: string
    side?: string
    trade?: string
  }>()
  return (
    <TokenScreen
      crewId={crew}
      following={!!trade}
      mint={mint}
      tailButton={(sheet) => <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} tradeId={trade} />}
    />
  )
}
