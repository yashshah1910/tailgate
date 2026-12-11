import Ionicons from '@/features/ui/ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import type { ReactNode } from 'react'
import { Linking, Pressable, Switch, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { usePrivacy } from '@/features/athlete/use-privacy'
import { AthleteCardView } from '@/features/athlete/athlete-card-screen'
import { forgetPushToken, registeredPushToken } from '@/features/push/push'
import { askForExitAlerts, EXIT_WATCH_MINUTES, lastExitCheck } from '@/features/push/exit-watch'
import { useExitAlertStatus, usePushStatus } from '@/features/push/use-push'
import { useRequiredSession } from '@/features/session/session-provider'
import { TailReport } from '@/features/tail/tail-report'
import { BRAND } from '@/features/ui/brand'
import { DataByCoinGecko, SectionTitle } from '@/features/ui/components'
import { timeAgo } from '@/features/ui/format'

export function MeScreen() {
  const { athlete, token, clearSession } = useRequiredSession()
  const queryClient = useQueryClient()
  const push = usePushStatus()
  const local = useExitAlertStatus()
  const checkedAt = lastExitCheck()
  const wallet = useMobileWallet()
  const router = useRouter()
  const privacy = usePrivacy()
  const { showAmounts, inSeekerLeague, update } = privacy

  return (
    <AthleteCardView
      lead={
        <View className="gap-3">
          <TailReport />
          {/* The scoreboard is priced by CoinGecko: say so where it's read. */}
          <DataByCoinGecko />
        </View>
      }
      footer={
        <View className="gap-3 pt-2">
          <SectionTitle>Settings</SectionTitle>
          <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, overflow: 'hidden' }}>
            <SettingRow
              first
              icon="cash-outline"
              right={
                <Switch
                  accessibilityLabel="Show dollar amounts to my crews"
                  onValueChange={(v) => update.mutate({ showAmounts: v })}
                  thumbColor={BRAND.stock}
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
            {privacy.verified ? (
              <SettingRow
                icon="trophy-outline"
                right={
                  <Switch
                    accessibilityLabel="Appear in the Seeker League"
                    onValueChange={(v) => update.mutate({ inSeekerLeague: v })}
                    thumbColor={BRAND.stock}
                    trackColor={{ false: BRAND.rule, true: BRAND.accent }}
                    value={inSeekerLeague}
                  />
                }
                subtitle={
                  inSeekerLeague
                    ? 'Any Seeker owner can see your rank and % returns, and crews can follow your trades in %. Turn off to stop both.'
                    : 'Only your crews see you. You still keep your Seeker badge.'
                }
                title="Appear in the Seeker League"
              />
            ) : null}
            {push.data === 'on' || push.data === 'denied' ? (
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
                    ? "On. You'll hear when a crewmate trades, and when a trader you tailed sells."
                    : 'Off. Tap to allow them in system settings.'
                }
                title="Trade and exit alerts"
              />
            ) : (
              // No push server on this build: the phone checks for exits itself.
              <SettingRow
                icon="notifications-outline"
                onPress={
                  local.data === 'on' || !local.data
                    ? undefined
                    : local.data === 'denied'
                      ? () => void Linking.openSettings()
                      : async () => {
                          await askForExitAlerts()
                          await queryClient.invalidateQueries({ queryKey: ['exit-alerts'] })
                        }
                }
                right={
                  local.data === 'ask' || local.data === 'denied' ? (
                    <Ionicons color={BRAND.graphite} name="chevron-forward" size={18} />
                  ) : undefined
                }
                subtitle={
                  local.data === 'on'
                    ? `On. About every ${EXIT_WATCH_MINUTES} minutes this phone checks whether a trader you tailed, or practised copying, has sold.${checkedAt ? ` Last checked ${timeAgo(checkedAt)}.` : ''}`
                    : local.data === 'denied'
                      ? 'Off. Tap to allow notifications in system settings.'
                      : local.data === 'ask'
                        ? `Tap to hear when a trader you tailed sells. This phone checks about every ${EXIT_WATCH_MINUTES} minutes.`
                        : 'Checking…'
                }
                title="Exit alerts"
              />
            )}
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
