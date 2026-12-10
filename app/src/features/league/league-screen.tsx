import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { RefreshControl, ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { CrewLeagueRow, PulseToken, SeekerLeagueRow } from '@/features/api/api-types'
import { CrewPicker } from '@/features/crews/crew-picker'
import { useActiveCrew } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
  AthleteName,
  Card,
  ChangeText,
  DataByCoinGecko,
  EmptyState,
  ErrorState,
  Loading,
  Pill,
  TokenAvatar,
} from '@/features/ui/components'
import { formatPct, formatPrice, formatUsd } from '@/features/ui/format'

type Tab = 'crew' | 'seekers' | 'pulse'

export function LeagueScreen() {
  const [tab, setTab] = useState<Tab>('crew')
  return (
    <View className="flex-1">
      <View className="flex-row gap-2 px-4 pb-3">
        <Pill active={tab === 'crew'} label="Crew" onPress={() => setTab('crew')} />
        <Pill active={tab === 'seekers'} label="Seeker League" onPress={() => setTab('seekers')} />
        <Pill active={tab === 'pulse'} label="Pulse" onPress={() => setTab('pulse')} />
      </View>
      {tab === 'crew' ? <CrewTable /> : tab === 'seekers' ? <SeekerLeague /> : <Pulse />}
    </View>
  )
}

function weekLabel(start: number, end: number) {
  const f = (t: number) => new Date(t).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${f(start)} – ${f(end - 1)} (UTC)`
}

function CrewTable() {
  const { token, athlete } = useRequiredSession()
  const { active, crews, setActive } = useActiveCrew()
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

  return (
    <ScrollView
      contentContainerClassName="gap-3 px-4 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <CrewPicker activeId={active.id} crews={crews.data ?? []} onChange={setActive} />
      <Text className="text-xs text-neutral-500">
        {weekLabel(q.data.weekStart, q.data.weekEnd)} · return on money put in this week · min $20 to rank
      </Text>
      {q.data.rows.map((r) => (
        <Card className="flex-row items-center gap-3" key={r.athlete.wallet}>
          <Text className="w-8 text-xl font-black" style={{ color: r.rank === 1 ? BRAND.accent : '#fff' }}>
            {r.rank ?? '–'}
          </Text>
          <View className="flex-1 gap-1">
            <AthleteName
              name={r.athlete.wallet === athlete.wallet ? 'You' : r.athlete.name}
              verified={r.athlete.verified}
              wallet={r.athlete.wallet}
            />
            <Text className="text-xs text-neutral-400">
              {r.trades} trades · {r.winRate != null ? `${Math.round(r.winRate * 100)}% green` : 'no positions'}
              {r.best ? ` · best ${formatPct(r.best.returnPct, 0)}` : ''}
            </Text>
          </View>
          <View className="items-end">
            <ChangeText className="text-lg" value={r.ranked ? r.roiPct : null} />
            <Text className="text-xs text-neutral-500">
              {r.ranked ? formatUsd(r.pnlUsd, { signed: true }) : 'unranked'}
            </Text>
          </View>
        </Card>
      ))}
      <DataByCoinGecko />
    </ScrollView>
  )
}

function SeekerLeague() {
  const { token, athlete } = useRequiredSession()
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
      contentContainerClassName="gap-3 px-4 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <Card className="gap-1">
        <Text className="text-base font-bold text-white">One Seeker, one athlete</Text>
        <Text className="text-sm text-neutral-400">
          Only wallets holding a Seeker Genesis Token can rank here, so nobody can enter with a side wallet.{' '}
          {q.data.athletes} verified athletes so far.
        </Text>
        {!athlete.verified ? (
          <Text className="pt-1 text-sm" style={{ color: '#FBBF24' }}>
            You are a guest: sign in from a Seeker to join.
          </Text>
        ) : null}
      </Card>
      {q.data.rows.length === 0 ? (
        <EmptyState
          body="Nobody has ranked yet this week. Make a trade of $20 or more to get on the board."
          icon="trophy-outline"
          title="The board is open"
        />
      ) : (
        q.data.rows.map((r) => (
          <Card className="flex-row items-center gap-3" key={r.wallet}>
            <Text className="w-10 text-xl font-black text-white">{r.rank}</Text>
            <View className="flex-1">
              <AthleteName name={r.isYou ? 'You' : r.name} verified wallet={r.wallet} />
              <Text className="text-xs text-neutral-400">{r.trades} trades</Text>
            </View>
            <ChangeText className="text-lg" value={r.roiPct} />
          </Card>
        ))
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
      contentContainerClassName="gap-3 px-4 pb-8"
      refreshControl={
        <RefreshControl onRefresh={() => void q.refetch()} refreshing={q.isRefetching} tintColor={BRAND.accent} />
      }
    >
      <Text className="text-sm text-neutral-400">
        What verified Seeker owners bought and sold in the last 24 hours. Counts of people, never amounts.
      </Text>
      {q.data.tokens.length === 0 ? (
        <EmptyState body="Pulse fills up as verified Seeker owners trade." icon="radio-outline" title="No signal yet" />
      ) : (
        q.data.tokens.map((t) => (
          <Card key={t.address}>
            <View className="flex-row items-center gap-3">
              <TokenAvatar imageUrl={t.imageUrl} symbol={t.symbol} />
              <View className="flex-1">
                <Text
                  className="text-base font-bold text-white"
                  onPress={() => router.navigate({ params: { mint: t.address }, pathname: '/token/[mint]' })}
                >
                  {t.symbol ?? t.address.slice(0, 4)}
                </Text>
                <Text className="text-xs text-neutral-400">{formatPrice(t.priceUsd)}</Text>
              </View>
              <View className="items-end">
                <Text className="font-semibold" style={{ color: BRAND.up }}>{`${t.buyers} bought`}</Text>
                <Text className="text-xs" style={{ color: BRAND.down }}>{`${t.sellers} sold`}</Text>
              </View>
            </View>
          </Card>
        ))
      )}
      <DataByCoinGecko />
    </ScrollView>
  )
}
