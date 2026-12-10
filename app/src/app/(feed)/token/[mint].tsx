import { useLocalSearchParams } from 'expo-router'

import { TokenScreen } from '@/features/token/token-screen'

export default function Token() {
  const { mint, crew } = useLocalSearchParams<{ mint: string; crew?: string }>()
  return <TokenScreen crewId={crew} mint={mint} />
}
