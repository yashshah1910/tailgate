import { useLocalSearchParams } from 'expo-router'

import { TailPanel } from '@/features/tail/tail-panel'
import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew, side } = useLocalSearchParams<{
    mint: string
    crew?: string
    /** "sell" when opened from a trader's exit: the panel offers to sell what you hold. */
    side?: string
  }>()
  return (
    <TokenScreen
      crewId={crew}
      mint={mint}
      tailButton={(sheet) => <TailPanel sheet={sheet} side={side === 'sell' ? 'sell' : 'buy'} />}
    />
  )
}
