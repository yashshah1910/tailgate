import Ionicons from '@/features/ui/ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import type { ReactNode } from 'react'
import { Linking, Pressable, Switch, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { AthleteCardView } from '@/features/athlete/athlete-card-screen'
import { forgetPushToken, registeredPushToken } from '@/features/push/push'
import { usePushStatus } from '@/features/push/use-push'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { SectionTitle } from '@/features/ui/components'

export function MeScreen() {
  const { athlete, token, clearSession } = useRequiredSession()
  const queryClient = useQueryClient()
  const push = usePushStatus()
  const wallet = useMobileWallet()
  const router = useRouter()
  const me = useQuery({
    queryFn: () =>
      apiFetch<{ showAmounts: boolean; inSeekerLeague: boolean; verified: boolean }>('/athletes/me', { token }),
    queryKey: ['me', token],
  })
  const update = useMutation({
    mutationFn: (patch: { showAmounts?: boolean; inSeekerLeague?: boolean }) =>
      apiFetch('/athletes/me', { body: patch, method: 'PATCH', token }),
    onSuccess: () => void me.refetch(),
  })
  // Show the switch where the user put it while the save is in flight.
  const pending = update.isPending ? update.variables : undefined
  const showAmounts = pending?.showAmounts ?? me.data?.showAmounts ?? true
  const inSeekerLeague = pending?.inSeekerLeague ?? me.data?.inSeekerLeague ?? true

  return (
    <AthleteCardView
      footer={
        <View className="gap-3 pt-2">
          <SectionTitle>Settings</SectionTitle>
          <View
            className="rounded-2xl"
            style={{ backgroundColor: BRAND.stock, borderColor: BRAND.rule, borderWidth: 1 }}
          >
            <SettingRow
              first
              icon="cash-outline"
              right={
                <Switch
                  accessibilityLabel="Show dollar amounts to my crews"
                  onValueChange={(v) => update.mutate({ showAmounts: v })}
                  thumbColor={BRAND.ink}
                  trackColor={{ false: BRAND.rule, true: BRAND.accent }}
                  value={showAmounts}
                />
              }
              subtitle={
                showAmounts
                  ? 'Crewmates see your amounts and %.'
                  : 'Tailgate shows crewmates what you traded and your % only. Your wallet itself is still public on chain.'
              }
              title="Show dollar amounts to my crews"
            />
            {me.data?.verified ? (
              <SettingRow
                icon="trophy-outline"
                right={
                  <Switch
                    accessibilityLabel="Appear in the Seeker League"
                    onValueChange={(v) => update.mutate({ inSeekerLeague: v })}
                    thumbColor={BRAND.ink}
                    trackColor={{ false: BRAND.rule, true: BRAND.accent }}
                    value={inSeekerLeague}
                  />
                }
                subtitle={
                  inSeekerLeague
                    ? 'Any Seeker owner can see your rank and % returns.'
                    : 'Only your crews see you. You still keep your Seeker badge.'
                }
                title="Appear in the Seeker League"
              />
            ) : null}
            <SettingRow
              icon="notifications-outline"
              onPress={push.data === 'denied' ? () => void Linking.openSettings() : undefined}
              right={
                push.data === 'denied' ? (
                  <Ionicons color={BRAND.graphite} name="chevron-forward" size={18} />
                ) : undefined
              }
              subtitle={
                push.data === 'on'
                  ? "On. You'll hear when a crewmate trades."
                  : push.data === 'denied'
                    ? 'Off. Tap to allow them in system settings.'
                    : push.isLoading
                      ? 'Checking…'
                      : 'Not available in this build yet.'
              }
              title="Crew trade notifications"
            />
            <SettingRow
              icon="globe-outline"
              onPress={() => router.push('/me/network')}
              right={<Ionicons color={BRAND.graphite} name="chevron-forward" size={18} />}
              subtitle="Solana cluster and RPC"
              title="Network"
            />
            <SettingRow
              danger
              icon="log-out-outline"
              onPress={async () => {
                // Revoke the token on the server too; never let a slow network block signing out.
                await Promise.race([
                  apiFetch('/auth/logout', { body: { pushToken: registeredPushToken() }, token }).catch(
                    () => undefined,
                  ),
                  new Promise((resolve) => setTimeout(resolve, 3000)),
                ])
                await wallet.disconnect().catch(() => undefined)
                forgetPushToken()
                queryClient.clear()
                clearSession()
              }}
              title="Sign out"
            />
          </View>
          <Text className="py-2 text-center text-xs" style={{ color: BRAND.graphite }}>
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
        borderTopColor: BRAND.rule,
        borderTopWidth: first ? 0 : 1,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons color={danger ? BRAND.down : BRAND.graphite} name={icon} size={20} />
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold" style={{ color: danger ? BRAND.down : BRAND.ink }}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  )
}
