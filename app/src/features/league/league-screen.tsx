import { ShareWeekButton } from '@/features/league/share-week'
import Animated, { FadeInUp } from 'react-native-reanimated'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { CrewLeagueRow, PulseToken, SeekerLeagueRow, TrendingToken } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { markKickoff } from '@/features/feed/kickoff'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
  ActionButton,
  AthleteAvatar,
  AthleteName,
  DataByCoinGecko,
  Display,
  EmptyState,
  ErrorState,
  Loading,
  Segmented,
  TokenAvatar,
} from '@/features/ui/components'
import { displaySymbol, formatPct, formatPrice, formatUsd, shortAddress, spokenPct } from '@/features/ui/format'
import { type RankRules, useCrewLeague } from '@/features/league/use-crew-league'

type Tab = 'crew' | 'seekers' | 'pulse'

export function LeagueScreen() {
  const [tab, setTab] = useState<Tab>('crew')
  const { wallet } = useRequiredSession().athlete
  // The guide's third play: you've looked at the league.
  useEffect(() => markKickoff(wallet, 'league'), [wallet])
  return (
    <View className="flex-1">
      {/* A hard edge under the tabs, so a row scrolled up under it reads as tucked away, not cut off. */}
      <View className="px-4 pb-3" style={{ borderBottomColor: BRAND.rule, borderBottomWidth: 1 }}>
        <Segmented
          onChange={setTab}
          options={[
            { label: 'My crew', value: 'crew' },
            { label: 'Seekers', value: 'seekers' },
            { label: 'Pulse', value: 'pulse' },
          ]}
          value={tab}
        />
      </View>
      {tab === 'crew' ? <CrewTable /> : tab === 'seekers' ? <SeekerLeague /> : <Pulse />}
    </View>
  )
}

function weekLabel(start: number, end: number) {
  const day = (t: number) => new Date(t).toLocaleDateString('en-US', { day: 'numeric', timeZone: 'UTC' })
  const month = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
  const last = end - 1
  return month(start) === month(last)
    ? `${month(start)} ${day(start)}–${day(last)}`
    : `${month(start)} ${day(start)} – ${month(last)} ${day(last)}`
}

function roiColor(v: number | null) {
  return v == null ? BRAND.graphite : v >= 0 ? BRAND.up : BRAND.down
}

function useOpenAthlete() {
  const router = useRouter()
  return (wallet: string) => router.push({ params: { wallet }, pathname: '/league/athlete/[wallet]' })
}

/** The scoreboard: the one dark panel in the app, with a header strip and lamp-lit ranks. */
function Table({ children, title, caption }: { children: ReactNode; title?: string; caption?: string }) {
  return (
    <View style={{ backgroundColor: BRAND.board, borderRadius: 14, marginHorizontal: 12, overflow: 'hidden' }}>
      {title ? (
        <View
          style={{
            alignItems: 'flex-end',
            borderBottomColor: BRAND.boardRule,
            borderBottomWidth: 1,
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <Display color={BRAND.boardText} size={24} weight="black">
            {title}
          </Display>
          {caption ? (
            <Text className="text-xs" style={{ color: BRAND.boardDim }}>
              {caption}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  )
}

/** Return colours that read on the dark scoreboard. */
function boardColor(v: number | null) {
  return v == null ? BRAND.boardDim : v >= 0 ? BRAND.boardUp : BRAND.boardDown
}

function CrewTable() {
  const { athlete } = useRequiredSession()
  const { active, crews, setActive } = useActiveCrew()
  const openAthlete = useOpenAthlete()
  const router = useRouter()
  const q = useCrewLeague(active?.id)
  if (crews.isLoading || q.isLoading) return <Loading label="Scoring the week…" />
  if (!active)
    return (
      <EmptyState body="Join or start a crew to get a weekly table." icon="trophy-outline" title="No crew yet">
        <ActionButton label="Find a crew" onPress={() => router.navigate('/crews')} />
      </EmptyState>
    )
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />

  const nameOf = (r: CrewLeagueRow) => (r.athlete.wallet === athlete.wallet ? 'You' : r.athlete.name)
  const mine = q.data.rows.find((r) => r.athlete.wallet === athlete.wallet)
  const ranked = q.data.rows.filter((r) => r.ranked)
  const podium = ranked.length >= 3 ? ranked.slice(0, 3) : []
  const rest = q.data.rows.filter((r) => !podium.includes(r))

  return (
    <ScrollView
      contentContainerClassName="gap-5 pb-8 pt-4"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <CrewPicker activeId={active.id} crews={crews.data ?? []} onChange={setActive} />

      {podium.length ? (
        <View className="flex-row items-end gap-2 px-4">
          {[podium[1]!, podium[0]!, podium[2]!].map((r) => (
            <PodiumStep
              key={r.athlete.wallet}
              jerseyName={r.athlete.name}
              name={nameOf(r)}
              onPress={() => openAthlete(r.athlete.wallet)}
              place={r.rank ?? 0}
              roi={r.roiPct}
              verified={r.athlete.verified}
              wallet={r.athlete.wallet}
            />
          ))}
        </View>
      ) : null}

      {rest.length ? (
        <Table
          caption={finalWhistleIn(q.data.weekEnd)}
          title={`Week of ${weekLabel(q.data.weekStart, q.data.weekEnd)}`}
        >
          {rest.map((r, i) => (
            <TableRow
              first={i === 0}
              key={r.athlete.wallet}
              jerseyName={r.athlete.name}
              name={nameOf(r)}
              onPress={() => openAthlete(r.athlete.wallet)}
              rank={r.rank}
              rightLabel={
                r.ranked
                  ? `${spokenPct(r.roiPct)} this week${r.pnlUsd != null ? `, ${formatUsd(r.pnlUsd, { signed: true })}` : ''}`
                  : r.athlete.wallet === athlete.wallet
                    ? `not ranked yet: ${toRank(r, q.data.rules)
                        .map((p) => p.toLowerCase())
                        .join(', ')}`
                    : 'not ranked yet'
              }
              right={
                !r.ranked && r.athlete.wallet === athlete.wallet ? (
                  // Your own row, not ranked yet: how far you are from the board, not a dash.
                  <View className="items-end">
                    <Display color={BRAND.boardLamp} size={22}>
                      {toRank(r, q.data.rules)[0]}
                    </Display>
                    <Text className="text-xs" style={{ color: BRAND.boardDim }}>
                      {toRank(r, q.data.rules)[1]}
                    </Text>
                  </View>
                ) : (
                  <View className="items-end">
                    <Display color={boardColor(r.ranked ? r.roiPct : null)} size={26}>
                      {r.ranked ? formatPct(r.roiPct) : '—'}
                    </Display>
                    <Text className="text-xs" style={{ color: BRAND.boardDim }}>
                      {!r.ranked
                        ? 'not ranked'
                        : r.pnlUsd != null
                          ? formatUsd(r.pnlUsd, { signed: true })
                          : 'amounts hidden'}
                    </Text>
                  </View>
                )
              }
              // Each phrase holds together (non-breaking spaces), so a line only breaks between them.
              subtitle={
                r.trades
                  ? [
                      `${r.trades}\u00A0${r.trades === 1 ? 'trade' : 'trades'}`,
                      r.winRate != null
                        ? `${Math.round(r.winRate * 100)}%\u00A0in\u00A0profit`
                        : 'no positions this week',
                      r.best ? `best\u00A0${formatPct(r.best.returnPct, 0)}` : null,
                    ]
                      .filter(Boolean)
                      .join(', ')
                  : 'No trades yet this week'
              }
              verified={r.athlete.verified}
              wallet={r.athlete.wallet}
            />
          ))}
        </Table>
      ) : null}
      {!active.isDemo && (mine?.boughtUsd ?? 0) > 0 ? (
        <ShareWeekButton crewId={active.id} crewName={active.name} />
      ) : null}
      <Text className="px-4 text-xs leading-5" style={{ color: BRAND.graphite }}>
        {`Ranked by return on what each athlete put in this week. To rank, ${rankRule(q.data.rules)}. Coins with thin pools count at what you paid.`}
      </Text>
      <DataByCoinGecko />
    </ScrollView>
  )
}

/** "Final whistle in 3d 8h": the week's countdown (it ends Monday 00:00 UTC). */
function finalWhistleIn(weekEnd: number, now = Date.now()) {
  const left = Math.max(0, weekEnd - now)
  const d = Math.floor(left / 86_400_000)
  const h = Math.floor((left % 86_400_000) / 3_600_000)
  const m = Math.floor((left % 3_600_000) / 60_000)
  return `Final whistle in ${d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`}`
}

/** The top three stand on a podium: first in the middle and tallest. */
function PodiumStep({
  place,
  wallet,
  name,
  jerseyName = name,
  verified,
  roi,
  onPress,
}: {
  place: number
  wallet: string
  name: string | null
  /** The name the jersey is lettered from: the athlete's own, even when the label says "You". */
  jerseyName?: string | null
  verified: boolean
  roi: number
  onPress: () => void
}) {
  const first = place === 1
  const height = first ? 104 : place === 2 ? 76 : 56
  return (
    // The steps rise in reverse order, third to first, so the winner lands last.
    <Animated.View
      entering={FadeInUp.delay((3 - place) * 140)
        .springify()
        .damping(15)}
      style={{ flex: 1 }}
    >
      <Pressable accessibilityRole="button" className="items-center gap-2" onPress={onPress}>
        <AthleteAvatar name={jerseyName} size={first ? 76 : 58} verified={verified} wallet={wallet} />
        <Text
          className="text-center text-xs font-semibold leading-4"
          numberOfLines={2}
          style={{ color: BRAND.ink, minHeight: 32 }}
        >
          {name ?? `${wallet.slice(0, 4)}…`}
        </Text>
        <Display color={roiColor(roi)} size={first ? 26 : 22}>
          {formatPct(roi)}
        </Display>
        <View
          className="w-full items-center pt-2"
          style={{
            // All three steps are scoreboard; the winner's is lit with the lamp colour.
            backgroundColor: first ? BRAND.boardLamp : BRAND.board,
            borderTopLeftRadius: 10,
            borderTopRightRadius: 10,
            height,
          }}
        >
          <Display color={first ? BRAND.board : BRAND.boardLamp} size={first ? 52 : 40} weight="black">
            {place}
          </Display>
        </View>
      </Pressable>
    </Animated.View>
  )
}

function TableRow({
  rank,
  wallet,
  name,
  verified,
  subtitle,
  right,
  rightLabel,
  first,
  onPress,
  jerseyName = name,
}: {
  rank: number | null
  wallet: string
  name: string | null
  jerseyName?: string | null
  verified: boolean
  subtitle: string
  right: ReactNode
  /** What `right` shows, as a screen reader should say it. */
  rightLabel: string
  first: boolean
  onPress?: () => void
}) {
  return (
    <Pressable
      accessibilityLabel={`${rank != null ? `Rank ${rank}` : 'Not ranked'}, ${name ?? shortAddress(wallet)}${verified ? ', Seeker verified' : ''}, ${rightLabel}, ${subtitle}`}
      accessibilityRole="button"
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: pressed ? BRAND.boardRule : 'transparent',
        borderTopColor: BRAND.boardRule,
        borderTopWidth: first ? 0 : 1,
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        // Your own row, lit along its edge like the lamp on the podium.
        ...(name === 'You' ? { borderLeftColor: BRAND.boardLamp, borderLeftWidth: 4 } : null),
      })}
    >
      <Display
        color={rank != null && rank <= 3 ? BRAND.boardLamp : BRAND.boardDim}
        size={30}
        style={{ textAlign: 'center', width: 30 }}
        weight="black"
      >
        {rank ?? '—'}
      </Display>
      <AthleteAvatar label={name === 'You' ? 'YOU' : undefined} name={jerseyName} size={38} wallet={wallet} />
      <View className="flex-1 gap-0.5">
        <AthleteName color={BRAND.boardText} name={name} verified={verified} wallet={wallet} />
        <Text className="text-xs" numberOfLines={2} style={{ color: BRAND.boardDim }}>
          {subtitle}
        </Text>
      </View>
      {right}
    </Pressable>
  )
}

function SeekerLeague() {
  const { token, athlete } = useRequiredSession()
  const openAthlete = useOpenAthlete()
  const q = useQuery({
    queryFn: () =>
      apiFetch<{ weekStart: number; weekEnd: number; rules?: RankRules; athletes: number; rows: SeekerLeagueRow[] }>(
        '/league/seekers',
        {
          token,
        },
      ),
    queryKey: ['seeker-league', token],
  })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <ScrollView
      contentContainerClassName="gap-4 pb-8 pt-4"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <View className="gap-1 px-4">
        <Display size={30} weight="black">
          One Seeker, one athlete
        </Display>
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          Only wallets holding a Seeker Genesis Token can rank, so nobody enters twice.
        </Text>
        {!athlete.verified ? (
          <Text className="pt-1 text-sm" style={{ color: BRAND.warn }}>
            You are signed in as a guest. Sign in on a Seeker to compete.
          </Text>
        ) : null}
      </View>
      {q.data.rows.length === 0 ? (
        // Nobody has ranked yet: show the way onto the board rather than a blank one.
        <Table
          caption={q.data.athletes ? `${q.data.athletes} verified so far` : 'Nobody verified yet'}
          title="How to get on the board"
        >
          {[
            ['Sign in on your Seeker', 'Its Genesis Token makes you a verified athlete, one per phone.'],
            ['Trade this week', `${capitalize(rankRule(q.data.rules))}.`],
            ['Climb by Monday', 'Ranked by return on what you put in. The board resets Monday, UTC.'],
          ].map(([title, body], i) => (
            <View
              className="flex-row gap-4 px-4 py-4"
              key={title}
              style={{ borderTopColor: BRAND.boardRule, borderTopWidth: i === 0 ? 0 : 1 }}
            >
              {/* A fixed column, so a narrow "1" doesn't pull its step out of line. */}
              <View className="w-7 items-center">
                <Display color={BRAND.boardLamp} size={30}>
                  {String(i + 1)}
                </Display>
              </View>
              <View className="flex-1 gap-1">
                <Text className="font-semibold" style={{ color: BRAND.boardText }}>
                  {title}
                </Text>
                <Text className="text-sm leading-5" style={{ color: BRAND.boardDim }}>
                  {body}
                </Text>
              </View>
            </View>
          ))}
        </Table>
      ) : (
        <Table caption={`${q.data.athletes} verified`} title={`Week of ${weekLabel(q.data.weekStart, q.data.weekEnd)}`}>
          {q.data.rows.map((r, i) => (
            <TableRow
              first={i === 0}
              key={r.wallet}
              jerseyName={r.name}
              name={r.isYou ? 'You' : r.name}
              onPress={() => openAthlete(r.wallet)}
              rank={r.rank}
              right={
                <Display color={boardColor(r.roiPct)} size={26}>
                  {formatPct(r.roiPct)}
                </Display>
              }
              rightLabel={`${spokenPct(r.roiPct)} this week`}
              subtitle={`${r.trades} trades${r.winRate != null ? `, ${Math.round(r.winRate * 100)}% in profit` : ''}`}
              verified
              wallet={r.wallet}
            />
          ))}
        </Table>
      )}
      {q.data.rows.length ? (
        <Text className="px-4 text-xs leading-5" style={{ color: BRAND.graphite }}>
          {`Ranked by return on what each athlete put in this week. To rank, ${rankRule(q.data.rules)}.`}
        </Text>
      ) : null}
      <DataByCoinGecko />
    </ScrollView>
  )
}

/** The tokens whose pools are trending across Solana today. Tap one for its chart and checks. */
function TrendingTable({ tokens }: { tokens: TrendingToken[] }) {
  const router = useRouter()
  if (!tokens.length) return null
  return (
    <Table caption="Top pool, 24 hours" title="Trending on Solana">
      {tokens.map((t, i) => {
        const symbol = displaySymbol(t.symbol) ?? t.address.slice(0, 4)
        const up = (t.change24hPct ?? 0) >= 0
        return (
          <Pressable
            accessibilityHint="Opens the chart and safety checks"
            accessibilityLabel={`${symbol}, ${formatPrice(t.priceUsd)}, ${spokenPct(t.change24hPct)} today${t.volume24hUsd != null ? `, ${formatUsd(t.volume24hUsd)} traded` : ''}`}
            accessibilityRole="button"
            className="flex-row items-center gap-3 px-4 py-3"
            key={t.address}
            onPress={() => router.push({ params: { mint: t.address }, pathname: '/league/token/[mint]' })}
            style={{ borderTopColor: BRAND.boardRule, borderTopWidth: i === 0 ? 0 : 1 }}
          >
            <TokenAvatar address={t.address} imageUrl={t.imageUrl} size={36} symbol={t.symbol} />
            <View className="flex-1">
              <Display color={BRAND.boardText} size={22}>
                {symbol}
              </Display>
              <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.boardDim }}>
                {`${formatPrice(t.priceUsd)}${t.volume24hUsd != null ? `, ${formatUsd(t.volume24hUsd)} traded` : ''}`}
              </Text>
            </View>
            {t.change24hPct != null ? (
              <Display color={up ? BRAND.boardUp : BRAND.boardDown} size={22}>
                {formatPct(t.change24hPct, Math.abs(t.change24hPct) >= 1000 ? 0 : 1)}
              </Display>
            ) : null}
          </Pressable>
        )
      })}
    </Table>
  )
}

function Pulse() {
  const { token } = useRequiredSession()
  const router = useRouter()
  const q = useQuery({
    queryFn: () => apiFetch<{ tokens: PulseToken[]; trending?: TrendingToken[] }>('/league/pulse', { token }),
    queryKey: ['pulse', token],
  })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <ScrollView
      contentContainerClassName="gap-4 pb-8 pt-4"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      {q.data.tokens.length === 0 ? (
        <>
          <TrendingTable tokens={q.data.trending ?? []} />
          <EmptyState
            body="Seeker picks show here once three or more verified Seeker owners trade the same token."
            compact
            icon="radio-outline"
            title="No Seeker signal yet"
          />
        </>
      ) : (
        <Table caption="Last 24 hours" title="What Seekers are trading">
          {q.data.tokens.map((t, i) => {
            const total = t.buyers + t.sellers || 1
            return (
              <Pressable
                accessibilityLabel={`${displaySymbol(t.symbol) ?? t.address.slice(0, 4)}, ${formatPrice(t.priceUsd)}, ${t.buyers} bought, ${t.sellers} sold`}
                accessibilityRole="button"
                className="gap-2 px-4 py-3"
                key={t.address}
                onPress={() => router.push({ params: { mint: t.address }, pathname: '/league/token/[mint]' })}
                style={{ borderTopColor: BRAND.boardRule, borderTopWidth: i === 0 ? 0 : 1 }}
              >
                <View className="flex-row items-center gap-3">
                  <TokenAvatar address={t.address} imageUrl={t.imageUrl} size={36} symbol={t.symbol} />
                  <View className="flex-1">
                    <Display color={BRAND.boardText} size={22}>
                      {displaySymbol(t.symbol) ?? t.address.slice(0, 4)}
                    </Display>
                    <Text className="text-xs" style={{ color: BRAND.boardDim }}>
                      {formatPrice(t.priceUsd)}
                    </Text>
                  </View>
                  <Text className="text-sm" style={{ color: BRAND.boardUp }}>{`${t.buyers} bought`}</Text>
                  <Text className="text-sm" style={{ color: BRAND.boardDown }}>{`${t.sellers} sold`}</Text>
                </View>
                <View
                  className="h-1.5 flex-row overflow-hidden rounded-full"
                  style={{ backgroundColor: BRAND.boardRule }}
                >
                  <View style={{ backgroundColor: BRAND.boardUp, flex: t.buyers / total }} />
                  <View style={{ backgroundColor: BRAND.boardDown, flex: t.sellers / total }} />
                </View>
              </Pressable>
            )
          })}
        </Table>
      )}
      {q.data.tokens.length > 0 ? <TrendingTable tokens={q.data.trending ?? []} /> : null}
      <Text className="px-4 text-xs leading-5" style={{ color: BRAND.graphite }}>
        Seeker picks count verified Seeker owners who bought and sold in the last 24 hours: people, never amounts, and
        only once three or more traded a token. Trending covers every Solana pool, from CoinGecko&apos;s on-chain data.
      </Text>
      <DataByCoinGecko />
    </ScrollView>
  )
}

export type { RankRules }

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five']

/** First letter upper-cased, for a rule used to start a sentence. */
function capitalize(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** What's left before you rank, big then small: "$50 to go", or the spread once the stake is in. */
function toRank(r: CrewLeagueRow, rules: RankRules = { minStakeUsd: 50, minTokens: 2 }): [string, string] {
  const left = rules.minStakeUsd - (r.boughtUsd ?? 0)
  if (left > 0) return [`$${Math.ceil(left)} to go`, 'to get ranked']
  return rules.minTokens > 1
    ? ['More tokens', `ranking needs ${rules.minTokens} or more`]
    : ['Almost there', 'to get ranked']
}

/** The ranking rule as the server scores it, e.g. "put $50 or more into two or more tokens". */
export function rankRule(rules: RankRules = { minStakeUsd: 50, minTokens: 2 }) {
  const n = COUNT_WORDS[rules.minTokens] ?? String(rules.minTokens)
  return `put $${rules.minStakeUsd} or more into ${n} or more ${rules.minTokens === 1 ? 'token' : 'tokens'}`
}
