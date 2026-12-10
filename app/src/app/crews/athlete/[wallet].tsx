import { useLocalSearchParams } from 'expo-router'

import { AthleteCardView } from '@/features/athlete/athlete-card-screen'

export default function Athlete() {
  const { wallet, crew, label } = useLocalSearchParams<{ wallet: string; crew?: string; label?: string }>()
  return <AthleteCardView scoutInto={crew} scoutLabel={label} wallet={wallet} />
}
