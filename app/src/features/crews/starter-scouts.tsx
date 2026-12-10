import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { createMMKV } from 'react-native-mmkv'
import { Pressable, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { SCOUTS_CREW, type ScoutIdea } from '@/features/crews/scout-form'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card, Display } from '@/features/ui/components'
import { trackRecordLine } from '@/features/ui/format'
import Ionicons from '@/features/ui/ionicons'
import { formatError } from '@/features/wallet/util/format-error'

const prefs = createMMKV({ id: 'tailgate-prefs' })
function useScoutIdeas(enabled = true) {
  const { token } = useRequiredSession()
  return useQuery({
    enabled,
    queryFn: () => apiFetch<{ ideas: ScoutIdea[] }>('/crews/scout-ideas', { token }),
    queryKey: ['scout-ideas', token],
    staleTime: 5 * 60_000,
  })
}

/**
 * Whether to offer the starter: once your crews have loaded, no crew of your own with anyone in it
 * yet (an empty "My scouts" left by a failed first try still counts as none, so the retry stays on
 * screen), suggestions to offer, and not waved off on this wallet.
 */
export function useStarterScouts() {
  const { athlete } = useRequiredSession()
  const { crews } = useActiveCrew()
  const key = `starter-scouts-dismissed:${athlete.wallet}`
  const [dismissed, setDismissed] = useState(() => prefs.getBoolean(key) ?? false)
  const own = (crews.data ?? []).filter((c) => !c.isDemo && c.joined)
  const empty = own.every((c) => c.name === SCOUTS_CREW && !c.scouts && c.members <= 1)
  // Only asked for when the card could show: someone with a crew of their own never needs them.
  const ideas = useScoutIdeas(!!crews.data && !dismissed && empty)
  return {
    // Settled: we know whether the card shows, so the demo banner isn't swapped for it a moment later.
    settled: !!crews.data && (dismissed || !empty || ideas.isFetched),
    show: !!crews.data && !dismissed && empty && !!ideas.data?.ideas.length,
    dismiss: () => {
      prefs.set(key, true)
      setDismissed(true)
    },
  }
}

/**
 * A first-run start for someone with no crew yet: three traders with a winning record who are
 * buying today's trending tokens, and one tap to follow all three in a crew of their own. Their
 * feed has their own picks in it a minute after signing in, before a single friend joins.
 */
export function StarterScouts({ onDismiss }: { onDismiss: () => void }) {
  const { token } = useRequiredSession()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { crews, setActive } = useActiveCrew()
  const ideas = useScoutIdeas()
  const top = (ideas.data?.ideas ?? []).slice(0, 3)
  const start = useMutation({
    mutationFn: async () => {
      const crew =
        (crews.data ?? []).find((c) => !c.isDemo && c.joined && c.name === SCOUTS_CREW) ??
        (await apiFetch<{ id: string }>('/crews', { body: { name: SCOUTS_CREW }, token }))
      // One at a time, keeping any that work: one refusal shouldn't lose the other two.
      let added = 0
      let lastError: unknown
      for (const i of top) {
        try {
          await apiFetch(`/crews/${crew.id}/scouts`, { body: { label: i.label, target: i.wallet }, token })
          added += 1
        } catch (err) {
          lastError = err
        }
      }
      if (!added) throw lastError
      return crew
    },
    // A crew made before a failure must be found, not made again, on the next tap.
    onError: () => queryClient.invalidateQueries({ queryKey: ['crews'] }),
    onSuccess: async (crew) => {
      await queryClient.invalidateQueries({ queryKey: ['crews'] })
      setActive(crew.id)
      await queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })
  if (!top.length) return null

  return (
    <Card className="mx-3 mb-3 gap-3">
      <View className="flex-row items-start justify-between gap-3">
        <Display size={28} weight="black">
          Start your feed
        </Display>
        <Pressable accessibilityLabel="Not now" accessibilityRole="button" hitSlop={12} onPress={onDismiss}>
          <Text className="pt-2 text-sm font-semibold" style={{ color: BRAND.graphite }}>
            Not now
          </Text>
        </Pressable>
      </View>
      <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
        Traders with a winning record who are buying today&apos;s trending tokens, from CoinGecko. Follow them and every
        swap they make lands here, ready to tail.
      </Text>
      {top.map((i) => (
        <Pressable
          accessibilityHint="Opens their card: profit, best and worst calls, and holdings"
          accessibilityRole="button"
          className="gap-0.5"
          key={i.wallet}
          onPress={() => router.push({ params: { label: i.label, wallet: i.wallet }, pathname: '/athlete/[wallet]' })}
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
        </Pressable>
      ))}
      <ActionButton
        icon="eye-outline"
        label={top.length === 1 ? 'Scout this trader' : `Scout these ${top.length}`}
        loading={start.isPending}
        onPress={() => start.mutate()}
      />
      <View accessibilityLiveRegion="polite">
        {start.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(start.error)}
          </Text>
        ) : (
          <Text className="text-xs leading-4" style={{ color: BRAND.graphite }}>
            {`They go in ${SCOUTS_CREW}, a crew of your own: invite friends to it any time. Past wins don’t promise future ones.`}
          </Text>
        )}
      </View>
    </Card>
  )
}
