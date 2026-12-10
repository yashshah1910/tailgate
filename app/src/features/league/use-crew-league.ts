import { useQuery } from '@tanstack/react-query'

import { apiFetch } from '@/features/api/api-client'
import type { CrewLeagueRow } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'

/** How the server decides who ranks this week. */
export interface RankRules {
  minStakeUsd: number
  minTokens: number
}

export interface CrewLeague {
  weekStart: number
  weekEnd: number
  rules?: RankRules
  rows: CrewLeagueRow[]
}

/** A crew's table for this week. The League tab and the crew's roster share one cached copy. */
export function useCrewLeague(crewId: string | undefined) {
  const { token } = useRequiredSession()
  return useQuery({
    enabled: !!crewId,
    queryFn: () => apiFetch<CrewLeague>(`/crews/${crewId!}/league`, { token }),
    queryKey: ['crew-league', crewId, token],
  })
}
