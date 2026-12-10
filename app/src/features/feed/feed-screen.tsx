import { useInfiniteQuery } from '@tanstack/react-query'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { useMemo } from 'react'
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { useActiveCrew } from '@/features/crews/use-crews'
import { FeedCard } from '@/features/feed/feed-card'
import { groupFeed } from '@/features/feed/group'
import { KudosButton } from '@/features/kudos/kudos-button'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { FeedSkeleton } from '@/features/feed/feed-skeleton'
import { ActionButton, DataByCoinGecko, EmptyState, ErrorState, Loading } from '@/features/ui/components'

export function FeedScreen() {
  const { token } = useRequiredSession()
  const router = useRouter()
  const { active, crews, setActive } = useActiveCrew()

  const feed = useInfiniteQuery({
    enabled: !!active,
    getNextPageParam: (last: { items: FeedItem[] }) =>
      last.items.length < 40 ? undefined : last.items[last.items.length - 1]?.at,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      apiFetch<{ items: FeedItem[] }>(`/crews/${active!.id}/feed${pageParam ? `?before=${pageParam}` : ''}`, { token }),
    queryKey: ['feed', active?.id, token],
    refetchInterval: 60_000,
  })

  const items = useMemo(() => groupFeed(feed.data?.pages.flatMap((p) => p.items) ?? []), [feed.data])

  if (crews.isLoading) return <Loading />
  if (crews.error) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />
  if (!active) {
    return (
      <EmptyState
        body="Start a crew with friends, or join one with an invite code."
        icon="people-outline"
        title="No crew yet"
      >
        <ActionButton label="Find a crew" onPress={() => router.navigate('/crews')} />
      </EmptyState>
    )
  }

  return (
    <FlatList
      ListEmptyComponent={
        feed.isLoading ? (
          <FeedSkeleton />
        ) : feed.error ? (
          <ErrorState error={feed.error} onRetry={() => feed.refetch()} />
        ) : (
          <EmptyState
            body="Trades appear here on their own when anyone in the crew swaps on Solana."
            icon="pulse-outline"
            title="Quiet week"
          />
        )
      }
      ListFooterComponent={items.length ? <DataByCoinGecko /> : undefined}
      ListHeaderComponent={
        <View>
          <CrewPicker activeId={active.id} crews={crews.data ?? []} onChange={setActive} />
          {active.isDemo ? (
            <Pressable
              accessibilityRole="button"
              className="mx-4 mb-2 flex-row items-center gap-3 rounded-2xl px-4 py-3"
              onPress={() => router.navigate('/crews')}
              style={{ backgroundColor: BRAND.accentSoft }}
            >
              <Ionicons color={BRAND.accent} name="eye-outline" size={18} />
              <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.chalk }}>
                Demo crew: public wallets with real trades. Tap to start a crew with your friends.
              </Text>
              <Ionicons color={BRAND.muted} name="chevron-forward" size={16} />
            </Pressable>
          ) : null}
        </View>
      }
      contentContainerClassName="pb-6"
      data={items}
      keyExtractor={(i) => i.id}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage()
      }}
      refreshControl={
        <RefreshControl onRefresh={() => void feed.refetch()} refreshing={feed.isRefetching} tintColor={BRAND.accent} />
      }
      renderItem={({ item }) => (
        <FeedCard
          action={<KudosButton item={item} />}
          item={item}
          onPress={() =>
            router.push({ params: { crew: active.id, mint: item.token.address }, pathname: '/token/[mint]' })
          }
          onPressAthlete={() => router.push({ params: { wallet: item.athlete.wallet }, pathname: '/athlete/[wallet]' })}
        />
      )}
    />
  )
}
