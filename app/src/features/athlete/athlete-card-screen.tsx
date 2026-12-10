import { useQuery } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { AthleteCard } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
  AthleteAvatar,
  DataByCoinGecko,
  Display,
  EmptyState,
  ErrorState,
  Loading,
  Move,
  SectionTitle,
  TokenAvatar,
} from '@/features/ui/components'
import { formatUsd, shortAddress } from '@/features/ui/format'

function pnlColor(v: number | null) {
  return v == null || Math.abs(v) < 0.005 ? BRAND.ink : v > 0 ? BRAND.up : BRAND.down
}

/** An athlete's profile: lifetime PnL and holdings from CoinGecko's wallet endpoints. */
export function AthleteCardView({ wallet, footer }: { wallet: string; footer?: ReactNode }) {
  const { token, athlete } = useRequiredSession()
  const q = useQuery({
    queryFn: () => apiFetch<AthleteCard>(`/athletes/${wallet}`, { token }),
    queryKey: ['athlete', wallet, token],
  })
  const isYou = wallet === athlete.wallet

  // Keep the footer (Settings, Sign out on the Me tab) reachable even when the card can't load.
  if (q.isLoading || q.error || !q.data)
    return (
      <ScrollView contentContainerClassName="gap-5 px-4 pb-10">
        {q.isLoading ? (
          <Loading label="Reading lifetime PnL from CoinGecko…" />
        ) : (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        )}
        {footer}
      </ScrollView>
    )
  const a = q.data
  const total = a.realizedPnlUsd != null && a.unrealizedPnlUsd != null ? a.realizedPnlUsd + a.unrealizedPnlUsd : null
  const subtitle = a.name ? shortAddress(a.wallet) : isYou ? 'Your wallet' : 'Solana wallet'
  // Only two statuses mean something to a viewer: a verified Seeker, or you browsing as a guest.
  const chip = a.verified ? 'Seeker verified' : isYou ? 'Guest' : null
  const quiet = a.tokensTraded === 0 && a.holdings.length === 0

  return (
    <>
      {!isYou ? <Stack.Screen options={{ title: '' }} /> : null}
      <ScrollView contentContainerClassName="gap-5 px-4 pb-10">
        <View className="flex-row items-center gap-4">
          <AthleteAvatar name={a.name} size={76} verified={a.verified} wallet={a.wallet} />
          <View className="flex-1 gap-1">
            <Display numberOfLines={1} size={34}>
              {a.name ?? shortAddress(a.wallet)}
            </Display>
            <Text className="text-sm" selectable style={{ color: BRAND.graphite }}>
              {subtitle}
            </Text>
            {chip ? (
              <View className="flex-row pt-1">
                <View
                  className="rounded-full px-3 py-1"
                  style={{
                    backgroundColor: a.verified ? BRAND.accentSoft : 'transparent',
                    borderColor: a.verified ? 'transparent' : BRAND.rule,
                    borderWidth: 1,
                  }}
                >
                  <Text className="text-xs font-semibold" style={{ color: a.verified ? BRAND.accent : BRAND.graphite }}>
                    {chip}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        </View>

        {quiet || (total == null && a.holdingsUsd == null) ? null : (
          <View
            className="flex-row rounded-2xl py-4"
            style={{ backgroundColor: BRAND.stock, borderColor: BRAND.rule, borderWidth: 1 }}
          >
            <Stat color={pnlColor(total)} label="Lifetime PnL" value={formatUsd(total, { signed: true })} />
            <Stat
              color={pnlColor(a.realizedPnlUsd)}
              divider
              label="Realized"
              value={formatUsd(a.realizedPnlUsd, { signed: true })}
            />
            <Stat divider label="Holdings" value={formatUsd(a.holdingsUsd)} />
          </View>
        )}

        {quiet ? (
          <EmptyState
            body={
              isYou
                ? 'Swaps from this wallet show up here, and in your crews, once CoinGecko sees them on chain.'
                : 'This wallet has no Solana swaps CoinGecko can see yet.'
            }
            icon="footsteps-outline"
            title="No trades yet"
          />
        ) : (
          <Text className="-mt-2 text-xs" style={{ color: BRAND.graphite }}>
            {`${a.tokensTraded} ${a.tokensTraded === 1 ? 'token' : 'tokens'} traded on Solana`}
          </Text>
        )}

        {a.topTokens.length ? (
          <View className="gap-3">
            <SectionTitle>Best and worst calls</SectionTitle>
            <Rows>
              {a.topTokens.map((t, i) => {
                // Realized plus paper PnL: a position still held is not a $0 call.
                const pnl =
                  t.realizedPnlUsd == null && t.unrealizedPnlUsd == null
                    ? null
                    : (t.realizedPnlUsd ?? 0) + (t.unrealizedPnlUsd ?? 0)
                return (
                  <Row
                    first={i === 0}
                    key={t.address}
                    left={<TokenAvatar address={t.address} imageUrl={null} size={36} symbol={t.symbol} />}
                    right={
                      pnl == null && t.returnPct != null ? (
                        <Move size={20} value={t.returnPct} />
                      ) : (
                        <Display color={pnlColor(pnl)} size={22}>
                          {formatUsd(pnl, { signed: true })}
                        </Display>
                      )
                    }
                    subtitle={t.boughtUsd ? `${formatUsd(t.boughtUsd)} in` : t.name}
                    title={t.symbol}
                  />
                )
              })}
            </Rows>
          </View>
        ) : null}

        {a.holdings.length ? (
          <View className="gap-3">
            <SectionTitle>Holding now</SectionTitle>
            <Rows>
              {a.holdings.map((h, i) => (
                <Row
                  first={i === 0}
                  key={h.address}
                  left={<TokenAvatar address={h.address} imageUrl={null} size={36} symbol={h.symbol} />}
                  right={<Move size={20} value={h.change24hPct} />}
                  subtitle={h.valueUsd != null ? `${formatUsd(h.valueUsd)}, 24h change` : '24h change'}
                  title={h.symbol}
                />
              ))}
            </Rows>
          </View>
        ) : null}
        {quiet ? null : <DataByCoinGecko />}
        {footer}
      </ScrollView>
    </>
  )
}

function Stat({
  label,
  value,
  color = BRAND.ink,
  divider,
}: {
  label: string
  value: string
  color?: string
  divider?: boolean
}) {
  return (
    <View
      className="flex-1 items-center gap-1 px-2"
      style={{ borderLeftColor: BRAND.rule, borderLeftWidth: divider ? 1 : 0 }}
    >
      <Display color={color} numberOfLines={1} size={26}>
        {value}
      </Display>
      <Text className="text-xs" style={{ color: BRAND.graphite }}>
        {label}
      </Text>
    </View>
  )
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <View className="rounded-2xl" style={{ backgroundColor: BRAND.stock, borderColor: BRAND.rule, borderWidth: 1 }}>
      {children}
    </View>
  )
}

function Row({
  left,
  title,
  subtitle,
  right,
  first,
}: {
  left: ReactNode
  title: string
  subtitle: string
  right: ReactNode
  first: boolean
}) {
  return (
    <View
      className="flex-row items-center gap-3 px-4 py-3"
      style={{ borderTopColor: BRAND.rule, borderTopWidth: first ? 0 : 1 }}
    >
      {left}
      <View className="flex-1 gap-0.5">
        <Display numberOfLines={1} size={20}>
          {title}
        </Display>
        <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
          {subtitle}
        </Text>
      </View>
      {right}
    </View>
  )
}
