import { useMutation, useQuery } from '@tanstack/react-query'
import { createMMKV } from 'react-native-mmkv'

import { apiFetch } from '@/features/api/api-client'
import { useRequiredSession } from '@/features/session/session-provider'

export interface PrivacySettings {
  showAmounts: boolean
  inSeekerLeague: boolean
  verified: boolean
}

export type PrivacyPatch = Partial<Pick<PrivacySettings, 'showAmounts' | 'inSeekerLeague'>>

/** Your privacy choices, shared by Me and the first-run prompt, with the switch shown where you put it. */
export function usePrivacy() {
  const { token } = useRequiredSession()
  const me = useQuery({
    queryFn: () => apiFetch<PrivacySettings>('/athletes/me', { token }),
    queryKey: ['me', token],
  })
  const update = useMutation({
    mutationFn: (patch: PrivacyPatch) => apiFetch('/athletes/me', { body: patch, method: 'PATCH', token }),
    onSuccess: () => void me.refetch(),
  })
  const pending = update.isPending ? update.variables : undefined
  return {
    inSeekerLeague: pending?.inSeekerLeague ?? me.data?.inSeekerLeague ?? true,
    loaded: me.data != null,
    showAmounts: pending?.showAmounts ?? me.data?.showAmounts ?? true,
    update,
    verified: me.data?.verified ?? false,
  }
}

const asked = createMMKV({ id: 'tailgate-privacy-asked' })

/** Whether this wallet has already been asked how public to be, on this phone. */
export function privacyAsked(wallet: string) {
  return asked.getBoolean(wallet) ?? false
}

export function markPrivacyAsked(wallet: string) {
  asked.set(wallet, true)
}
