import { useQuery } from '@tanstack/react-query'
import { Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useRequiredSession } from '@/features/session/session-provider'
import { tailVerdict } from '@/features/tail/tail-rules'
import { BRAND } from '@/features/ui/brand'
import { Card, SectionTitle, TokenAvatar } from '@/features/ui/components'
import { formatPct, shortAddress, timeAgo } from '@/features/ui/format'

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

interface MyTails {
  items: MyTail[]
  summary: { tails: number; scored: number; paid: number; averagePct: number | null }
}

const SHOWN = 5

/**
 * Did tailing pay? Each copy you made, scored from the price you got at CoinGecko's price now, with
 * the trader's own move beside it: the feedback that says whose moves are worth copying.
 */
export function TailReport() {
  const { token } = useRequiredSession()
  const q = useQuery({ queryFn: () => apiFetch<MyTails>('/tails/mine', { token }), queryKey: ['my-tails', token] })
  if (!q.data) return null
  const { items, summary } = q.data
  const verdict = tailVerdict(summary)
  const tone = (pct: number | null) => (pct == null ? BRAND.graphite : pct >= 0 ? BRAND.up : BRAND.down)

  return (
    <View className="gap-3">
      <SectionTitle>Did tailing pay?</SectionTitle>
      <Card className="gap-3">
        {!items.length ? (
          <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            Tail a move from your feed and it shows up here, scored at today&apos;s price against the trader&apos;s own.
          </Text>
        ) : (
          <>
            {verdict ? (
              <Text className="text-base font-semibold" style={{ color: tone(summary.averagePct) }}>
                {verdict}
              </Text>
            ) : null}
            {items.slice(0, SHOWN).map((t) => {
              const who = t.leader.name ?? shortAddress(t.leader.wallet)
              return (
                <View
                  accessibilityLabel={`${t.side === 'buy' ? 'Bought' : 'Sold'} ${t.token.symbol ?? 'a token'} after ${who}: ${formatPct(t.resultPct)} for you, ${formatPct(t.theirResultPct)} for them`}
                  className="flex-row items-center gap-3"
                  key={t.tradeId}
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
                </View>
              )
            })}
            <Text className="text-xs" style={{ color: BRAND.graphite }}>
              A buy pays when the price rose since; a sell, when it fell. Prices from CoinGecko.
            </Text>
          </>
        )}
      </Card>
    </View>
  )
}
