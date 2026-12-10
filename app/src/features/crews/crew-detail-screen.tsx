import Ionicons from '@/features/ui/ionicons'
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
  AthleteName,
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
            <Text className="text-sm" style={{ color: BRAND.muted }}>
              {`${c.members.length} ${c.members.length === 1 ? 'athlete' : 'athletes'}`}
            </Text>
          </View>
        </View>

        {c.isDemo ? (
          <Text className="text-sm leading-5" style={{ color: BRAND.muted }}>
            A read-only crew of public Solana wallets, so you can see Tailgate working before your friends join. Their
            trades are real and live.
          </Text>
        ) : null}

        {c.inviteCode ? (
          <Card className="items-center gap-3">
            <Text className="text-sm" style={{ color: BRAND.muted }}>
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
        <View
          className="rounded-2xl"
          style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
        >
          {c.members.map((m, i) => {
            const you = m.wallet === athlete.wallet
            return (
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center gap-3 px-4 py-3"
                key={m.wallet}
                onPress={() => router.push({ params: { wallet: m.wallet }, pathname: '/crews/athlete/[wallet]' })}
                style={{ borderTopColor: BRAND.border, borderTopWidth: i === 0 ? 0 : 1 }}
              >
                <AthleteAvatar name={m.name} size={40} verified={m.verified} wallet={m.wallet} />
                <View className="flex-1 gap-0.5">
                  <AthleteName name={you ? 'You' : m.name} verified={false} wallet={m.wallet} />
                  <Text className="text-xs" style={{ color: BRAND.muted }}>
                    {`${shortAddress(m.wallet)}, ${m.verified ? 'Seeker verified' : m.isDemoWallet ? 'demo wallet' : 'guest'}`}
                  </Text>
                </View>
                <Ionicons color={BRAND.muted} name="chevron-forward" size={18} />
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
