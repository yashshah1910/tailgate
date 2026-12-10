import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import Ionicons from '@/features/ui/ionicons'
import { apiFetch } from '@/features/api/api-client'
import { useActiveCrew, useCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card } from '@/features/ui/components'
import { trackRecordLine } from '@/features/ui/format'
import { formatError } from '@/features/wallet/util/format-error'

/** The crew of one that scouting starts from. */
export const SCOUTS_CREW = 'My scouts'

/** Matches the server's MAX_SCOUTS. */
const MAX_SCOUTS = 10

export interface ScoutIdea {
  wallet: string
  label: string
  reason: string
  record: {
    realizedUsd: number
    unrealizedUsd: number
    tokens: number
    wins: number | null
    closed: number | null
  } | null
}

/**
 * Scout a trader: any public Solana wallet, or a .skr name, joins this crew's feed and table with no
 * invite. This is what makes a crew of one worth opening: follow the wallets you rate, see every
 * swap with CoinGecko's price on it, and tail the ones you like.
 */
export function ScoutForm({ crewId, autoFocus = false }: { crewId: string; autoFocus?: boolean }) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const router = useRouter()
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
  // The server's cap, shown before anyone taps into it.
  const full = (crew.data?.members ?? []).filter((m) => m.isScout).length >= MAX_SCOUTS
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
  const withRecords = (ideas.data?.ideas ?? []).some((i) => i.record)
  const suggested = new Set((ideas.data?.ideas ?? []).map((i) => i.wallet))
  // A suggestion's result shows on its own row; the line under the form is for what was typed.
  const typed = add.variables != null && !suggested.has(add.variables.target)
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
      {ideas.data?.ideas.length ? (
        <View className="gap-3">
          <Text className="text-sm font-semibold" style={{ color: BRAND.ink }}>
            {withRecords ? 'Winning traders buying today’s trending tokens' : 'Big buyers in today’s trending pools'}
          </Text>
          {ideas.data.ideas.map((i) => {
            const added = onRoster.has(i.wallet)
            const failed = add.isError && add.variables?.target === i.wallet
            return (
              <View className="flex-row items-center gap-3" key={i.wallet}>
                <Pressable
                  accessibilityHint="Opens their card: profit, best and worst calls, and holdings"
                  accessibilityRole="button"
                  className="flex-1 gap-0.5"
                  onPress={() =>
                    router.push({
                      params: { crew: crewId, label: i.label, wallet: i.wallet },
                      pathname: '/crews/athlete/[wallet]',
                    })
                  }
                >
                  <View className="flex-row items-center gap-1">
                    <Text className="shrink text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                      {i.label}
                    </Text>
                    <Ionicons color={BRAND.graphite} name="chevron-forward" size={14} />
                  </View>
                  <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                    {i.reason}
                  </Text>
                  {i.record ? (
                    <Text className="text-xs font-semibold" numberOfLines={2} style={{ color: BRAND.up }}>
                      {trackRecordLine(i.record)}
                    </Text>
                  ) : null}
                  {failed ? (
                    <Text className="text-xs" style={{ color: BRAND.down }}>
                      {formatError(add.error)}
                    </Text>
                  ) : null}
                </Pressable>
                <ActionButton
                  accessibilityLabel={added ? `Scouting ${i.label}` : `Scout ${i.label}`}
                  disabled={added || full}
                  icon={added ? 'checkmark' : undefined}
                  label={added ? 'Scouting' : 'Scout'}
                  loading={add.isPending && add.variables?.target === i.wallet}
                  onPress={() => add.mutate({ label: i.label, target: i.wallet })}
                  size="sm"
                  variant="secondary"
                />
              </View>
            )
          })}
          <Text className="text-xs leading-4" style={{ color: BRAND.graphite }}>
            {withRecords
              ? 'Net buyers in CoinGecko’s trending pools today, with profit from their wallet PnL. Bots and flippers are left out. Past wins don’t promise future ones.'
              : 'Net buyers in CoinGecko’s trending pools today. Bots and flippers are left out.'}
          </Text>
          {full ? (
            <Text className="text-sm" style={{ color: BRAND.ink }}>
              {`This crew scouts ${MAX_SCOUTS} wallets, the most it can. Hold a scout's jersey in the roster to drop one.`}
            </Text>
          ) : null}
          <Text className="pt-1 text-sm font-semibold" style={{ color: BRAND.ink }}>
            Or follow a wallet you know
          </Text>
        </View>
      ) : null}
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
        disabled={!target.trim() || full}
        icon="eye-outline"
        label="Scout this wallet"
        loading={add.isPending && add.variables?.target === target.trim()}
        onPress={submit}
      />
      <View accessibilityLiveRegion="polite">
        {!typed ? null : add.error ? (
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
 * One tap to follow someone from their card: into the crew you came from (`crewId`), or else your
 * "My scouts" crew (made on first use), so a stranger's trades never land in your friends' crew
 * without you choosing to put them there.
 */
export function ScoutButton({
  wallet,
  name,
  crewId,
  label,
  seeker = false,
}: {
  wallet: string
  name: string
  crewId?: string
  label?: string
  /** A Seeker League athlete: followed in percentages only. */
  seeker?: boolean
}) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const { crews, setActive } = useActiveCrew()
  const scout = useMutation({
    mutationFn: async () => {
      const list = (crews.data ?? []).filter((c) => !c.isDemo && c.joined)
      const crew =
        list.find((c) => c.id === crewId) ??
        list.find((c) => c.name === SCOUTS_CREW) ??
        (await apiFetch<{ id: string; name: string }>('/crews', { body: { name: SCOUTS_CREW }, token }))
      await apiFetch(`/crews/${crew.id}/scouts`, { body: { label, target: wallet }, token })
      return crew
    },
    // A failed scout after the crew was made must not make another crew on the next tap.
    onError: () => queryClient.invalidateQueries({ queryKey: ['crews'] }),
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
        {`Scouting ${name} in ${scout.data.name}. Their swaps land in your feed${seeker ? ', in percentages' : ''}.`}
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
