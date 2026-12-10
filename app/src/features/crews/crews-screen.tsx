import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { Card, ErrorState, Loading } from '@/features/ui/components'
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
    mutationFn: () => apiFetch<{ id: string }>('/crews', { body: { name }, token }),
    onSuccess: (c) => {
      setName('')
      void onJoined(c.id)
    },
  })
  const join = useMutation({
    mutationFn: () => apiFetch<{ id: string }>('/crews/join', { body: { code }, token }),
    onSuccess: (c) => {
      setCode('')
      void onJoined(c.id)
    },
  })

  if (crews.isLoading) return <Loading />
  if (crews.error) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />

  return (
    <ScrollView contentContainerClassName="gap-4 px-4 pb-8" keyboardShouldPersistTaps="handled">
      {(crews.data ?? []).map((c) => (
        <Pressable key={c.id} onPress={() => router.push({ params: { id: c.id }, pathname: '/crews/[id]' })}>
          <Card className="flex-row items-center gap-3">
            <View
              className="h-11 w-11 items-center justify-center rounded-2xl"
              style={{ backgroundColor: BRAND.accentSoft }}
            >
              <Ionicons color={BRAND.accent} name={c.isDemo ? 'eye-outline' : 'people'} size={20} />
            </View>
            <View className="flex-1">
              <Text className="text-base font-bold text-white">{c.name}</Text>
              <Text className="text-xs text-neutral-400">
                {c.members} {c.members === 1 ? 'athlete' : 'athletes'}
                {c.isDemo ? ' · public demo wallets' : ''}
              </Text>
            </View>
            <Ionicons color={BRAND.muted} name="chevron-forward" size={18} />
          </Card>
        </Pressable>
      ))}

      <Card className="gap-3">
        <Text className="text-base font-bold text-white">Start a crew</Text>
        <Field onChangeText={setName} placeholder="Crew name, e.g. Sunday Degens" value={name} />
        <Button isDisabled={!name.trim() || create.isPending} onPress={() => create.mutate()}>
          <Button.Label>Create crew</Button.Label>
        </Button>
        {create.error ? <Text className="text-sm text-red-400">{formatError(create.error)}</Text> : null}
      </Card>

      <Card className="gap-3">
        <Text className="text-base font-bold text-white">Join with an invite code</Text>
        <Field
          autoCapitalize="characters"
          maxLength={6}
          onChangeText={setCode}
          placeholder="6-letter code"
          value={code}
        />
        <Button isDisabled={code.trim().length < 6 || join.isPending} onPress={() => join.mutate()} variant="secondary">
          <Button.Label>Join crew</Button.Label>
        </Button>
        {join.error ? <Text className="text-sm text-red-400">{formatError(join.error)}</Text> : null}
      </Card>
    </ScrollView>
  )
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      placeholderTextColor={BRAND.muted}
      {...props}
      className="rounded-2xl px-4 py-3 text-base text-white"
      style={{ backgroundColor: '#000', borderColor: BRAND.border, borderWidth: 1 }}
    />
  )
}
