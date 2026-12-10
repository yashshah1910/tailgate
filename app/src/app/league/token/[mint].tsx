import { useLocalSearchParams } from 'expo-router'

import { TailPanel } from '@/features/tail/tail-panel'
import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew } = useLocalSearchParams<{ mint: string; crew?: string }>()
  return <TokenScreen crewId={crew} mint={mint} tailButton={(sheet) => <TailPanel sheet={sheet} />} />
}
