import { useLocalSearchParams } from 'expo-router'

import { AthleteCardView } from '@/features/athlete/athlete-card-screen'

export default function Athlete() {
  const { wallet, label } = useLocalSearchParams<{ wallet: string; label?: string }>()
  return <AthleteCardView scoutLabel={label} wallet={wallet} />
}
