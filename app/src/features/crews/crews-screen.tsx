import Ionicons from '@/features/ui/ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'

import { ApiError, apiFetch } from '@/features/api/api-client'
import { parseInviteCode, takePendingInvite } from '@/features/crews/pending-invite'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND, FONT } from '@/features/ui/brand'
import { ActionButton, Card, CrewCrest, ErrorState, Loading, SectionTitle } from '@/features/ui/components'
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
        <View
          className="rounded-2xl"
          style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
        >
          {list.map((c, i) => (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center gap-3 px-4 py-3"
              key={c.id}
              onPress={() => router.push({ params: { id: c.id }, pathname: '/crews/[id]' })}
              style={{ borderTopColor: BRAND.border, borderTopWidth: i === 0 ? 0 : 1 }}
            >
              <CrewCrest demo={c.isDemo} id={c.id} name={c.name} />
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-semibold" numberOfLines={1} style={{ color: BRAND.chalk }}>
                  {c.name}
                </Text>
                <Text className="text-xs" style={{ color: BRAND.muted }}>
                  {`${c.members} ${c.members === 1 ? 'athlete' : 'athletes'}${c.isDemo ? ', public demo wallets' : ''}`}
                </Text>
              </View>
              <Ionicons color={BRAND.muted} name="chevron-forward" size={18} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <SectionTitle>Start a crew</SectionTitle>
      <Card className="gap-3">
        <Text className="text-sm leading-5" style={{ color: BRAND.muted }}>
          Name it, then share the invite code. Everyone who joins sees each other&apos;s trades and competes in a weekly
          table.
        </Text>
        <TextInput
          className="rounded-xl px-4 py-3 text-base"
          maxLength={32}
          onChangeText={setName}
          onSubmitEditing={() => name.trim() && create.mutate()}
          placeholder="Crew name, e.g. Sunday Degens"
          placeholderTextColor={BRAND.muted}
          returnKeyType="done"
          style={{ backgroundColor: BRAND.night, borderColor: BRAND.border, borderWidth: 1, color: BRAND.chalk }}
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
        {invited && invited === code ? (
          <View
            className="flex-row items-center gap-2 rounded-xl px-3 py-2"
            style={{ backgroundColor: BRAND.accentSoft }}
          >
            <Ionicons color={BRAND.accent} name="mail-open-outline" size={16} />
            <Text className="flex-1 text-sm" style={{ color: BRAND.chalk }}>
              You were invited to this crew. Tap Join to get in.
            </Text>
          </View>
        ) : null}
        <TextInput
          autoCapitalize="characters"
          autoCorrect={false}
          className="rounded-xl py-3"
          maxLength={6}
          onChangeText={(v) => setCode(v.replace(/[^a-z0-9]/gi, '').toUpperCase())}
          onSubmitEditing={() => code.length === 6 && join.mutate()}
          placeholder="ABC123"
          placeholderTextColor="#6B7694"
          returnKeyType="go"
          style={{
            backgroundColor: BRAND.night,
            borderColor: code.length === 6 ? BRAND.accent : BRAND.border,
            borderWidth: 1,
            color: BRAND.accent,
            fontFamily: FONT.display,
            fontSize: 34,
            letterSpacing: 10,
            textAlign: 'center',
          }}
          value={code}
        />
        {code.length === 6 && preview.data ? (
          <View className="flex-row items-center gap-3">
            <CrewCrest id={preview.data.id} name={preview.data.name} size={36} />
            <View className="flex-1">
              <Text className="font-semibold" numberOfLines={1} style={{ color: BRAND.chalk }}>
                {preview.data.name}
              </Text>
              <Text className="text-xs" style={{ color: BRAND.muted }}>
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
