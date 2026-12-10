import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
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
  const join = useMutation({
    mutationFn: () => apiFetch<{ id: string }>('/crews/join', { body: { code: code.trim() }, token }),
    onSuccess: (c) => {
      setCode('')
      void onJoined(c.id)
    },
  })

  if (crews.isLoading) return <Loading />
  if (crews.error) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />
  const list = crews.data ?? []

  return (
    <ScrollView contentContainerClassName="gap-4 px-4 pb-10" keyboardShouldPersistTaps="handled">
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
        <TextInput
          autoCapitalize="characters"
          autoCorrect={false}
          className="rounded-xl py-3"
          maxLength={6}
          onChangeText={(v) => setCode(v.replace(/[^a-z0-9]/gi, '').toUpperCase())}
          onSubmitEditing={() => code.length === 6 && join.mutate()}
          placeholder="ABC123"
          placeholderTextColor="#3A4566"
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
        <ActionButton
          disabled={code.length < 6}
          label="Join crew"
          loading={join.isPending}
          onPress={() => join.mutate()}
          variant={code.length < 6 ? 'secondary' : 'primary'}
        />
        {join.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(join.error)}
          </Text>
        ) : null}
      </Card>
    </ScrollView>
  )
}
