import { useQuery } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { AthleteCard } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import {
  AthleteName,
  Card,
  ChangeText,
  DataByCoinGecko,
  ErrorState,
  Loading,
  TokenAvatar,
} from '@/features/ui/components'
import { formatUsd, shortAddress } from '@/features/ui/format'

/** Lifetime PnL and holdings from CoinGecko's wallet endpoints. */
export function AthleteCardView({ wallet, header }: { wallet: string; header?: ReactNode }) {
  const { token, athlete } = useRequiredSession()
  const q = useQuery({
    queryFn: () => apiFetch<AthleteCard>(`/athletes/${wallet}`, { token }),
    queryKey: ['athlete', wallet, token],
  })
  const isYou = wallet === athlete.wallet

  if (q.isLoading) return <Loading label="Reading lifetime PnL from CoinGecko…" />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const a = q.data
  const total = a.realizedPnlUsd != null && a.unrealizedPnlUsd != null ? a.realizedPnlUsd + a.unrealizedPnlUsd : null

  return (
    <>
      {!isYou ? <Stack.Screen options={{ title: a.name ?? shortAddress(a.wallet) }} /> : null}
      <ScrollView contentContainerClassName="gap-4 px-4 pb-8">
        {header}
        <Card className="gap-4">
          <View className="flex-row items-center justify-between">
            <AthleteName
              className="text-xl"
              name={isYou ? (a.name ?? 'You') : a.name}
              verified={a.verified}
              wallet={a.wallet}
            />
            <Text className="text-xs font-semibold" style={{ color: a.verified ? BRAND.accent : BRAND.muted }}>
              {a.verified ? 'GENESIS VERIFIED' : 'GUEST'}
            </Text>
          </View>
          <View className="flex-row">
            <Stat
              label="Lifetime PnL"
              value={formatUsd(total, { signed: true })}
              color={total == null ? '#fff' : total >= 0 ? BRAND.up : BRAND.down}
            />
            <Stat label="Realized" value={formatUsd(a.realizedPnlUsd, { signed: true })} />
            <Stat label="Holdings" value={formatUsd(a.holdingsUsd)} />
          </View>
          <Text className="text-xs text-neutral-500">{a.tokensTraded} tokens traded on Solana</Text>
        </Card>

        {a.topTokens.length ? <Text className="text-base font-bold text-white">Best and worst calls</Text> : null}
        {a.topTokens.map((t) => (
          <Card className="flex-row items-center gap-3" key={t.address}>
            <TokenAvatar imageUrl={null} size={36} symbol={t.symbol} />
            <View className="flex-1">
              <Text className="font-semibold text-white">{t.symbol}</Text>
              <Text className="text-xs text-neutral-500">
                {t.boughtUsd != null ? `${formatUsd(t.boughtUsd)} bought` : t.name}
              </Text>
            </View>
            <Text className="font-semibold" style={{ color: (t.realizedPnlUsd ?? 0) >= 0 ? BRAND.up : BRAND.down }}>
              {formatUsd(t.realizedPnlUsd, { signed: true })}
            </Text>
          </Card>
        ))}

        {a.holdings.length ? <Text className="text-base font-bold text-white">Holding now</Text> : null}
        {a.holdings.map((h) => (
          <Card className="flex-row items-center gap-3" key={h.address}>
            <TokenAvatar imageUrl={null} size={36} symbol={h.symbol} />
            <View className="flex-1">
              <Text className="font-semibold text-white">{h.symbol}</Text>
              <Text className="text-xs text-neutral-500">{formatUsd(h.valueUsd)}</Text>
            </View>
            <ChangeText value={h.change24hPct} />
          </Card>
        ))}
        <DataByCoinGecko />
      </ScrollView>
    </>
  )
}

function Stat({ label, value, color = '#fff' }: { label: string; value: string; color?: string }) {
  return (
    <View className="flex-1 gap-1">
      <Text className="text-xs text-neutral-500">{label}</Text>
      <Text className="text-lg font-bold" style={{ color }}>
        {value}
      </Text>
    </View>
  )
}
