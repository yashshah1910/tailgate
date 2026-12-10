import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, Switch, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { AthleteCardView } from '@/features/athlete/athlete-card-screen'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { SectionTitle } from '@/features/ui/components'

export function MeScreen() {
  const { athlete, token, clearSession } = useRequiredSession()
  const queryClient = useQueryClient()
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
  const showAmounts = setShowAmounts.isPending ? !!setShowAmounts.variables : (me.data?.showAmounts ?? true)

  return (
    <AthleteCardView
      footer={
        <View className="gap-3 pt-2">
          <SectionTitle>Settings</SectionTitle>
          <View
            className="rounded-2xl"
            style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
          >
            <SettingRow
              first
              icon="cash-outline"
              right={
                <Switch
                  accessibilityLabel="Show dollar amounts to my crews"
                  onValueChange={(v) => setShowAmounts.mutate(v)}
                  thumbColor={BRAND.chalk}
                  trackColor={{ false: BRAND.border, true: BRAND.accent }}
                  value={showAmounts}
                />
              }
              subtitle={
                showAmounts ? 'Crewmates see your amounts and %.' : 'Crewmates see what you traded and your % only.'
              }
              title="Show dollar amounts to my crews"
            />
            <SettingRow
              icon="globe-outline"
              onPress={() => router.push('/me/network')}
              right={<Ionicons color={BRAND.muted} name="chevron-forward" size={18} />}
              subtitle="Solana cluster and RPC"
              title="Network"
            />
            <SettingRow
              danger
              icon="log-out-outline"
              onPress={async () => {
                // Revoke the token on the server too; never let a slow network block signing out.
                await Promise.race([
                  apiFetch('/auth/logout', { method: 'POST', token }).catch(() => undefined),
                  new Promise((resolve) => setTimeout(resolve, 3000)),
                ])
                await wallet.disconnect().catch(() => undefined)
                queryClient.clear()
                clearSession()
              }}
              title="Sign out"
            />
          </View>
          <Text className="py-2 text-center text-xs" style={{ color: BRAND.muted }}>
            {`Tailgate ${Constants.expoConfig?.version ?? ''}`.trim()}
          </Text>
        </View>
      }
      wallet={athlete.wallet}
    />
  )
}

function SettingRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  first,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  subtitle?: string
  right?: ReactNode
  onPress?: () => void
  first?: boolean
  danger?: boolean
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      className="flex-row items-center gap-3 px-4 py-3"
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        borderTopColor: BRAND.border,
        borderTopWidth: first ? 0 : 1,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons color={danger ? BRAND.down : BRAND.muted} name={icon} size={20} />
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold" style={{ color: danger ? BRAND.down : BRAND.chalk }}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-xs" style={{ color: BRAND.muted }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  )
}
