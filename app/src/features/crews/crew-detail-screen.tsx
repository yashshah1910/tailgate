import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Stack, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Pressable, ScrollView, Share, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { AthleteName, Card, ErrorState, Loading } from '@/features/ui/components'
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

  return (
    <>
      <Stack.Screen options={{ title: c.name }} />
      <ScrollView contentContainerClassName="gap-4 px-4 pb-8">
        {c.inviteCode ? (
          <Card className="items-center gap-3">
            <Text className="text-sm text-neutral-400">Invite code</Text>
            <Text className="text-4xl font-black tracking-[8px]" style={{ color: BRAND.accent }}>
              {c.inviteCode}
            </Text>
            <Button
              onPress={() =>
                void Share.share({
                  message: `Join my crew "${c.name}" on Tailgate. Our real trades, straight from the chain. Invite code: ${c.inviteCode}`,
                })
              }
              size="sm"
              variant="secondary"
            >
              <Button.Label>Share invite</Button.Label>
            </Button>
          </Card>
        ) : null}
        {c.isDemo ? (
          <Text className="text-sm text-neutral-400">
            A read-only crew of public Solana wallets so you can see Tailgate working before your friends join. Their
            trades are real and live.
          </Text>
        ) : null}

        <Text className="pt-2 text-base font-bold text-white">Athletes</Text>
        {c.members.map((m) => (
          <Pressable
            key={m.wallet}
            onPress={() => router.push({ params: { wallet: m.wallet }, pathname: '/me/athlete/[wallet]' })}
          >
            <Card className="flex-row items-center justify-between">
              <View className="gap-1">
                <AthleteName
                  name={m.wallet === athlete.wallet ? 'You' : m.name}
                  verified={m.verified}
                  wallet={m.wallet}
                />
                <Text className="text-xs text-neutral-500">
                  {shortAddress(m.wallet)}
                  {m.verified ? ' · Seeker verified' : m.isDemoWallet ? ' · demo wallet' : ' · guest'}
                </Text>
              </View>
            </Card>
          </Pressable>
        ))}

        {!c.isDemo ? (
          <Button isDisabled={leave.isPending} onPress={() => leave.mutate()} variant="ghost">
            <Button.Label>Leave crew</Button.Label>
          </Button>
        ) : null}
      </ScrollView>
    </>
  )
}
