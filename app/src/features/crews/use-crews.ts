import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createMMKV } from 'react-native-mmkv'

import { apiFetch } from '@/features/api/api-client'
import type { CrewDetail, CrewSummary } from '@/features/api/api-types'
import { readSnapshot, writeSnapshot } from '@/features/api/snapshot'
import { useRequiredSession } from '@/features/session/session-provider'

const storage = createMMKV({ id: 'tailgate-prefs' })
const ACTIVE_CREW_KEY = 'active-crew'
const listeners = new Set<(id: string | null) => void>()

export function useCrews() {
  const { token, athlete } = useRequiredSession()
  const key = `crews:${athlete.wallet}`
  return useQuery({
    // The last list this wallet saw, until a fresh one comes: the feed opens even with the server down.
    initialData: () => readSnapshot<CrewSummary[]>(key)?.data,
    initialDataUpdatedAt: () => readSnapshot(key)?.at,
    queryFn: async () => {
      const list = await apiFetch<CrewSummary[]>('/crews', { token })
      writeSnapshot(key, list)
      return list
    },
    queryKey: ['crews', token],
  })
}

export function useCrew(id: string | undefined) {
  const { token, athlete } = useRequiredSession()
  const key = `crew:${athlete.wallet}:${id}`
  return useQuery({
    enabled: !!id,
    // Kept like the list (see useCrews): offline, the roster still lays out the table and the kits.
    initialData: () => (id ? readSnapshot<CrewDetail>(key)?.data : undefined),
    initialDataUpdatedAt: () => (id ? readSnapshot(key)?.at : undefined),
    queryFn: async () => {
      const crew = await apiFetch<CrewDetail>(`/crews/${id}`, { token })
      writeSnapshot(key, crew)
      return crew
    },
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
