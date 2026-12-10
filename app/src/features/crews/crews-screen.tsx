import Ionicons from '@/features/ui/ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'

import { ApiError, apiFetch } from '@/features/api/api-client'
import { parseInviteCode, takePendingInvite } from '@/features/crews/pending-invite'
import { SCOUTS_CREW } from '@/features/crews/scout-form'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND, FONT } from '@/features/ui/brand'
import { ActionButton, Card, CrewCrest, Display, ErrorState, Loading, SectionTitle } from '@/features/ui/components'
import { rosterCount } from '@/features/ui/format'
import { formatError } from '@/features/wallet/util/format-error'

export function CrewsScreen() {
  const { token } = useRequiredSession()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { crews, setActive } = useActiveCrew()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const params = useLocalSearchParams<{ code?: string }>()
  // The code an invite link brought; the note shows only while that code is still in the field.
  const [invited, setInvited] = useState<string | null>(null)

  // An invite link (now, or saved from before sign-in) fills in the code; joining stays one tap.
  useFocusEffect(
    useCallback(() => {
      const fromLink = parseInviteCode(params.code ? `?code=${params.code}` : null) ?? takePendingInvite()
      if (fromLink) {
        setCode(fromLink)
        setInvited(fromLink)
      }
    }, [params.code]),
  )

  const onJoined = async (id: string) => {
    await queryClient.invalidateQueries({ queryKey: ['crews'] })
    setActive(id)
    router.push({ params: { id }, pathname: '/crews/[id]' })
  }
  const create = useMutation({
    mutationFn: () => apiFetch<{ id: string }>('/crews', { body: { name: name.trim() }, token }),
    onSuccess: (c) => {
      setName('')
      void onJoined(c.id)
    },
  })
  // A crew of one to scout into: the friends can come later, with its invite code.
  const startScouting = useMutation({
    // Reuses the one you already have, so the card never makes a second "My scouts".
    mutationFn: async () =>
      (crews.data ?? []).find((c) => !c.isDemo && c.joined && c.name === SCOUTS_CREW) ??
      (await apiFetch<{ id: string }>('/crews', { body: { name: SCOUTS_CREW }, token })),
    onSuccess: async (c) => {
      await queryClient.invalidateQueries({ queryKey: ['crews'] })
      setActive(c.id)
      router.push({ params: { id: c.id, scout: '1' }, pathname: '/crews/[id]' })
    },
  })
  // Name the crew before joining, so a code typo or a stale invite shows up before the tap.
  const preview = useQuery({
    enabled: code.length === 6,
    queryFn: () =>
      apiFetch<{ id: string; name: string; members: number; joined: boolean; full: boolean }>(
        `/crews/preview?code=${code}`,
        { token },
      ),
    queryKey: ['crew-preview', code],
    retry: false,
  })
  const notFound = preview.error instanceof ApiError && preview.error.status === 404
  const join = useMutation({
    mutationFn: () => apiFetch<{ id: string }>('/crews/join', { body: { code: code.trim() }, token }),
    onSuccess: (c) => {
      setCode('')
      setInvited(null)
      void onJoined(c.id)
    },
  })

  if (crews.isLoading) return <Loading />
  if (crews.error) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />
  const list = crews.data ?? []

  return (
    <KeyboardAwareScrollView
      bottomOffset={140}
      contentContainerStyle={{ gap: 16, paddingBottom: 40, paddingHorizontal: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      {list.length ? (
        <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, overflow: 'hidden' }}>
          {list.map((c, i) => (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center gap-3 px-4 py-3"
              key={c.id}
              onPress={() => router.push({ params: { id: c.id }, pathname: '/crews/[id]' })}
              style={{ borderTopColor: BRAND.rule, borderTopWidth: i === 0 ? 0 : 1 }}
            >
              <CrewCrest demo={c.isDemo} id={c.id} name={c.name} />
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                  {c.name}
                </Text>
                <Text className="text-xs" style={{ color: BRAND.graphite }}>
                  {`${rosterCount(c.members, c.scouts)}${c.isDemo ? ', public demo wallets' : ''}`}
                </Text>
              </View>
              <Ionicons color={BRAND.graphite} name="chevron-forward" size={18} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Useful alone, before any friend joins: follow the traders you rate. */}
      {!list.some((c) => !c.isDemo) ? (
        <Card className="gap-3">
          <Display size={26} weight="black">
            Scout traders you rate
          </Display>
          <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            Follow any Solana wallet or .skr name, no invite needed. Every swap they make lands in your feed with
            CoinGecko&apos;s price on it, and you can tail it in one tap.
          </Text>
          <ActionButton
            icon="eye-outline"
            label="Start scouting"
            loading={startScouting.isPending}
            onPress={() => startScouting.mutate()}
          />
          {startScouting.error ? (
            <Text className="text-sm" style={{ color: BRAND.down }}>
              {formatError(startScouting.error)}
            </Text>
          ) : null}
        </Card>
      ) : null}

      <SectionTitle>Start a crew</SectionTitle>
      <Card className="gap-3">
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          Name it, then share the invite code. Everyone who joins sees each other&apos;s trades and competes in a weekly
          table.
        </Text>
        <TextInput
          className="rounded-xl px-4 py-3 text-base"
          maxLength={32}
          onChangeText={setName}
          onSubmitEditing={() => name.trim() && create.mutate()}
          placeholder="Crew name, e.g. Sunday Degens"
          placeholderTextColor={BRAND.graphite}
          returnKeyType="done"
          style={{ backgroundColor: BRAND.ground, borderColor: BRAND.rule, borderWidth: 1, color: BRAND.ink }}
          value={name}
        />
        <ActionButton
          disabled={!name.trim()}
          label="Create crew"
          loading={create.isPending}
          onPress={() => create.mutate()}
        />
        {create.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(create.error)}
          </Text>
        ) : null}
      </Card>

      <SectionTitle>Join with a code</SectionTitle>
      <Card className="gap-3">
        {invited && invited === code && !notFound ? (
          <View
            className="flex-row items-center gap-2 rounded-xl px-3 py-2"
            style={{ backgroundColor: BRAND.accentSoft }}
          >
            <Ionicons color={BRAND.accent} name="mail-open-outline" size={16} />
            <Text className="flex-1 text-sm" style={{ color: BRAND.ink }}>
              You were invited to this crew. Tap Join to get in.
            </Text>
          </View>
        ) : null}
        <TextInput
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          onChangeText={(v) => setCode(v.replace(/[^a-z0-9]/gi, '').toUpperCase())}
          onSubmitEditing={() => code.length === 6 && join.mutate()}
          placeholder="ABC123"
          placeholderTextColor={BRAND.boardRule}
          returnKeyType="go"
          // The code goes up on the scoreboard, lamp by lamp.
          style={{
            backgroundColor: BRAND.board,
            borderRadius: 12,
            color: BRAND.boardLamp,
            fontFamily: FONT.display,
            fontSize: 40,
            letterSpacing: 14,
            paddingVertical: 14,
            textAlign: 'center',
          }}
          value={code}
        />
        {code.length === 6 && preview.data ? (
          <View className="flex-row items-center gap-3">
            <CrewCrest id={preview.data.id} name={preview.data.name} size={36} />
            <View className="flex-1">
              <Text className="font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                {preview.data.name}
              </Text>
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                {preview.data.joined
                  ? "You're already in this crew."
                  : preview.data.full
                    ? 'This crew is full.'
                    : `${preview.data.members} ${preview.data.members === 1 ? 'athlete' : 'athletes'}`}
              </Text>
            </View>
          </View>
        ) : code.length === 6 && notFound ? (
          <Text className="text-sm" style={{ color: BRAND.warn }}>
            No crew has that code. Check it with whoever sent it.
          </Text>
        ) : null}
        {preview.data?.joined ? (
          <ActionButton label="Open crew" onPress={() => void onJoined(preview.data!.id)} />
        ) : (
          <ActionButton
            disabled={code.length < 6 || notFound || !!preview.data?.full}
            label={preview.data ? `Join ${preview.data.name}` : 'Join crew'}
            loading={join.isPending}
            onPress={() => join.mutate()}
            variant={code.length < 6 || notFound ? 'secondary' : 'primary'}
          />
        )}
        {join.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(join.error)}
          </Text>
        ) : null}
      </Card>
    </KeyboardAwareScrollView>
  )
}
