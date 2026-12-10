import { useLocalSearchParams } from 'expo-router'

import { CrewDetailScreen } from '@/features/crews/crew-detail-screen'

export default function Crew() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <CrewDetailScreen id={id} />
}
