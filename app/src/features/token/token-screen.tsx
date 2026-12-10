import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { TokenSheet } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'
import { estimateImpactPct, premiumVsEntryPct } from '@/features/token/impact'
import { PriceChart } from '@/features/token/price-chart'
import { BRAND } from '@/features/ui/brand'
import { Card, ChangeText, DataByCoinGecko, ErrorState, Loading, TokenAvatar } from '@/features/ui/components'
import { formatPct, formatPrice, formatUsd, shortAddress, timeAgo } from '@/features/ui/format'

const SAMPLE_TAIL_USD = 25

export function TokenScreen({
  mint,
  crewId,
  tailButton,
}: {
  mint: string
  crewId?: string
  tailButton?: (sheet: TokenSheet) => ReactNode
}) {
  const { token } = useRequiredSession()
  const q = useQuery({
    queryFn: () => apiFetch<TokenSheet>(`/token/${mint}${crewId ? `?crew=${crewId}` : ''}`, { token }),
    queryKey: ['token', mint, crewId, token],
    refetchInterval: 30_000,
  })

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const s = q.data
  const first = s.chart[0]?.close
  const weekChange = first && s.priceUsd ? (s.priceUsd / first - 1) * 100 : null
  const lastBuy = s.entries.find((e) => e.side === 'buy')
  const impact = estimateImpactPct(SAMPLE_TAIL_USD, s.pool?.reserveUsd)
  const premium = premiumVsEntryPct(s.priceUsd, lastBuy?.priceUsd)

  return (
    <>
      <Stack.Screen options={{ title: s.symbol ?? shortAddress(mint) }} />
      <ScrollView contentContainerClassName="gap-4 px-4 pb-8">
        <View className="flex-row items-center gap-3">
          <TokenAvatar imageUrl={s.imageUrl} size={52} symbol={s.symbol} />
          <View className="flex-1">
            <Text className="text-sm text-neutral-400" numberOfLines={1}>
              {s.name ?? 'Unknown token'}
            </Text>
            <Text className="text-3xl font-black text-white">{formatPrice(s.priceUsd)}</Text>
          </View>
          <View className="items-end">
            <ChangeText className="text-lg" value={weekChange} />
            <Text className="text-xs text-neutral-500">{chartLabel(s)}</Text>
          </View>
        </View>

        <PriceChart chart={s.chart} entries={s.entries} />
        {s.entries.length ? (
          <View className="flex-row gap-4">
            <Legend color={BRAND.accent} filled label="Crew bought" />
            <Legend color={BRAND.accent} label="Crew sold" />
          </View>
        ) : null}

        <Card className="gap-3">
          <Text className="text-base font-bold text-white">Before you tail</Text>
          {lastBuy ? (
            <Row
              icon="person-outline"
              label={`${lastBuy.name ?? shortAddress(lastBuy.wallet)} got in ${timeAgo(lastBuy.at)} at ${formatPrice(lastBuy.priceUsd)}`}
              value={premium != null ? `${formatPct(premium)} now` : '—'}
              warn={premium != null && premium > 20}
            />
          ) : null}
          <Row
            icon="water-outline"
            label={
              s.pool ? `Deepest pool ${s.pool.name}: ${formatUsd(s.pool.reserveUsd)} liquidity` : 'No active pool found'
            }
            value={impact != null ? `~${impact.toFixed(2)}% for ${formatUsd(SAMPLE_TAIL_USD)}` : '—'}
            warn={impact == null || impact > 2}
          />
          <Row
            icon="ribbon-outline"
            label="GeckoTerminal trust score"
            value={s.safety.gtScore != null ? `${Math.round(s.safety.gtScore)}/100` : '—'}
            warn={(s.safety.gtScore ?? 0) < 50}
          />
          <Row
            icon="key-outline"
            label="Mint authority"
            value={s.safety.mintAuthorityRevoked ? 'Revoked' : 'Active'}
            warn={!s.safety.mintAuthorityRevoked}
          />
          <Row
            icon="snow-outline"
            label="Freeze authority"
            value={s.safety.freezeAuthorityRevoked ? 'Revoked' : 'Active'}
            warn={!s.safety.freezeAuthorityRevoked}
          />
          <Row
            icon="pie-chart-outline"
            label="Top 10 holders own"
            value={s.safety.top10HolderPct != null ? `${s.safety.top10HolderPct.toFixed(1)}%` : '—'}
            warn={(s.safety.top10HolderPct ?? 0) > 50}
          />
        </Card>

        {tailButton?.(s)}
        <DataByCoinGecko />
      </ScrollView>
    </>
  )
}

function Legend({ color, label, filled }: { color: string; label: string; filled?: boolean }) {
  return (
    <View className="flex-row items-center gap-2">
      <View
        style={{
          backgroundColor: filled ? color : 'transparent',
          borderColor: color,
          borderRadius: 6,
          borderWidth: 2,
          height: 12,
          width: 12,
        }}
      />
      <Text className="text-xs text-neutral-400">{label}</Text>
    </View>
  )
}

function Row({
  icon,
  label,
  value,
  warn,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  value: string
  warn?: boolean
}) {
  return (
    <View className="flex-row items-center gap-3">
      <Ionicons color={BRAND.muted} name={icon} size={18} />
      <Text className="flex-1 text-sm text-neutral-300">{label}</Text>
      <Text className="text-sm font-semibold" style={{ color: warn ? '#FBBF24' : '#fff' }}>
        {value}
      </Text>
    </View>
  )
}

/** What the % change covers: 7 days, 24 hours, or since launch for a token younger than a day. */
function chartLabel(s: TokenSheet) {
  if (s.chartRange !== '24h') return '7 days'
  const span = s.chart.length > 1 ? s.chart[s.chart.length - 1]!.t - s.chart[0]!.t : 0
  return span < 22 * 3600_000 ? 'since launch' : '24 hours'
}
