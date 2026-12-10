import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import { useRequiredSession } from '@/features/session/session-provider'
import { markExitDone, useExitsDone } from '@/features/tail/exits-done'
import { EXIT_NEWS_MS, openExits, tailVerdict } from '@/features/tail/tail-rules'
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
  /** When the trader sold what you tailed them buying. */
  leaderSoldAt: number | null
  /** You've sold it since. */
  youSold: boolean
  /** Their sell, so selling too opens as a tail of it (and is scored). */
  leaderSellId: string | null
  /** You've sold this buy: its result is locked in at your sale (theirs at their sale). */
  closed?: boolean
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
 * Did tailing pay? Each copy you made, scored from the price you got to your sale (or CoinGecko's price now while you hold), with
 * the trader's own move beside it, and who has been worth copying: the feedback that turns tailing
 * from a reflex into a choice.
 */
export function TailReport() {
  const q = useMyTails()
  const router = useRouter()
  const done = useExitsDone()
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data) return null
  const { items, leaders, summary } = q.data
  // Nothing to report yet: one quiet line, not a second empty section under the card's own.
  if (!items.length)
    return (
      <Text className="px-1 text-sm leading-5" style={{ color: BRAND.graphite }}>
        Tail a move from your feed and Tailgate scores it here against the trader&apos;s own, and tells you when they
        sell.
      </Text>
    )
  const verdict = tailVerdict(summary)
  const exits = openExits(items, undefined, Infinity, done)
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
        {exits.length ? (
          <Pressable
            accessibilityHint="Opens the token to sell what you hold"
            accessibilityRole="button"
            className="gap-1 rounded-lg px-3 py-2"
            onPress={() => router.push({ params: exitParams(exits[0]!), pathname: '/me/token/[mint]' })}
            style={({ pressed }) => ({ backgroundColor: BRAND.down, opacity: pressed ? 0.8 : 1 })}
          >
            <Text className="text-sm font-bold" style={{ color: '#FFFFFF' }}>
              {exitLine(exits[0]!, nameOf(exits[0]!.leader))}
            </Text>
            <Text className="text-xs" style={{ color: 'rgba(255,255,255,0.85)' }}>
              {exits.length > 1 ? `And ${exits.length - 1} more of your tails. ` : ''}You tailed their buy and
              haven&apos;t sold. Tap to see where it stands, or sell too.
            </Text>
          </Pressable>
        ) : null}
        {exits.length ? (
          <Pressable
            accessibilityHint="Stops showing this exit"
            accessibilityRole="button"
            className="-mt-2 self-end"
            hitSlop={8}
            onPress={() => markExitDone(exits[0]!.token.address)}
          >
            <Text className="text-xs font-semibold" style={{ color: BRAND.down, textDecorationLine: 'underline' }}>
              {`Keep holding ${exits[0]!.token.symbol ?? 'it'}`}
            </Text>
          </Pressable>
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
              // A buy whose trader got out while you hold opens ready to sell too, as a tail of their sell.
              onPress={() =>
                router.push({
                  params: exits.some((e) => e.token.address === t.token.address)
                    ? exitParams(t)
                    : { mint: t.token.address },
                  pathname: '/me/token/[mint]',
                })
              }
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
                  {`${timeAgo(t.at)}${t.closed ? ', you sold' : ''}, ${t.leaderSoldAt ? 'they got out at' : "they're"} ${formatPct(t.theirResultPct)}${t.estimated ? ' (your price pending)' : ''}`}
                </Text>
              </View>
              <Text className="text-base font-bold" style={{ color: tone(t.resultPct) }}>
                {formatPct(t.resultPct)}
              </Text>
            </Pressable>
          )
        })}
        <Text className="text-xs" style={{ color: BRAND.graphite }}>
          A buy pays when the price rose by the time you sold (or since, while you hold); a sell, when it fell. Prices
          from CoinGecko.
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

/** "The Closer sold SCAT 2 h ago." */
export function exitLine(t: MyTail, who: string) {
  return `${who} sold ${t.token.symbol ?? 'it'} ${t.leaderSoldAt ? timeAgo(t.leaderSoldAt) : ''}.`.replace(' .', '.')
}

/** Opens the token to sell, as a tail of their sell when it's known (so it's scored too). */
function exitParams(t: MyTail) {
  return t.leaderSellId && t.leaderSoldAt
    ? { at: String(t.leaderSoldAt), exit: '1', mint: t.token.address, side: 'sell', trade: t.leaderSellId }
    : { exit: '1', mint: t.token.address, side: 'sell' }
}

/**
 * On the feed: a trader you tailed has sold, and you still hold. The exit alert, in the app, for
 * the days after it happens (it stays in your report on Me after that), unless you keep holding.
 */
export function ExitNews() {
  const q = useMyTails()
  const router = useRouter()
  const done = useExitsDone()
  // openExits reads the clock itself (now defaults to Date.now()), keeping render free of it.
  const exits = openExits(q.data?.items ?? [], undefined, EXIT_NEWS_MS, done)
  const first = exits[0]
  if (!first) return null
  const who = first.leader.name ?? shortAddress(first.leader.wallet)
  return (
    <View className="mx-3 mb-3 overflow-hidden rounded-xl" style={{ backgroundColor: BRAND.down }}>
      <Pressable
        accessibilityHint="Opens the token to sell what you hold"
        accessibilityRole="button"
        className="flex-row items-center gap-3 px-4 pb-2 pt-3"
        onPress={() => router.push({ params: exitParams(first), pathname: '/token/[mint]' })}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <Ionicons color="#FFFFFF" name="exit-outline" size={22} />
        <View className="flex-1">
          <Text className="text-sm font-bold" style={{ color: '#FFFFFF' }}>
            {exitLine(first, who)}
          </Text>
          <Text className="text-xs" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {`You tailed their buy${first.resultPct != null ? ` and you're ${formatPct(first.resultPct)}` : ''}. Sell too?`}
          </Text>
        </View>
        <Ionicons color="#FFFFFF" name="chevron-forward" size={18} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        className="self-end px-4 pb-3 pt-1"
        hitSlop={8}
        onPress={() => markExitDone(first.token.address)}
      >
        <Text className="text-xs font-semibold" style={{ color: '#FFFFFF', textDecorationLine: 'underline' }}>
          {`Keep holding ${first.token.symbol ?? 'it'}${exits.length > 1 ? `, ${exits.length - 1} more ${exits.length === 2 ? 'exit' : 'exits'} after` : ''}`}
        </Text>
      </Pressable>
    </View>
  )
}
