import { useLocalSearchParams } from 'expo-router'

import { CrewDetailScreen } from '@/features/crews/crew-detail-screen'

export default function Crew() {
  const { id, scout } = useLocalSearchParams<{ id: string; scout?: string }>()
  return <CrewDetailScreen id={id} scouting={scout === '1'} />
}
