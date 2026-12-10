import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Stack, useRouter } from 'expo-router'
import { inviteLink } from '@/features/crews/pending-invite'
import { Pressable, Share, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'

import { API_URL, apiFetch } from '@/features/api/api-client'
import { ScoutForm } from '@/features/crews/scout-form'
import { useCrew } from '@/features/crews/use-crews'
import { useCrewLeague } from '@/features/league/use-crew-league'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { confirmAction } from '@/features/ui/confirm-sheet'
import { JerseyProvider } from '@/features/ui/jerseys'
import {
  ActionButton,
  AthleteAvatar,
  Card,
  CrewCrest,
  DataByCoinGecko,
  Display,
  ErrorState,
  Loading,
  Move,
  SectionTitle,
} from '@/features/ui/components'
import { ordinal, rosterCount, shortAddress, spokenPct } from '@/features/ui/format'
import { formatError } from '@/features/wallet/util/format-error'

export function CrewDetailScreen({ id, scouting = false }: { id: string; scouting?: boolean }) {
  const { token, athlete } = useRequiredSession()
  const router = useRouter()
  const queryClient = useQueryClient()
  const crew = useCrew(id)
  // Each jersey shows where its athlete stands this week, from the same table as the League tab.
  const week = useCrewLeague(id)
  const standing = new Map((week.data?.rows ?? []).map((r) => [r.athlete.wallet, r]))
  const leave = useMutation({
    mutationFn: () => apiFetch(`/crews/${id}/leave`, { method: 'POST', token }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['crews'] })
      router.back()
    },
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['crew', id] })
  const rotate = useMutation({
    mutationFn: () => apiFetch<{ inviteCode: string }>(`/crews/${id}/code`, { method: 'POST', token }),
    onSuccess: refresh,
  })
  const dropScout = useMutation({
    mutationFn: (wallet: string) => apiFetch(`/crews/${id}/scouts/${wallet}`, { method: 'DELETE', token }),
    onSuccess: async () => {
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['crew-league', id] })
      await queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })
  const remove = useMutation({
    mutationFn: (wallet: string) =>
      apiFetch<{ inviteCode: string }>(`/crews/${id}/members/${wallet}`, { method: 'DELETE', token }),
    onSuccess: async () => {
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['crews'] })
    },
  })

  if (crew.isLoading) return <Loading />
  if (crew.error || !crew.data) return <ErrorState error={crew.error} onRetry={() => crew.refetch()} />
  const c = crew.data
  const crewmates = c.members.filter((m) => !m.isScout).length
  const scouts = c.members.filter((m) => m.isScout).length
  const confirmLeave = () =>
    confirmAction({
      // The last one out closes the crew: its scouts go and its invite code stops working.
      body:
        crewmates > 1
          ? c.isCreator
            ? "Running the crew passes to whoever's been in it longest. You can rejoin later with the invite code."
            : 'You can rejoin later with the invite code.'
          : scouts
            ? `You're the last one here, so the crew closes: its ${scouts === 1 ? 'scout is' : `${scouts} scouts are`} dropped and the invite code stops working.`
            : "You're the last one here, so the crew closes and the invite code stops working.",
      cancel: 'Stay',
      confirm: 'Leave crew',
      danger: true,
      onConfirm: () => leave.mutate(),
      title: `Leave ${c.name}?`,
    })
  const confirmRotate = () =>
    confirmAction({
      body: 'The current code and any links you shared stop working.',
      cancel: 'Keep it',
      confirm: 'Make a new code',
      onConfirm: () => rotate.mutate(),
      title: 'Make a new invite code?',
    })
  const confirmRemove = (wallet: string, name: string) =>
    confirmAction({
      body: "They leave the crew, and the invite code changes so they can't rejoin with it.",
      confirm: `Remove ${name}`,
      danger: true,
      onConfirm: () => remove.mutate(wallet),
      title: `Remove ${name}?`,
    })

  const confirmDropScout = (wallet: string, name: string) =>
    confirmAction({
      body: 'Their trades leave this crew’s feed and table. You can scout them again any time.',
      cancel: 'Keep scouting',
      confirm: `Stop scouting ${name}`,
      onConfirm: () => dropScout.mutate(wallet),
      title: `Stop scouting ${name}?`,
    })
  // Hold a jersey to act on it: drop a scout you added (or any, as starter), or remove a member.
  const holdAction = (m: { wallet: string; isScout?: boolean; scoutedByYou?: boolean }, name: string) => {
    if (m.isScout) return m.scoutedByYou || c.isCreator ? () => confirmDropScout(m.wallet, name) : undefined
    return c.isCreator && m.wallet !== athlete.wallet ? () => confirmRemove(m.wallet, name) : undefined
  }

  // A crew of one is a scouting list first: the form leads until someone else is on the roster.
  const scoutFirst = scouting || c.members.filter((m) => !m.isScout).length <= 1
  const scoutSection = (
    <>
      <SectionTitle>Scout a trader</SectionTitle>
      <ScoutForm autoFocus={scouting} crewId={c.id} />
      {dropScout.error ? (
        <Text className="text-sm" style={{ color: BRAND.down }}>
          {formatError(dropScout.error)}
        </Text>
      ) : null}
    </>
  )

  return (
    // This crew's own kits, even when it isn't the one on Feed and League.
    <JerseyProvider wallets={c.members.map((m) => m.wallet)}>
      <Stack.Screen options={{ title: '' }} />
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={{ gap: 16, paddingBottom: 40, paddingHorizontal: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center gap-4">
          <CrewCrest demo={c.isDemo} id={c.id} name={c.name} size={64} />
          <View className="flex-1 gap-1">
            <Display numberOfLines={2} size={34}>
              {c.name}
            </Display>
            <Text className="text-sm" style={{ color: BRAND.graphite }}>
              {rosterCount(c.members.filter((m) => !m.isScout).length, c.members.filter((m) => m.isScout).length)}
            </Text>
          </View>
        </View>

        {c.isDemo ? (
          <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            A read-only crew of public Solana wallets, so you can see Tailgate working before your friends join. Their
            trades are real and live.
          </Text>
        ) : null}

        {!c.isDemo && scoutFirst ? scoutSection : null}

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
            {c.isCreator ? (
              <ActionButton
                label="Make a new code"
                loading={rotate.isPending}
                onPress={confirmRotate}
                size="sm"
                variant="ghost"
              />
            ) : null}
            {rotate.error || remove.error ? (
              <Text className="text-center text-sm" style={{ color: BRAND.down }}>
                {formatError(rotate.error ?? remove.error)}
              </Text>
            ) : null}
          </Card>
        ) : null}

        <SectionTitle>Roster</SectionTitle>
        {/* The locker room: everyone's jersey on the wall. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {/* In table order: ranked athletes by place, then everyone not ranked yet. */}
          {[...c.members]
            .sort((a, b) => (standing.get(a.wallet)?.rank ?? Infinity) - (standing.get(b.wallet)?.rank ?? Infinity))
            .map((m) => {
              const you = m.wallet === athlete.wallet
              const name = you ? 'You' : (m.name ?? shortAddress(m.wallet))
              const status = m.verified
                ? 'Seeker verified'
                : m.isScout
                  ? 'scout'
                  : m.isDemoWallet
                    ? 'demo wallet'
                    : 'guest'
              const onHold = holdAction(m, name)
              const row = standing.get(m.wallet)
              const place = row?.ranked && row.rank ? `${ordinal(row.rank)} this week` : null
              return (
                <Pressable
                  accessibilityActions={
                    onHold ? [{ label: m.isScout ? 'Stop scouting' : 'Remove from crew', name: 'remove' }] : undefined
                  }
                  accessibilityLabel={`${name}, ${status}${place ? `, ${place}, ${spokenPct(row!.roiPct)}` : ''}`}
                  accessibilityRole="button"
                  onAccessibilityAction={(e) => e.nativeEvent.actionName === 'remove' && onHold?.()}
                  key={m.wallet}
                  onLongPress={onHold}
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
                  {place ? (
                    <>
                      <Move size={22} value={row!.roiPct} />
                      <Text className="text-center text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                        {place}
                      </Text>
                    </>
                  ) : (
                    <Text className="text-center text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                      {row ? 'not ranked yet' : status}
                    </Text>
                  )}
                </Pressable>
              )
            })}
        </View>

        {c.isCreator && c.members.length > 1 ? (
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            You started this crew: hold someone&apos;s jersey to remove them, or a scout&apos;s to stop scouting.
          </Text>
        ) : null}

        {!c.isDemo && !scoutFirst ? scoutSection : null}

        {!c.isDemo ? (
          <ActionButton danger label="Leave crew" loading={leave.isPending} onPress={confirmLeave} variant="ghost" />
        ) : null}
        {/* The week's returns on the jerseys are priced by CoinGecko. */}
        {week.data ? <DataByCoinGecko /> : null}
      </KeyboardAwareScrollView>
    </JerseyProvider>
  )
}
