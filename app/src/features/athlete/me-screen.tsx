import { useMutation, useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Switch, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { AthleteCardView } from '@/features/athlete/athlete-card-screen'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { Card } from '@/features/ui/components'

export function MeScreen() {
  const { athlete, token, clearSession } = useRequiredSession()
  const wallet = useMobileWallet()
  const router = useRouter()
  const me = useQuery({
    queryFn: () => apiFetch<{ showAmounts: boolean }>('/athletes/me', { token }),
    queryKey: ['me', token],
  })
  const setShowAmounts = useMutation({
    mutationFn: (showAmounts: boolean) => apiFetch('/athletes/me', { body: { showAmounts }, method: 'PATCH', token }),
    onSuccess: () => void me.refetch(),
  })
  const showAmounts = setShowAmounts.isPending ? !setShowAmounts.variables : (me.data?.showAmounts ?? true)

  return (
    <AthleteCardView
      header={
        <View className="gap-4">
          <Card className="flex-row items-center gap-3">
            <View className="flex-1">
              <Text className="font-semibold text-white">Show dollar amounts to my crews</Text>
              <Text className="text-xs text-neutral-500">Off: crewmates see what you traded and your % only.</Text>
            </View>
            <Switch
              onValueChange={(v) => setShowAmounts.mutate(v)}
              thumbColor="#fff"
              trackColor={{ false: BRAND.border, true: BRAND.accent }}
              value={showAmounts}
            />
          </Card>
          <View className="flex-row gap-2">
            <Button className="flex-1" onPress={() => router.navigate('/settings')} size="sm" variant="secondary">
              <Button.Label>Network settings</Button.Label>
            </Button>
            <Button
              className="flex-1"
              onPress={async () => {
                await wallet.disconnect().catch(() => undefined)
                clearSession()
              }}
              size="sm"
              variant="ghost"
            >
              <Button.Label>Sign out</Button.Label>
            </Button>
          </View>
        </View>
      }
      wallet={athlete.wallet}
    />
  )
}
