import { useInfiniteQuery } from '@tanstack/react-query'
import Ionicons from '@/features/ui/ionicons'
import { useRouter } from 'expo-router'
import { useMemo, useRef, useState } from 'react'
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { useActiveCrew } from '@/features/crews/use-crews'
import { FeedCard } from '@/features/feed/feed-card'
import { foldStreaks, groupFeed } from '@/features/feed/group'
import { readSnapshot, writeSnapshot } from '@/features/api/snapshot'
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { KudosButton } from '@/features/kudos/kudos-button'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { FeedSkeleton } from '@/features/feed/feed-skeleton'
import { Kickoff, KickoffPill, markKickoff, useKickoff } from '@/features/feed/kickoff'
import { StarterScouts, useStarterScouts } from '@/features/crews/starter-scouts'
import { ExitNews, useMyTails } from '@/features/tail/tail-report'
import { scoutChip } from '@/features/tail/tail-rules'
import { displaySymbol, shortAddress, timeAgo } from '@/features/ui/format'
import { ActionButton, DataByCoinGecko, EmptyState, ErrorState, Loading } from '@/features/ui/components'

export function FeedScreen() {
  const { token, athlete: me } = useRequiredSession()
  const router = useRouter()
  const { active, crews, setActive } = useActiveCrew()
  const starter = useStarterScouts()
  const devnet = useAppCluster().cluster.id === 'solana:devnet'

  const feedKey = `feed:${me.wallet}:${active?.id}`
  const feed = useInfiniteQuery({
    enabled: !!active,
    getNextPageParam: (last: { items: FeedItem[] }) => {
      const tail = last.items[last.items.length - 1]
      // (time, id) cursor, so trades sharing a timestamp across a page break are not skipped.
      return last.items.length < 40 || !tail ? undefined : `${tail.at}:${tail.id}`
    },
    initialPageParam: undefined as string | undefined,
    // No page cap: capped, loading an older page drops the newest, and every refresh after that
    // starts below it, so new trades never come back. A page is a cheap read on the server.
    // The last first page this wallet saw of this crew, until a fresh one comes (see snapshot).
    initialData: () => {
      const snap = readSnapshot<{ items: FeedItem[] }>(feedKey)
      return snap ? { pageParams: [undefined], pages: [snap.data] } : undefined
    },
    initialDataUpdatedAt: () => readSnapshot(feedKey)?.at,
    queryFn: async ({ pageParam }) => {
      const page = await apiFetch<{ items: FeedItem[] }>(
        `/crews/${active!.id}/feed${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`,
        { token },
      )
      if (!pageParam) writeSnapshot(feedKey, page)
      return page
    },
    queryKey: ['feed', active?.id, token],
    // Every loaded page is reloaded on a refetch: a minute's refresh is for the top of the feed, so
    // it pauses once someone has scrolled well back (a pull still refreshes everything).
    refetchInterval: (q) => ((q.state.data?.pages.length ?? 1) > 2 ? false : 60_000),
  })
  // Still on what was saved last time (a cold start, the first refresh not back yet): say so
  // from the start, not only once the retries have given up.
  const fromSaved = feed.dataUpdatedAt > 0 && !feed.isFetchedAfterMount && feed.isFetching
  // Only a pull shows the spinner; the minute-by-minute background refetch stays silent.
  const [pulling, setPulling] = useState(false)
  const onPull = () => {
    setPulling(true)
    void feed.refetch().finally(() => setPulling(false))
  }

  const items = useMemo(() => groupFeed(feed.data?.pages.flatMap((p) => p.items) ?? []), [feed.data])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const rows = useMemo(() => foldStreaks(items, expanded), [items, expanded])
  // Where the guide card ends in the list, and whether it's scrolled past: then a pill stands in.
  const list = useRef<FlatList<(typeof rows)[number]>>(null)
  const [guideEnd, setGuideEnd] = useState<number | null>(null)
  const [pastGuide, setPastGuide] = useState(false)

  // The guided first run. It waits for your tails to load, so a play you've done never flashes undone.
  const myTails = useMyTails()
  const kickoff = useKickoff(
    me.wallet,
    (myTails.data?.summary.tails ?? 0) > 0 || !!myTails.data?.items.length || !!myTails.data?.practice?.items.length,
  )
  const showKickoff = kickoff.show && !!myTails.data && starter.settled && !starter.show
  // Why a move opens as a plain trade, when it does: the sheet says which.
  // Read once here: the compiler would otherwise read active.id ahead of the null check below.
  const crewId = active?.id
  const openTrade = (item: FeedItem, kind?: 'tail' | 'moved' | 'out' | null, guide = false) =>
    router.push({
      params: {
        at: String(item.at),
        crew: crewId ?? '',
        mint: item.token.address,
        // Their price, so the chase rule is checked against the live one when the sheet opens.
        price: String(item.priceUsd),
        side: item.side,
        trade: item.id,
        ...(kind === 'moved' ? { moved: '1' } : kind === 'out' ? { out: '1' } : {}),
        ...(guide ? { guide: '1' } : {}),
      },
      pathname: '/token/[mint]',
    })
  // The newest buy you could copy at its price now: what "Show me one" opens.
  const tailable = items.find((i) => i.athlete.wallet !== me.wallet && scoutChip(i) === 'tail')
  // The newest trader to get out of a buy, for the guide's look at a real Final whistle.
  const exited = items.find((i) => i.roundTrip?.pct != null || (i.side === 'buy' && i.soldPct != null))
  const recentExit = exited
    ? {
        name: exited.athlete.name ?? shortAddress(exited.athlete.wallet),
        pct: exited.roundTrip?.pct ?? exited.soldPct!,
        symbol: displaySymbol(exited.token.symbol) ?? shortAddress(exited.token.address),
      }
    : undefined
  // Nothing to copy here right now: the demo crew trades all day, so the guide offers it instead.
  const demo = (crews.data ?? []).find((c) => c.isDemo && c.id !== crewId)

  if (crews.isLoading) return <Loading />
  if (crews.error && !crews.data) return <ErrorState error={crews.error} onRetry={() => crews.refetch()} />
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
    <View style={{ flex: 1 }}>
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
        ListHeaderComponent={
          <View>
            <CrewPicker activeId={active.id} crews={crews.data ?? []} onChange={setActive} />
            {items.length ? <DataByCoinGecko compact /> : null}
            {/* Showing what was saved last time, the server not answering: say so, and how old. */}
            {(feed.error || crews.error || fromSaved) && items.length ? (
              <Pressable
                accessibilityHint="Tries to refresh the feed"
                accessibilityLiveRegion="polite"
                accessibilityRole="button"
                className="mx-3 mb-3 flex-row items-center gap-2 rounded-xl px-3 py-2"
                onPress={() => {
                  void crews.refetch()
                  void feed.refetch()
                }}
                style={{ backgroundColor: BRAND.warnSoft }}
              >
                <Ionicons
                  color={BRAND.warn}
                  name={feed.error || crews.error ? 'cloud-offline-outline' : 'time-outline'}
                  size={16}
                />
                <Text className="flex-1 text-sm" style={{ color: BRAND.ink }}>
                  {feed.error || crews.error
                    ? `Couldn't refresh. Last updated ${timeAgo(feed.dataUpdatedAt)}. Tap to retry.`
                    : `Showing the feed from ${timeAgo(feed.dataUpdatedAt)} while it refreshes.`}
                </Text>
              </Pressable>
            ) : null}
            {/* A trader you tailed has sold and you still hold: the most useful news there is. */}
            <ExitNews />
            {/* No crew of your own yet: offer a feed of your own picks instead of the demo banner. */}
            {starter.show ? <StarterScouts onDismiss={starter.dismiss} /> : null}
            {showKickoff ? (
              <View onLayout={(e) => setGuideEnd(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
                <Kickoff
                  demoCrew={active.isDemo ? active.name : undefined}
                  onDismiss={() => markKickoff(me.wallet, 'dismissed')}
                  elsewhere={
                    !tailable && demo && !feed.isLoading
                      ? { name: demo.name, open: () => setActive(demo.id) }
                      : undefined
                  }
                  onTail={tailable ? () => openTrade(tailable, 'tail', true) : undefined}
                  recentExit={recentExit}
                  state={kickoff}
                />
              </View>
            ) : null}
            {active.isDemo && starter.settled && !starter.show && !showKickoff ? (
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center gap-3 px-4 py-3"
                onPress={() => router.navigate('/crews')}
                style={{ backgroundColor: BRAND.ink, borderRadius: 12, marginBottom: 12, marginHorizontal: 12 }}
              >
                <Ionicons color={BRAND.boardLamp} name="eye-outline" size={18} />
                <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.boardText }}>
                  {`You're watching ${active.name}, a demo crew of public wallets making real trades. Start a crew with your friends.`}
                </Text>
                <Ionicons color={BRAND.boardDim} name="chevron-forward" size={16} />
              </Pressable>
            ) : null}
          </View>
        }
        contentContainerClassName="pb-6"
        data={rows}
        onScroll={(e) => {
          const past = guideEnd != null && e.nativeEvent.contentOffset.y > guideEnd
          if (past !== pastGuide) setPastGuide(past)
        }}
        ref={list}
        scrollEventThrottle={64}
        keyExtractor={(r) => (r.kind === 'post' ? r.entry.id : `more:${r.key}`)}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage()
        }}
        refreshControl={<RefreshControl onRefresh={onPull} refreshing={pulling} tintColor={BRAND.accent} />}
        renderItem={({ item: row }) => {
          if (row.kind === 'more')
            return (
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center justify-center gap-2 py-3"
                onPress={() => setExpanded((prev) => new Set(prev).add(row.key))}
                style={{
                  borderColor: BRAND.graphite,
                  borderRadius: 12,
                  borderStyle: 'dashed',
                  borderWidth: 1.5,
                  marginBottom: 12,
                  marginHorizontal: 12,
                }}
              >
                <Text className="text-sm font-semibold" style={{ color: BRAND.accent }}>
                  {`Show ${row.hidden} more from ${row.name}`}
                </Text>
                <Ionicons color={BRAND.accent} name="chevron-down" size={16} />
              </Pressable>
            )
          const item = row.entry
          const stranger = !!item.athlete.isScout || item.athlete.isDemoWallet
          const open = (kind?: 'tail' | 'moved' | 'out' | null) => openTrade(item, kind)
          return (
            <FeedCard
              // Every buy you could copy gets the same Tail chip, a friend's included: seeing their move
              // and following it is the whole loop. Crewmates get kudos beside it; a scout or a demo
              // wallet isn't a crewmate, so the one thing to do with their move is copy it.
              action={
                stranger ? (
                  // On devnet a kudos is a free practice transaction: the one thing anyone, alone
                  // and without funds, can sign for real.
                  <View className="flex-row flex-wrap items-center gap-3">
                    <ScoutChip item={item} onPress={open} />
                    {devnet ? <KudosButton item={item} /> : null}
                  </View>
                ) : (
                  <View className="flex-row flex-wrap items-center gap-3">
                    {item.athlete.wallet !== me.wallet ? <ScoutChip item={item} onPress={open} /> : null}
                    <KudosButton item={item} />
                  </View>
                )
              }
              item={item}
              // A buy they've since sold, or one that's run too far, opens as a plain buy: never a tail.
              onPress={() => open(item.side === 'buy' && item.soldAt != null ? 'out' : scoutChip(item))}
              onPressAthlete={() =>
                router.push({ params: { wallet: item.athlete.wallet }, pathname: '/athlete/[wallet]' })
              }
            />
          )
        }}
      />
      {showKickoff && pastGuide && kickoff.next ? (
        <Animated.View
          entering={FadeInUp.duration(180)}
          exiting={FadeOutUp.duration(140)}
          pointerEvents="box-none"
          style={{ alignItems: 'center', left: 0, position: 'absolute', right: 0, top: 8 }}
        >
          <KickoffPill onPress={() => list.current?.scrollToOffset({ animated: true, offset: 0 })} state={kickoff} />
        </Animated.View>
      ) : null}
    </View>
  )
}

/** "They sold 5 min later", for a buy they've since got out of; '' otherwise. */
function soldLater(item: FeedItem) {
  if (item.side !== 'buy' || item.soldAt == null) return ''
  return `They sold ${timeAgo(item.at, item.soldAt).replace('\u00A0ago', '\u00A0later').replace('just\u00A0now', 'right after')}`
}

function ScoutChip({ item, onPress }: { item: FeedItem; onPress: (kind: 'tail' | 'moved' | 'out') => void }) {
  const kind = scoutChip(item)
  if (!kind) return null
  const pct = Math.round(Math.abs(item.changePct ?? 0))
  const moved = `${(item.changePct ?? 0) > 0 ? 'Up' : 'Down'} ${pct}% since`
  const out = soldLater(item)
  // The stub already shows how far it moved; the chip only says what that means.
  const label = kind === 'out' ? out : 'Too far to copy'
  return (
    <Pressable
      accessibilityHint={
        kind === 'tail' ? 'Opens the token with a quote to make the same trade' : 'Opens the token as a plain buy'
      }
      accessibilityLabel={
        kind === 'tail' ? 'Tail this buy' : kind === 'out' ? out : `${label}, ${moved.toLowerCase()} they bought`
      }
      accessibilityRole="button"
      hitSlop={10}
      onPress={() => onPress(kind)}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      {kind === 'tail' ? (
        <View
          className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
          style={{ backgroundColor: BRAND.accent }}
        >
          <Ionicons color="#FFFFFF" name="copy-outline" size={14} />
          <Text className="text-xs font-semibold" style={{ color: '#FFFFFF' }}>
            Tail this buy
          </Text>
        </View>
      ) : (
        <View
          className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
          style={{ borderColor: BRAND.rule, borderWidth: 1 }}
        >
          <Ionicons
            color={BRAND.graphite}
            name={
              kind === 'out'
                ? 'exit-outline'
                : (item.changePct ?? 0) >= 0
                  ? 'trending-up-outline'
                  : 'trending-down-outline'
            }
            size={14}
          />
          <Text className="text-xs font-semibold" style={{ color: BRAND.graphite }}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  )
}
