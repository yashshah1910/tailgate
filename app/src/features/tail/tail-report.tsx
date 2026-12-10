import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useRequiredSession } from '@/features/session/session-provider'
import { tailVerdict } from '@/features/tail/tail-rules'
import { BRAND } from '@/features/ui/brand'
import { Card, ErrorState, SectionTitle, TokenAvatar } from '@/features/ui/components'
import { formatPct, shortAddress, timeAgo } from '@/features/ui/format'
import Ionicons from '@/features/ui/ionicons'

export interface MyTail {
  tradeId: string
  at: number
  side: 'buy' | 'sell'
  token: { address: string; symbol: string | null; name: string | null; imageUrl: string | null }
  leader: { wallet: string; name: string | null }
  estimated: boolean
  resultPct: number | null
  theirResultPct: number | null
}

export interface TailTally {
  tails: number
  scored: number
  paid: number
  averagePct: number | null
}

export interface MyTails {
  items: MyTail[]
  leaders: (TailTally & { wallet: string; name: string | null })[]
  summary: TailTally
}

export function useMyTails() {
  const { token } = useRequiredSession()
  // Shared by Me and every athlete card: a minute's staleness saves a price call per card opened.
  return useQuery({
    queryFn: () => apiFetch<MyTails>('/tails/mine', { token }),
    queryKey: ['my-tails', token],
    staleTime: 60_000,
  })
}

const SHOWN = 5

const tone = (pct: number | null) => (pct == null ? BRAND.graphite : pct >= 0 ? BRAND.up : BRAND.down)

/**
 * Did tailing pay? Each copy you made, scored from the price you got at CoinGecko's price now, with
 * the trader's own move beside it, and who has been worth copying: the feedback that turns tailing
 * from a reflex into a choice.
 */
export function TailReport() {
  const q = useMyTails()
  const router = useRouter()
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data) return null
  const { items, leaders, summary } = q.data
  // Nothing to report yet: one quiet line, not a second empty section under the card's own.
  if (!items.length)
    return (
      <Text className="px-1 text-sm leading-5" style={{ color: BRAND.graphite }}>
        Tail a move from your feed and Tailgate scores it here, at today&apos;s price against the trader&apos;s own.
      </Text>
    )
  const verdict = tailVerdict(summary)
  const nameOf = (l: { wallet: string; name: string | null }) => l.name ?? shortAddress(l.wallet)

  return (
    <View className="gap-3">
      <SectionTitle>Did tailing pay?</SectionTitle>
      <Card className="gap-3">
        {verdict ? (
          <Text className="text-base font-semibold" style={{ color: tone(summary.averagePct) }}>
            {verdict}
          </Text>
        ) : null}
        {items.slice(0, SHOWN).map((t) => {
          const who = nameOf(t.leader)
          return (
            <Pressable
              accessibilityHint="Opens the token"
              accessibilityLabel={`${t.side === 'buy' ? 'Bought' : 'Sold'} ${t.token.symbol ?? 'a token'} after ${who}: ${formatPct(t.resultPct)} for you, ${formatPct(t.theirResultPct)} for them`}
              accessibilityRole="button"
              className="flex-row items-center gap-3"
              key={t.tradeId}
              onPress={() => router.push({ params: { mint: t.token.address }, pathname: '/me/token/[mint]' })}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
            >
              <TokenAvatar
                address={t.token.address}
                imageUrl={t.token.imageUrl}
                size={32}
                symbol={t.token.symbol ?? '?'}
              />
              <View className="flex-1">
                <Text className="text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                  {`${t.side === 'buy' ? 'Bought' : 'Sold'} ${t.token.symbol ?? 'token'} after ${who}`}
                </Text>
                <Text className="text-xs" style={{ color: BRAND.graphite }}>
                  {`${timeAgo(t.at)}, they're ${formatPct(t.theirResultPct)}${t.estimated ? ' (your price pending)' : ''}`}
                </Text>
              </View>
              <Text className="text-base font-bold" style={{ color: tone(t.resultPct) }}>
                {formatPct(t.resultPct)}
              </Text>
            </Pressable>
          )
        })}
        <Text className="text-xs" style={{ color: BRAND.graphite }}>
          A buy pays when the price rose since; a sell, when it fell. Prices from CoinGecko.
        </Text>
      </Card>
      {leaders.length > 1 ? (
        <Card className="gap-3">
          <Text className="text-base font-semibold" style={{ color: BRAND.ink }}>
            Whose calls paid
          </Text>
          {leaders.slice(0, SHOWN).map((l) => (
            <Pressable
              accessibilityHint="Opens their card"
              accessibilityLabel={`${nameOf(l)}: ${l.paid} of ${l.scored} tails paid, ${formatPct(l.averagePct)} on average`}
              accessibilityRole="button"
              className="flex-row items-center gap-3"
              key={l.wallet}
              onPress={() => router.push({ params: { wallet: l.wallet }, pathname: '/me/athlete/[wallet]' })}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
            >
              <View className="flex-1">
                <Text className="text-sm font-semibold" numberOfLines={1} style={{ color: BRAND.ink }}>
                  {nameOf(l)}
                </Text>
                <Text className="text-xs" style={{ color: BRAND.graphite }}>
                  {`${l.paid} of ${l.scored} paid, ${l.tails} ${l.tails === 1 ? 'tail' : 'tails'}`}
                </Text>
              </View>
              <Text className="text-base font-bold" style={{ color: tone(l.averagePct) }}>
                {formatPct(l.averagePct)}
              </Text>
              <Ionicons color={BRAND.graphite} name="chevron-forward" size={16} />
            </Pressable>
          ))}
        </Card>
      ) : null}
    </View>
  )
}
