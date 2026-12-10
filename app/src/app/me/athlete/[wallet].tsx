import { useLocalSearchParams } from 'expo-router'

import { AthleteCardView } from '@/features/athlete/athlete-card-screen'

export default function Athlete() {
  const { wallet } = useLocalSearchParams<{ wallet: string }>()
  return <AthleteCardView wallet={wallet} />
}
