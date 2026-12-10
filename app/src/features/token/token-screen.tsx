import Ionicons from '@/features/ui/ionicons'
import { useQuery } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { TokenSheet } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'
import { premiumVsEntryPct } from '@/features/token/impact'
import { PriceChart } from '@/features/token/price-chart'
import { BRAND } from '@/features/ui/brand'
import {
  DataByCoinGecko,
  Display,
  ErrorState,
  Loading,
  Move,
  SectionTitle,
  TokenAvatar,
} from '@/features/ui/components'
import { formatPct, formatPrice, formatUsd, shortAddress, timeAgo } from '@/features/ui/format'

/** Below this much liquidity even a small tail moves the price, and exits get hard. */
const THIN_POOL_USD = 50_000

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
  const premium = premiumVsEntryPct(s.priceUsd, lastBuy?.priceUsd)

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerClassName="gap-4 px-4 pb-10">
        <View className="flex-row items-center gap-3">
          <TokenAvatar address={s.address} imageUrl={s.imageUrl} size={52} symbol={s.symbol} />
          <View className="flex-1">
            <Display numberOfLines={1} size={32}>
              {s.symbol ?? shortAddress(mint)}
            </Display>
            <Text className="text-sm" numberOfLines={1} style={{ color: BRAND.graphite }}>
              {s.name ?? 'Unknown token'}
            </Text>
          </View>
        </View>
        <View className="flex-row items-end justify-between">
          <Display size={44} weight="black">
            {formatPrice(s.priceUsd)}
          </Display>
          <View className="items-end">
            <Move size={24} value={weekChange} />
            <Text className="text-xs" style={{ color: BRAND.graphite }}>
              {chartLabel(s)}
            </Text>
          </View>
        </View>

        <PriceChart chart={s.chart} entries={s.entries} />
        {s.entries.length ? (
          <View className="flex-row gap-4">
            <Legend color={BRAND.accent} filled label="Crew bought" />
            <Legend color={BRAND.accent} label="Crew sold" />
          </View>
        ) : null}

        <SectionTitle>Before you tail</SectionTitle>
        <View
          className="overflow-hidden rounded-2xl"
          style={{ backgroundColor: BRAND.stock, borderColor: BRAND.rule, borderWidth: 1 }}
        >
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
            label={s.pool ? `Liquidity in the deepest pool, ${s.pool.name}` : 'No active pool found'}
            value={s.pool ? formatUsd(s.pool.reserveUsd) : '—'}
            warn={!s.pool || s.pool.reserveUsd < THIN_POOL_USD}
          />
          <Row
            icon="bug-outline"
            label="Honeypot check (can you sell it back?)"
            value={s.safety.honeypot === 'yes' ? 'Flagged' : s.safety.honeypot === 'no' ? 'Passed' : '—'}
            warn={s.safety.honeypot === 'yes'}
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
            value={authorityLabel(s.safety.mintAuthorityRevoked)}
            warn={s.safety.mintAuthorityRevoked === false}
          />
          <Row
            icon="snow-outline"
            label="Freeze authority"
            value={authorityLabel(s.safety.freezeAuthorityRevoked)}
            warn={s.safety.freezeAuthorityRevoked === false}
          />
          {s.safety.top10HolderPct != null ? (
            <Row
              icon="pie-chart-outline"
              label="Top 10 holders own"
              value={`${s.safety.top10HolderPct.toFixed(1)}%`}
              warn={s.safety.top10HolderPct > 50}
            />
          ) : null}
        </View>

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
      <Text className="text-xs" style={{ color: BRAND.graphite }}>
        {label}
      </Text>
    </View>
  )
}

/** One pre-flight check: a pass/warn mark, what was checked, and the reading. */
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
  // No reading at all is neither a pass nor a warning.
  const tone = value === '—' ? BRAND.graphite : warn ? BRAND.warn : BRAND.up
  const wash = value === '—' ? BRAND.rule : warn ? 'rgba(255, 159, 67, 0.14)' : 'rgba(43, 217, 139, 0.12)'
  return (
    <View
      className="flex-row items-center gap-3 px-4 py-3"
      style={{ borderTopColor: BRAND.rule, borderTopWidth: 1, marginTop: -1 }}
    >
      <View className="h-8 w-8 items-center justify-center rounded-full" style={{ backgroundColor: wash }}>
        <Ionicons color={tone} name={icon} size={16} />
      </View>
      <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.ink }}>
        {label}
      </Text>
      <Text className="text-sm font-semibold" style={{ color: warn && value !== '—' ? BRAND.warn : BRAND.ink }}>
        {value}
      </Text>
    </View>
  )
}

/** What the % change covers: 7 days, 24 hours, or since launch for a token younger than a day. */
function authorityLabel(revoked: boolean | null) {
  return revoked == null ? '—' : revoked ? 'Revoked' : 'Active'
}

function chartLabel(s: TokenSheet) {
  if (s.chartRange !== '24h') return '7 days'
  const span = s.chart.length > 1 ? s.chart[s.chart.length - 1]!.t - s.chart[0]!.t : 0
  return span < 22 * 3600_000 ? 'since launch' : '24 hours'
}
