import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createMMKV } from 'react-native-mmkv'

import { apiFetch } from '@/features/api/api-client'
import type { CrewDetail, CrewSummary } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'

const storage = createMMKV({ id: 'tailgate-prefs' })
const ACTIVE_CREW_KEY = 'active-crew'
const listeners = new Set<(id: string | null) => void>()

export function useCrews() {
  const { token } = useRequiredSession()
  return useQuery({ queryFn: () => apiFetch<CrewSummary[]>('/crews', { token }), queryKey: ['crews', token] })
}

export function useCrew(id: string | undefined) {
  const { token } = useRequiredSession()
  return useQuery({
    enabled: !!id,
    queryFn: () => apiFetch<CrewDetail>(`/crews/${id}`, { token }),
    queryKey: ['crew', id, token],
  })
}

/** The crew shown on Feed and League; defaults to your newest crew, then the demo crew. */
export function useActiveCrew() {
  const crews = useCrews()
  const [stored, setStored] = useState<string | null>(() => storage.getString(ACTIVE_CREW_KEY) ?? null)

  useEffect(() => {
    listeners.add(setStored)
    return () => {
      listeners.delete(setStored)
    }
  }, [])

  const list = crews.data ?? []
  const active = list.find((c) => c.id === stored) ?? list.find((c) => c.joined) ?? list[0] ?? null

  function setActive(id: string) {
    storage.set(ACTIVE_CREW_KEY, id)
    listeners.forEach((l) => l(id))
  }

  return { active, crews, setActive }
}
