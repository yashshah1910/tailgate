import { useMutation } from '@tanstack/react-query'
import { Share, Text, View } from 'react-native'

import { API_URL, apiFetch } from '@/features/api/api-client'
import { inviteLink } from '@/features/crews/invite-link'
import { type Brag, bragMessage } from '@/features/league/brag'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton } from '@/features/ui/components'
import { formatError } from '@/features/wallet/util/format-error'

/**
 * "Share my week": your standing goes out as a link to the crew's invite page, which shows it
 * (percentages only) and lets whoever taps it join. The brag is the invite.
 */
export function ShareWeekButton({ crewId, crewName }: { crewId: string; crewName: string }) {
  const { token } = useRequiredSession()
  const share = useMutation({
    mutationFn: async () => {
      const b = await apiFetch<Brag>(`/crews/${crewId}/brag`, { method: 'POST', token })
      const base = inviteLink(b.inviteCode, API_URL)
      const link = base.startsWith('https://') ? `${base}?s=${b.id}` : base
      await Share.share({ message: bragMessage(b, crewName, link) })
    },
  })
  return (
    <View className="gap-2 px-4">
      <ActionButton
        icon="share-social-outline"
        label="Share my week"
        loading={share.isPending}
        onPress={() => share.mutate()}
      />
      {share.error ? (
        <Text className="text-sm" style={{ color: BRAND.down }}>
          {formatError(share.error)}
        </Text>
      ) : (
        <Text className="text-center text-xs" style={{ color: BRAND.graphite }}>
          Sends your return and place, never your dollars, with an invite to this crew.
        </Text>
      )}
    </View>
  )
}
