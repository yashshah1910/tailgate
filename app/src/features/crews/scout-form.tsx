import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useActiveCrew, useCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card } from '@/features/ui/components'
import { formatError } from '@/features/wallet/util/format-error'

interface ScoutIdea {
  wallet: string
  label: string
  reason: string
}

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
  // Wallets worth a look, so the form never starts cold: today's big buyers in trending pools.
  const ideas = useQuery({
    queryFn: () => apiFetch<{ ideas: ScoutIdea[] }>('/crews/scout-ideas', { token }),
    queryKey: ['scout-ideas', token],
    staleTime: 5 * 60_000,
  })
  const crew = useCrew(crewId)
  const onRoster = new Set((crew.data?.members ?? []).map((m) => m.wallet))
  const add = useMutation({
    mutationFn: (v: { target: string; label?: string }) =>
      apiFetch<{ wallet: string; name: string }>(`/crews/${crewId}/scouts`, { body: v, token }),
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
  const submit = () => add.mutate({ label: label.trim() || undefined, target: target.trim() })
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
        onSubmitEditing={() => target.trim() && submit()}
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
        loading={add.isPending && add.variables?.target === target.trim()}
        onPress={submit}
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
      {ideas.data?.ideas.filter((i) => !onRoster.has(i.wallet)).length ? (
        <View className="gap-2 pt-1">
          <Text className="text-sm font-semibold" style={{ color: BRAND.ink }}>
            Big buyers in today&apos;s trending pools
          </Text>
          {ideas.data.ideas
            .filter((i) => !onRoster.has(i.wallet))
            .map((i) => (
              <View className="flex-row items-center gap-3" key={i.wallet}>
                <View className="flex-1">
                  <Text className="text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                    {`${i.wallet.slice(0, 4)}…${i.wallet.slice(-4)}`}
                  </Text>
                  <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                    {i.reason}
                  </Text>
                </View>
                <ActionButton
                  accessibilityLabel={`Scout ${i.label}`}
                  label="Scout"
                  loading={add.isPending && add.variables?.target === i.wallet}
                  onPress={() => add.mutate({ label: i.label, target: i.wallet })}
                  size="sm"
                  variant="secondary"
                />
              </View>
            ))}
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            From CoinGecko&apos;s pool trades. Bots and quick flippers are left out.
          </Text>
        </View>
      ) : null}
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
