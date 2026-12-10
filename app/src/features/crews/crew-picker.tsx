import { ScrollView } from 'react-native'

import type { CrewSummary } from '@/features/api/api-types'
import { Pill } from '@/features/ui/components'

export function CrewPicker({
  crews,
  activeId,
  onChange,
}: {
  crews: CrewSummary[]
  activeId: string | null
  onChange: (id: string) => void
}) {
  if (crews.length < 2) return null
  return (
    <ScrollView contentContainerClassName="gap-2 px-4 pb-3" horizontal showsHorizontalScrollIndicator={false}>
      {crews.map((c) => (
        <Pill
          active={c.id === activeId}
          key={c.id}
          label={c.isDemo ? `${c.name} · demo` : c.name}
          onPress={() => onChange(c.id)}
        />
      ))}
    </ScrollView>
  )
}
