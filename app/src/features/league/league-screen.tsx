import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { CrewLeagueRow, PulseToken, SeekerLeagueRow } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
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
import { formatPct, formatPrice, formatUsd, shortAddress, spokenPct } from '@/features/ui/format'

type Tab = 'crew' | 'seekers' | 'pulse'

export function LeagueScreen() {
  const [tab, setTab] = useState<Tab>('crew')
  return (
    <View className="flex-1">
      <View className="px-4 pb-3">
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

function Table({ children }: { children: ReactNode }) {
  return (
    <View
      className="mx-4 rounded-2xl"
      style={{ backgroundColor: BRAND.stock, borderColor: BRAND.rule, borderWidth: 1 }}
    >
      {children}
    </View>
  )
}

function CrewTable() {
  const { token, athlete } = useRequiredSession()
  const { active, crews, setActive } = useActiveCrew()
  const openAthlete = useOpenAthlete()
  const q = useQuery({
    enabled: !!active,
    queryFn: () =>
      apiFetch<{ weekStart: number; weekEnd: number; rows: CrewLeagueRow[] }>(`/crews/${active!.id}/league`, { token }),
    queryKey: ['crew-league', active?.id, token],
  })
  if (crews.isLoading || q.isLoading) return <Loading label="Scoring the week…" />
  if (!active)
    return <EmptyState body="Join or start a crew to get a weekly table." icon="trophy-outline" title="No crew yet" />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />

  const nameOf = (r: CrewLeagueRow) => (r.athlete.wallet === athlete.wallet ? 'You' : r.athlete.name)
  const ranked = q.data.rows.filter((r) => r.ranked)
  const podium = ranked.length >= 3 ? ranked.slice(0, 3) : []
  const rest = q.data.rows.filter((r) => !podium.includes(r))

  return (
    <ScrollView
      contentContainerClassName="gap-5 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <CrewPicker activeId={active.id} crews={crews.data ?? []} onChange={setActive} />
      <View className="gap-1 px-4">
        <Display size={26}>{`Week of ${weekLabel(q.data.weekStart, q.data.weekEnd)}`}</Display>
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          Ranked by return on what each athlete put in this week. Put $50 or more into two or more tokens to rank; thin
          coins count at cost. Resets Monday, UTC.
        </Text>
      </View>

      {podium.length ? (
        <View className="flex-row items-end gap-2 px-4">
          {[podium[1]!, podium[0]!, podium[2]!].map((r) => (
            <PodiumStep
              key={r.athlete.wallet}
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
        <Table>
          {rest.map((r, i) => (
            <TableRow
              first={i === 0}
              key={r.athlete.wallet}
              name={nameOf(r)}
              onPress={() => openAthlete(r.athlete.wallet)}
              rank={r.rank}
              rightLabel={
                r.ranked
                  ? `${spokenPct(r.roiPct)} this week${r.pnlUsd != null ? `, ${formatUsd(r.pnlUsd, { signed: true })}` : ''}`
                  : 'not ranked yet'
              }
              right={
                <View className="items-end">
                  <Display color={roiColor(r.ranked ? r.roiPct : null)} size={24}>
                    {r.ranked ? formatPct(r.roiPct) : '—'}
                  </Display>
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    {!r.ranked
                      ? 'not ranked'
                      : r.pnlUsd != null
                        ? formatUsd(r.pnlUsd, { signed: true })
                        : 'amounts hidden'}
                  </Text>
                </View>
              }
              subtitle={[
                `${r.trades} trades`,
                r.winRate != null ? `${Math.round(r.winRate * 100)}% green` : 'no positions',
                r.best ? `best ${formatPct(r.best.returnPct, 0)}` : null,
              ]
                .filter(Boolean)
                .join(', ')}
              verified={r.athlete.verified}
              wallet={r.athlete.wallet}
            />
          ))}
        </Table>
      ) : null}
      <DataByCoinGecko />
    </ScrollView>
  )
}

/** The top three stand on a podium: first in the middle and tallest. */
function PodiumStep({
  place,
  wallet,
  name,
  verified,
  roi,
  onPress,
}: {
  place: number
  wallet: string
  name: string | null
  verified: boolean
  roi: number
  onPress: () => void
}) {
  const first = place === 1
  const height = first ? 104 : place === 2 ? 76 : 56
  return (
    <Pressable accessibilityRole="button" className="flex-1 items-center gap-2" onPress={onPress}>
      <AthleteAvatar name={name} size={first ? 64 : 52} verified={verified} wallet={wallet} />
      <Text className="text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
        {name ?? `${wallet.slice(0, 4)}…`}
      </Text>
      <Display color={roiColor(roi)} size={first ? 26 : 22}>
        {formatPct(roi)}
      </Display>
      <View
        className="w-full items-center pt-2"
        style={{
          backgroundColor: first ? BRAND.accent : BRAND.stock,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          borderColor: first ? BRAND.accent : BRAND.rule,
          borderWidth: 1,
          height,
        }}
      >
        <Display color={first ? BRAND.onAccent : BRAND.graphite} size={first ? 44 : 36} weight="black">
          {place}
        </Display>
      </View>
    </Pressable>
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
}: {
  rank: number | null
  wallet: string
  name: string | null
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
      className="flex-row items-center gap-3 px-4 py-3"
      disabled={!onPress}
      onPress={onPress}
      style={{ borderTopColor: BRAND.rule, borderTopWidth: first ? 0 : 1 }}
    >
      <Display color={rank === 1 ? BRAND.accent : BRAND.graphite} size={26} style={{ textAlign: 'center', width: 28 }}>
        {rank ?? '–'}
      </Display>
      <AthleteAvatar name={name} size={36} wallet={wallet} />
      <View className="flex-1 gap-0.5">
        <AthleteName name={name} verified={verified} wallet={wallet} />
        <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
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
      apiFetch<{ weekStart: number; weekEnd: number; athletes: number; rows: SeekerLeagueRow[] }>('/league/seekers', {
        token,
      }),
    queryKey: ['seeker-league', token],
  })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <ScrollView
      contentContainerClassName="gap-4 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <View className="gap-1 px-4">
        <Display size={26}>One Seeker, one athlete</Display>
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          {`Only wallets holding a Seeker Genesis Token can rank, so nobody enters twice. ${q.data.athletes} verified ${q.data.athletes === 1 ? 'athlete' : 'athletes'} so far.`}
        </Text>
        {!athlete.verified ? (
          <Text className="pt-1 text-sm" style={{ color: BRAND.warn }}>
            You are signed in as a guest. Sign in on a Seeker to compete.
          </Text>
        ) : null}
      </View>
      {q.data.rows.length === 0 ? (
        <EmptyState
          body="Nobody has ranked yet this week. Put $50 or more into two or more tokens to get on the board."
          icon="trophy-outline"
          title="The board is open"
        />
      ) : (
        <Table>
          {q.data.rows.map((r, i) => (
            <TableRow
              first={i === 0}
              key={r.wallet}
              name={r.isYou ? 'You' : r.name}
              onPress={() => openAthlete(r.wallet)}
              rank={r.rank}
              right={
                <Display color={roiColor(r.roiPct)} size={24}>
                  {formatPct(r.roiPct)}
                </Display>
              }
              rightLabel={`${spokenPct(r.roiPct)} this week`}
              subtitle={`${r.trades} trades${r.winRate != null ? `, ${Math.round(r.winRate * 100)}% green` : ''}`}
              verified
              wallet={r.wallet}
            />
          ))}
        </Table>
      )}
      <DataByCoinGecko />
    </ScrollView>
  )
}

function Pulse() {
  const { token } = useRequiredSession()
  const router = useRouter()
  const q = useQuery({
    queryFn: () => apiFetch<{ tokens: PulseToken[] }>('/league/pulse', { token }),
    queryKey: ['pulse', token],
  })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <ScrollView
      contentContainerClassName="gap-4 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <View className="gap-1 px-4">
        <Display size={26}>What Seekers are trading</Display>
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          Tokens verified Seeker owners bought and sold in the last 24 hours. Counts of people, never amounts.
        </Text>
      </View>
      {q.data.tokens.length === 0 ? (
        <EmptyState body="Pulse fills up as verified Seeker owners trade." icon="radio-outline" title="No signal yet" />
      ) : (
        <Table>
          {q.data.tokens.map((t, i) => {
            const total = t.buyers + t.sellers || 1
            return (
              <Pressable
                accessibilityLabel={`${t.symbol ?? t.address.slice(0, 4)}, ${formatPrice(t.priceUsd)}, ${t.buyers} bought, ${t.sellers} sold`}
                accessibilityRole="button"
                className="gap-2 px-4 py-3"
                key={t.address}
                onPress={() => router.push({ params: { mint: t.address }, pathname: '/league/token/[mint]' })}
                style={{ borderTopColor: BRAND.rule, borderTopWidth: i === 0 ? 0 : 1 }}
              >
                <View className="flex-row items-center gap-3">
                  <TokenAvatar address={t.address} imageUrl={t.imageUrl} size={36} symbol={t.symbol} />
                  <View className="flex-1">
                    <Display size={20}>{t.symbol ?? t.address.slice(0, 4)}</Display>
                    <Text className="text-xs" style={{ color: BRAND.graphite }}>
                      {formatPrice(t.priceUsd)}
                    </Text>
                  </View>
                  <Text className="text-sm" style={{ color: BRAND.up }}>{`${t.buyers} bought`}</Text>
                  <Text className="text-sm" style={{ color: BRAND.down }}>{`${t.sellers} sold`}</Text>
                </View>
                <View className="h-1.5 flex-row overflow-hidden rounded-full" style={{ backgroundColor: BRAND.rule }}>
                  <View style={{ backgroundColor: BRAND.up, flex: t.buyers / total }} />
                  <View style={{ backgroundColor: BRAND.down, flex: t.sellers / total }} />
                </View>
              </Pressable>
            )
          })}
        </Table>
      )}
      <DataByCoinGecko />
    </ScrollView>
  )
}
