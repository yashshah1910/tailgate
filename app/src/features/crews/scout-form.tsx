import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card } from '@/features/ui/components'
import { formatError } from '@/features/wallet/util/format-error'

/**
 * Scout a trader: any public Solana wallet, or a .skr name, joins this crew's feed and table with no
 * invite. This is what makes a crew of one worth opening: follow the wallets you rate, see every
 * swap with CoinGecko's price on it, and tail the ones you like.
 */
export function ScoutForm({ crewId, autoFocus = false }: { crewId: string; autoFocus?: boolean }) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const [target, setTarget] = useState('')
  const [label, setLabel] = useState('')
  const add = useMutation({
    mutationFn: () =>
      apiFetch<{ wallet: string; name: string }>(`/crews/${crewId}/scouts`, {
        body: { label: label.trim() || undefined, target: target.trim() },
        token,
      }),
    onSuccess: async () => {
      setTarget('')
      setLabel('')
      await Promise.all(
        [['crew', crewId], ['crew-league', crewId], ['feed'], ['crews']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      )
    },
  })
  const input = {
    backgroundColor: BRAND.ground,
    borderColor: BRAND.rule,
    borderRadius: 12,
    borderWidth: 1,
    color: BRAND.ink,
    paddingHorizontal: 16,
    paddingVertical: 12,
  } as const

  return (
    <Card className="gap-3">
      <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
        Follow any Solana wallet or .skr name you rate. Their swaps land in this crew&apos;s feed and weekly table,
        priced by CoinGecko, and you can tail them like a crewmate&apos;s.
      </Text>
      <TextInput
        accessibilityLabel="Wallet address or .skr name"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        onChangeText={setTarget}
        placeholder="Wallet address or name.skr"
        placeholderTextColor={BRAND.graphite}
        returnKeyType="next"
        style={input}
        value={target}
      />
      <TextInput
        accessibilityLabel="Nickname, optional"
        maxLength={24}
        onChangeText={setLabel}
        onSubmitEditing={() => target.trim() && add.mutate()}
        placeholder="Nickname (optional), e.g. Whale Watch"
        placeholderTextColor={BRAND.graphite}
        returnKeyType="done"
        style={input}
        value={label}
      />
      <ActionButton
        disabled={!target.trim()}
        icon="eye-outline"
        label="Scout this wallet"
        loading={add.isPending}
        onPress={() => add.mutate()}
      />
      <View accessibilityLiveRegion="polite">
        {add.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(add.error)}
          </Text>
        ) : add.data ? (
          <Text className="text-sm" style={{ color: BRAND.up }}>
            {`Scouting ${add.data.name}. Their recent trades show in the feed in a minute.`}
          </Text>
        ) : null}
      </View>
    </Card>
  )
}

/**
 * One tap to follow a Seeker League athlete: into the crew you're looking at if it's a real one,
 * else your first real crew, else a new "My scouts" crew of one.
 */
export function ScoutButton({ wallet, name }: { wallet: string; name: string }) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const { active, crews, setActive } = useActiveCrew()
  const scout = useMutation({
    mutationFn: async () => {
      const real = active && !active.isDemo ? active : (crews.data ?? []).find((c) => !c.isDemo && c.joined)
      const crew =
        real ?? (await apiFetch<{ id: string; name: string }>('/crews', { body: { name: 'My scouts' }, token }))
      await apiFetch(`/crews/${crew.id}/scouts`, { body: { target: wallet }, token })
      return crew
    },
    onSuccess: async (crew) => {
      setActive(crew.id)
      await Promise.all(
        [['crews'], ['crew', crew.id], ['crew-league', crew.id], ['feed']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      )
    },
  })
  if (scout.data)
    return (
      <Text accessibilityLiveRegion="polite" className="text-sm" style={{ color: BRAND.up }}>
        {`Scouting ${name} in ${scout.data.name}. Their swaps land in your feed, in percentages.`}
      </Text>
    )
  return (
    <View className="gap-2">
      <ActionButton
        icon="eye-outline"
        label={`Scout ${name}`}
        loading={scout.isPending}
        onPress={() => scout.mutate()}
      />
      {scout.error ? (
        <Text className="text-sm" style={{ color: BRAND.down }}>
          {formatError(scout.error)}
        </Text>
      ) : null}
    </View>
  )
}
