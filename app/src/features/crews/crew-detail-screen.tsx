import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Stack, useRouter } from 'expo-router'
import { inviteLink } from '@/features/crews/pending-invite'
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native'

import { API_URL, apiFetch } from '@/features/api/api-client'
import { useCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
  ActionButton,
  AthleteAvatar,
  Card,
  CrewCrest,
  Display,
  ErrorState,
  Loading,
  SectionTitle,
} from '@/features/ui/components'
import { shortAddress } from '@/features/ui/format'

export function CrewDetailScreen({ id }: { id: string }) {
  const { token, athlete } = useRequiredSession()
  const router = useRouter()
  const queryClient = useQueryClient()
  const crew = useCrew(id)
  const leave = useMutation({
    mutationFn: () => apiFetch(`/crews/${id}/leave`, { method: 'POST', token }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['crews'] })
      router.back()
    },
  })

  if (crew.isLoading) return <Loading />
  if (crew.error || !crew.data) return <ErrorState error={crew.error} onRetry={() => crew.refetch()} />
  const c = crew.data
  const confirmLeave = () =>
    Alert.alert(`Leave ${c.name}?`, 'You can rejoin later with the invite code.', [
      { style: 'cancel', text: 'Stay' },
      { onPress: () => leave.mutate(), style: 'destructive', text: 'Leave crew' },
    ])

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerClassName="gap-4 px-4 pb-10">
        <View className="flex-row items-center gap-4">
          <CrewCrest demo={c.isDemo} id={c.id} name={c.name} size={64} />
          <View className="flex-1 gap-1">
            <Display numberOfLines={2} size={34}>
              {c.name}
            </Display>
            <Text className="text-sm" style={{ color: BRAND.graphite }}>
              {`${c.members.length} ${c.members.length === 1 ? 'athlete' : 'athletes'}`}
            </Text>
          </View>
        </View>

        {c.isDemo ? (
          <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            A read-only crew of public Solana wallets, so you can see Tailgate working before your friends join. Their
            trades are real and live.
          </Text>
        ) : null}

        {c.inviteCode ? (
          <Card className="items-center gap-3">
            <Text className="text-sm" style={{ color: BRAND.graphite }}>
              Invite code
            </Text>
            <Display color={BRAND.accent} selectable size={52} style={{ letterSpacing: 10 }} weight="black">
              {c.inviteCode}
            </Display>
            <ActionButton
              icon="share-outline"
              label="Share invite"
              onPress={() => {
                const code = c.inviteCode ?? ''
                void Share.share({
                  message: `Join my crew "${c.name}" on Tailgate: our real trades, straight from the chain.\n\nOpen ${inviteLink(code, API_URL)} or enter code ${code} in Crews.`,
                })
              }}
              size="sm"
            />
          </Card>
        ) : null}

        <SectionTitle>Roster</SectionTitle>
        {/* The locker room: everyone's jersey on the wall. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {c.members.map((m) => {
            const you = m.wallet === athlete.wallet
            const name = you ? 'You' : (m.name ?? shortAddress(m.wallet))
            const status = m.verified ? 'Seeker verified' : m.isDemoWallet ? 'demo wallet' : 'guest'
            return (
              <Pressable
                accessibilityLabel={`${name}, ${status}`}
                accessibilityRole="button"
                key={m.wallet}
                onPress={() => router.push({ params: { wallet: m.wallet }, pathname: '/crews/athlete/[wallet]' })}
                style={({ pressed }) => ({
                  alignItems: 'center',
                  backgroundColor: BRAND.stock,
                  borderRadius: 14,
                  gap: 6,
                  opacity: pressed ? 0.7 : 1,
                  paddingHorizontal: 6,
                  paddingVertical: 14,
                  width: '31.5%',
                })}
              >
                <AthleteAvatar name={m.name} size={64} verified={m.verified} wallet={m.wallet} />
                <Text className="text-center text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                  {name}
                </Text>
                <Text className="text-center text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                  {status}
                </Text>
              </Pressable>
            )
          })}
        </View>

        {!c.isDemo ? (
          <ActionButton danger label="Leave crew" loading={leave.isPending} onPress={confirmLeave} variant="ghost" />
        ) : null}
      </ScrollView>
    </>
  )
}
