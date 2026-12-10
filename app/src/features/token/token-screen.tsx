import Ionicons from '@/features/ui/ionicons'
import { type InfiniteData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { type ReactNode, useEffect } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem, TokenSheet } from '@/features/api/api-types'
import { repriceFeed } from '@/features/feed/sync-price'
import { useRequiredSession } from '@/features/session/session-provider'
import { premiumVsEntryPct } from '@/features/token/impact'
import { PriceChart } from '@/features/token/price-chart'
import { chartToNow, safetyTally, tallyLabel, THIN_POOL_USD } from '@/features/token/safety'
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
import { displaySymbol, formatPrice, formatUsd, shortAddress, timeAgo } from '@/features/ui/format'

type FeedPages = InfiniteData<{ items: FeedItem[] }>

export function TokenScreen({
  mint,
  crewId,
  tailButton,
  following = false,
  selling = false,
}: {
  mint: string
  crewId?: string
  /**
   * Opened from a crewmate's trade, so the panel below tails it rather than plainly buying. A
   * function decides once the sheet (and its live price) is in, for the chase rule.
   */
  following?: boolean | ((sheet: TokenSheet) => boolean)
  tailButton?: (sheet: TokenSheet) => ReactNode
  /** Opened to sell (a trader you tailed got out): the checks read as before a sale. */
  selling?: boolean
}) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const q = useQuery({
    queryFn: () => apiFetch<TokenSheet>(`/token/${mint}${crewId ? `?crew=${crewId}` : ''}`, { token }),
    queryKey: ['token', mint, crewId, token],
    refetchInterval: 30_000,
  })

  // One "now" across screens: the feed's tickets for this token take the sheet's fresher price.
  const priceNow = q.data?.priceUsd
  useEffect(() => {
    if (priceNow == null) return
    queryClient.setQueriesData<FeedPages>({ queryKey: ['feed'] }, (d) => repriceFeed(d, mint, priceNow))
  }, [priceNow, mint, queryClient])

  if (q.isLoading) return <Loading />
  // Only a sheet that never loaded is an error page. A failed 30-second refresh keeps what's on
  // screen, the panel and any swap in progress included, and says the numbers may be stale.
  if (!q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const s = q.data
  // One "now" for the headline price, its move and the end of the line.
  const chart = chartToNow(s.chart, s.priceUsd, q.dataUpdatedAt)
  const first = chart[0]?.close
  const weekChange = first && s.priceUsd ? (s.priceUsd / first - 1) * 100 : null
  const lastBuy = s.entries.find((e) => e.side === 'buy')
  const premium = premiumVsEntryPct(s.priceUsd, lastBuy?.priceUsd)
  // The checks with a reading, and how many of those raised a flag; shown beside the heading.
  const checks = safetyTally(s)

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerClassName="gap-4 px-4 pb-10">
        {q.error ? (
          <Pressable
            accessibilityHint="Tries to refresh the sheet"
            accessibilityLiveRegion="polite"
            accessibilityRole="button"
            className="flex-row items-center gap-2 rounded-xl px-3 py-2"
            onPress={() => q.refetch()}
            style={{ backgroundColor: BRAND.warnSoft }}
          >
            <Ionicons color={BRAND.warn} name="cloud-offline-outline" size={16} />
            <Text className="flex-1 text-sm" style={{ color: BRAND.ink }}>
              {`Couldn't refresh. Prices are from ${timeAgo(q.dataUpdatedAt)}. Tap to retry.`}
            </Text>
          </Pressable>
        ) : null}
        <View className="flex-row items-center gap-3">
          <TokenAvatar address={s.address} imageUrl={s.imageUrl} size={48} symbol={s.symbol} />
          <View className="flex-1">
            <Display numberOfLines={1} size={40} weight="black">
              {displaySymbol(s.symbol) ?? shortAddress(mint)}
            </Display>
            <Text className="text-sm" numberOfLines={1} style={{ color: BRAND.graphite }}>
              {s.name ?? 'Unknown token'}
            </Text>
          </View>
        </View>

        <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, gap: 12, padding: 16 }}>
          <View className="flex-row items-end justify-between">
            <Display size={44} weight="black">
              {formatPrice(s.priceUsd)}
            </Display>
            <View className="items-end">
              <Move size={26} value={weekChange} />
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                {chartLabel(s.chartRange, chart)}
              </Text>
            </View>
          </View>
          <PriceChart chart={chart} entries={s.entries} />
          {chart.length > 1 ? (
            <View className="flex-row justify-between">
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                {timeAgo(chart[0]!.t, q.dataUpdatedAt)}
              </Text>
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                Now
              </Text>
            </View>
          ) : null}
          {s.entries.length ? (
            <View className="flex-row gap-4">
              <Legend color={BRAND.accent} filled label="Crew bought" />
              <Legend color={BRAND.accent} label="Crew sold" />
            </View>
          ) : null}
        </View>

        <SectionTitle
          right={
            checks.known ? (
              <Text className="pb-1 text-sm font-semibold" style={{ color: checks.flagged ? BRAND.warn : BRAND.up }}>
                {tallyLabel(checks)}
              </Text>
            ) : null
          }
        >
          {/* Selling (a trader you tailed got out) reads as a sale, tailed or not. */}
          {selling
            ? 'Before you sell'
            : (typeof following === 'function' ? following(s) : following)
              ? 'Before you tail'
              : 'Before you buy'}
        </SectionTitle>
        <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, overflow: 'hidden' }}>
          {lastBuy ? (
            <Row
              icon="person-outline"
              label={`${lastBuy.name ?? shortAddress(lastBuy.wallet)}'s last buy, ${timeAgo(lastBuy.at)}, at ${formatPrice(lastBuy.priceUsd)}`}
              info
              value={
                premium == null
                  ? '—'
                  : Math.abs(premium) < 0.5
                    ? 'Same price now'
                    : `Now ${Math.abs(premium).toFixed(premium >= 10 || premium <= -10 ? 0 : 1)}% ${premium > 0 ? 'higher' : 'lower'}`
              }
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
            value={authorityLabel(s.safety.mintAuthorityRevoked, s.safety.issuer)}
            warn={s.safety.mintAuthorityRevoked === false && !s.safety.issuer}
          />
          <Row
            icon="snow-outline"
            label="Freeze authority"
            value={authorityLabel(s.safety.freezeAuthorityRevoked, s.safety.issuer)}
            warn={s.safety.freezeAuthorityRevoked === false && !s.safety.issuer}
          />
          <Row
            icon="construct-outline"
            label="Token extensions that can move, block or tax tokens"
            value={extensionsLabel(s.safety.extensions, s.safety.issuerExtensions)}
            warn={!!s.safety.extensions?.length}
          />
          {s.safety.top10HolderPct != null ? (
            <Row
              icon="pie-chart-outline"
              label="Top 10 holders own, pools included"
              value={`${s.safety.top10HolderPct.toFixed(1)}%`}
              warn={s.safety.top10HolderPct > 50}
            />
          ) : null}
        </View>
        {s.safety.issuer ? (
          <Text className="text-sm" style={{ color: BRAND.graphite }}>
            A tokenized asset from {s.safety.issuer}. The issuer keeps mint and freeze control and compliance extensions
            to issue and redeem it, so those aren&apos;t counted as flags.
          </Text>
        ) : null}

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
  info,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  value: string
  warn?: boolean
  /** A plain fact, not a check: no pass or flag mark. */
  info?: boolean
}) {
  // No reading at all is neither a pass nor a warning.
  const unknown = value === '—'
  const tone = unknown || info ? BRAND.graphite : warn ? BRAND.warn : BRAND.up
  return (
    <View
      className="flex-row items-center gap-3 px-4 py-3"
      style={{ borderTopColor: BRAND.rule, borderTopWidth: 1, marginTop: -1 }}
    >
      <Ionicons color={BRAND.graphite} name={icon} size={18} />
      <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.ink }}>
        {label}
      </Text>
      <View
        style={{
          alignItems: 'center',
          borderColor: tone,
          borderRadius: 6,
          borderWidth: 1.5,
          flexDirection: 'row',
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 3,
        }}
      >
        {unknown || info ? null : <Ionicons color={tone} name={warn ? 'flag' : 'checkmark'} size={12} />}
        <Text className="text-xs font-bold" style={{ color: tone }}>
          {unknown ? 'No data' : value}
        </Text>
      </View>
    </View>
  )
}

/** "None", "2 found", "4, the issuer's controls", or both counts when an issuer's token has extras. */
function extensionsLabel(found: string[] | null | undefined, issuers: string[] | undefined) {
  if (found == null) return '—'
  const own = issuers?.length ?? 0
  if (!found.length) return own ? `${own}, the issuer's controls` : 'None'
  return own ? `${found.length} found, plus ${own} of the issuer's` : `${found.length} found`
}

function authorityLabel(revoked: boolean | null, issuer?: string | null) {
  if (revoked === false && issuer) return `Held by ${issuer}`
  return revoked == null ? '—' : revoked ? 'Revoked' : 'Active'
}

/** What the % change covers: the span the chart actually has, which is short for a young token. */
function chartLabel(range: TokenSheet['chartRange'], chart: TokenSheet['chart']) {
  if (range !== '24h') return '7 days'
  const hours = chart.length > 1 ? (chart[chart.length - 1]!.t - chart[0]!.t) / 3600_000 : 0
  if (hours >= 22) return '24 hours'
  // The same span the axis under the chart shows, so "34 min ago" never sits under "last 1 h".
  return hours < 1 ? `last ${Math.max(1, Math.round(hours * 60))} min` : `last ${Math.round(hours)} h`
}
