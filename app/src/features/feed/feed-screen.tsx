import { useInfiniteQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { FlatList, RefreshControl, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { useActiveCrew } from '@/features/crews/use-crews'
import { FeedCard } from '@/features/feed/feed-card'
import { KudosButton } from '@/features/kudos/kudos-button'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { DataByCoinGecko, EmptyState, ErrorState, Loading } from '@/features/ui/components'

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

  if (crews.isLoading) return <Loading />
  if (crews.error) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />
  if (!active) {
    return (
      <EmptyState
        body="Start a crew with friends, or join one with an invite code."
        icon="people-outline"
        title="No crew yet"
      >
        <Button onPress={() => router.navigate('/crews')}>
          <Button.Label>Find a crew</Button.Label>
        </Button>
      </EmptyState>
    )
  }

  const items = feed.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <FlatList
      ListEmptyComponent={
        feed.isLoading ? (
          <Loading label="Reading your crew's trades from CoinGecko…" />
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
            <Text className="px-4 pb-3 text-xs text-neutral-500">
              Demo crew: public Solana wallets, shown so you can try Tailgate before your friends join. Their trades are
              real.
            </Text>
          ) : null}
        </View>
      }
      contentContainerClassName="gap-3 pb-6"
      data={items}
      keyExtractor={(i) => i.id}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage()
      }}
      refreshControl={
        <RefreshControl onRefresh={() => void feed.refetch()} refreshing={feed.isRefetching} tintColor={BRAND.accent} />
      }
      renderItem={({ item }) => (
        <View className="px-4">
          <FeedCard
            footer={<KudosButton item={item} />}
            item={item}
            onPress={() =>
              router.push({ params: { crew: active.id, mint: item.token.address }, pathname: '/token/[mint]' })
            }
          />
        </View>
      )}
    />
  )
}
