import { useQuery } from '@tanstack/react-query'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Pressable, Share, Text, View } from 'react-native'

import { API_URL, apiFetch } from '@/features/api/api-client'
import { inviteLink } from '@/features/crews/invite-link'
import { useCrew, useCrews } from '@/features/crews/use-crews'
import { scoreboardMessage } from '@/features/league/brag'
import { markKickoff } from '@/features/feed/kickoff'
import { useRequiredSession } from '@/features/session/session-provider'
import { markExitDone, useExitsDone } from '@/features/tail/exits-done'
import { EXIT_NEWS_MS, openExits } from '@/features/tail/tail-rules'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card, Display, ErrorState, TokenAvatar } from '@/features/ui/components'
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

/** A copy made without money: scored from the price when practised, kept apart from real tails. */
export interface PracticeTail {
  tradeId: string
  at: number
  token: { address: string; symbol: string | null; name: string | null; imageUrl: string | null }
  leader: { wallet: string; name: string | null }
  resultPct: number | null
  theirResultPct: number | null
  leaderSoldAt: number | null
}

export interface MyTails {
  items: MyTail[]
  leaders: (TailTally & { wallet: string; name: string | null })[]
  summary: TailTally
  /** Missing from servers older than practice tails. */
  practice?: { items: PracticeTail[]; summary: TailTally }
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
/**
 * Your record goes out as a message, percentages only, with an invite to your own crew if you
 * have one: a good week of tails is the best reason for a friend to join.
 */
function ShareScoreboard(score: { paid: number; scored: number; yoursPct: number | null; theirsPct: number | null }) {
  const crews = useCrews()
  // Your own crew (not the demo one): its invite code comes with the crew's detail.
  const own = (crews.data ?? []).find((c) => c.joined && !c.isDemo)
  const crew = useCrew(own?.id)
  const code = crew.data?.inviteCode
  return (
    <View className="flex-row">
      <ActionButton
        icon="share-social-outline"
        label={code ? 'Share and invite' : 'Share my scoreboard'}
        onPress={() => void Share.share({ message: scoreboardMessage(score, code ? inviteLink(code, API_URL) : null) })}
        size="sm"
        variant="secondary"
      />
    </View>
  )
}

export function TailReport() {
  const q = useMyTails()
  const router = useRouter()
  const { wallet } = useRequiredSession().athlete
  const done = useExitsDone(wallet)
  // The guide's second play: you've seen a tail of yours on the scoreboard.
  const hasTail = !!q.data?.items.length || !!q.data?.practice?.items.length
  useEffect(() => {
    if (hasTail) markKickoff(wallet, 'scored')
  }, [hasTail, wallet])
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data) return null
  const { items, leaders, summary } = q.data
  const practice = q.data.practice?.items ?? []
  const exits = openExits(items, undefined, Infinity, done)
  const nameOf = (l: { wallet: string; name: string | null }) => l.name ?? shortAddress(l.wallet)

  // Them against you over the same tails: were you as good as the people you copied?
  const both = items.filter((t) => t.resultPct != null && t.theirResultPct != null)
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const theirs = mean(both.map((t) => t.theirResultPct!))
  // Yours over the same tails, so the two numbers are a fair head-to-head.
  const yours = mean(both.map((t) => t.resultPct!))
  const lit = (pct: number | null) => (pct == null ? BRAND.boardDim : pct >= 0 ? BRAND.boardUp : BRAND.boardDown)

  return (
    <View className="gap-3">
      {/* The scoreboard: the one number that says whether copying your crew is working. */}
      <View
        accessibilityLabel={
          summary.scored
            ? `Did tailing pay? ${summary.paid} of ${summary.scored} paid. You made ${formatPct(yours ?? summary.averagePct)} on average${theirs != null ? `, the traders you copied ${formatPct(theirs)} on the same calls` : ''}.`
            : 'Did tailing pay? No results yet.'
        }
        accessible
        className="gap-3 rounded-2xl p-4"
        style={{ backgroundColor: BRAND.board }}
      >
        <View className="flex-row items-center gap-2">
          <View style={{ backgroundColor: BRAND.boardLamp, borderRadius: 4, height: 8, width: 8 }} />
          <Display color={BRAND.boardLamp} size={15} weight="bold">
            Did tailing pay?
          </Display>
        </View>
        {!items.length ? (
          // Nothing yet: the empty board, so you know what this panel will keep score of.
          <>
            <Display color={BRAND.boardDim} size={44} weight="black">
              –/–
            </Display>
            <Text className="text-sm leading-5" style={{ color: BRAND.boardDim }}>
              {practice.length
                ? 'Your practice tails are below. A real tail, signed in your wallet, is scored here against the trader’s own.'
                : 'Tail a move from your feed and it’s scored here against the trader’s own. When they sell, you’re told.'}
            </Text>
          </>
        ) : summary.scored ? (
          <>
            <View className="flex-row items-end gap-2">
              <Display color={BRAND.boardText} size={56} weight="black">
                {`${summary.paid}/${summary.scored}`}
              </Display>
              <Text className="pb-2 text-sm" style={{ color: BRAND.boardDim }}>
                {`${summary.scored === 1 ? 'tail' : 'tails'} paid`}
              </Text>
            </View>
            <View className="flex-row" style={{ borderColor: BRAND.boardRule, borderTopWidth: 1, paddingTop: 10 }}>
              {(
                [
                  ['You, on average', yours ?? summary.averagePct],
                  ['Them, same calls', theirs],
                ] as const
              ).map(([label, pct], i) => (
                <View
                  className="flex-1"
                  key={label}
                  style={i ? { borderColor: BRAND.boardRule, borderLeftWidth: 1, paddingLeft: 14 } : undefined}
                >
                  <Text className="text-xs" style={{ color: BRAND.boardDim }}>
                    {label}
                  </Text>
                  <Display color={lit(pct)} size={30} weight="black">
                    {formatPct(pct)}
                  </Display>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text className="text-sm" style={{ color: BRAND.boardDim }}>
            Your tails are scored once CoinGecko has your price, usually within minutes.
          </Text>
        )}
      </View>
      {summary.scored ? (
        <ShareScoreboard
          paid={summary.paid}
          scored={summary.scored}
          theirsPct={theirs}
          yoursPct={yours ?? summary.averagePct}
        />
      ) : null}
      {items.length ? (
        <Card className="gap-3">
          {exits.length ? (
            <FinalWhistle
              exit={exits[0]!}
              more={exits.length - 1}
              onSell={() => router.push({ params: exitParams(exits[0]!), pathname: '/me/token/[mint]' })}
            />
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
                    {`${timeAgo(t.at)}${t.closed ? ', you sold' : ''}${t.leaderSoldAt ? ", they're out" : ''}${t.estimated ? ', your price pending' : ''}`}
                  </Text>
                </View>
                <View className="items-end">
                  <Display color={tone(t.resultPct)} size={22} weight="black">
                    {formatPct(t.resultPct)}
                  </Display>
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    {`them ${formatPct(t.theirResultPct)}`}
                  </Text>
                </View>
              </Pressable>
            )
          })}
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            A buy pays when the price rose by the time you sold (or since, while you hold); a sell, when it fell. Prices
            from CoinGecko.
          </Text>
        </Card>
      ) : null}
      {practice.length ? (
        <Card className="gap-3">
          <View className="gap-1">
            <Text className="text-base font-semibold" style={{ color: BRAND.ink }}>
              Practice tails
            </Text>
            <Text className="text-xs" style={{ color: BRAND.graphite }}>
              No money moved. Each is scored from the price when you practised, as a real copy would be, and none counts
              on the scoreboard above.
            </Text>
          </View>
          {practice.slice(0, SHOWN).map((t) => {
            const who = nameOf(t.leader)
            return (
              <Pressable
                accessibilityHint="Opens the token"
                accessibilityLabel={`Practice: ${t.token.symbol ?? 'a token'} after ${who}: ${formatPct(t.resultPct)} for you, ${formatPct(t.theirResultPct)} for them`}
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
                    {`${t.token.symbol ?? 'Token'} after ${who}`}
                  </Text>
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    {`Practice, ${timeAgo(t.at)}${t.leaderSoldAt ? `, they sold ${timeAgo(t.leaderSoldAt)}` : ''}`}
                  </Text>
                </View>
                <View className="items-end">
                  <Display color={tone(t.resultPct)} size={22} weight="black">
                    {formatPct(t.resultPct)}
                  </Display>
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    {`them ${formatPct(t.theirResultPct)}`}
                  </Text>
                </View>
              </Pressable>
            )
          })}
        </Card>
      ) : null}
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
  const done = useExitsDone(useRequiredSession().athlete.wallet)
  // openExits reads the clock itself (now defaults to Date.now()), keeping render free of it.
  const exits = openExits(q.data?.items ?? [], undefined, EXIT_NEWS_MS, done)
  const first = exits[0]
  if (!first) return null
  return (
    <View className="mx-3 mb-3">
      <FinalWhistle
        exit={first}
        more={exits.length - 1}
        onSell={() => router.push({ params: exitParams(first), pathname: '/token/[mint]' })}
      />
    </View>
  )
}

/**
 * A trader you tailed is out: the final whistle on that ticket. Their result at the exit against
 * yours so far, then the two answers: sell too, or keep holding. Dark like the scoreboard, since
 * their leaving isn't a loss; red stays for calls that lost.
 */
export function FinalWhistle({ exit, more, onSell }: { exit: MyTail; more: number; onSell: () => void }) {
  const { wallet } = useRequiredSession().athlete
  const who = exit.leader.name ?? shortAddress(exit.leader.wallet)
  const symbol = exit.token.symbol ?? 'it'
  const lit = (pct: number | null) => (pct == null ? BRAND.boardDim : pct >= 0 ? BRAND.boardUp : BRAND.boardDown)
  return (
    <Animated.View
      entering={FadeInDown.springify().damping(16)}
      accessibilityLabel={`Final whistle. ${who} is out of ${symbol}${exit.leaderSoldAt ? `, ${timeAgo(exit.leaderSoldAt)}` : ''}. They made ${formatPct(exit.theirResultPct)}, you're at ${formatPct(exit.resultPct)}.`}
      className="gap-3 rounded-2xl p-4"
      style={{ backgroundColor: BRAND.board }}
    >
      <View className="flex-row items-center gap-2">
        <View style={{ backgroundColor: BRAND.boardLamp, borderRadius: 4, height: 8, width: 8 }} />
        <Display color={BRAND.boardLamp} size={15} weight="bold">
          Final whistle
        </Display>
        <View className="flex-1" />
        {more > 0 ? (
          <Text className="text-xs font-semibold" style={{ color: BRAND.boardDim }}>
            {`+${more} more`}
          </Text>
        ) : null}
      </View>
      <View>
        <Display color={BRAND.boardText} numberOfLines={2} size={26} weight="black">
          {`${who} is out of ${symbol}`}
        </Display>
        <Text className="text-xs" style={{ color: BRAND.boardDim }}>
          {`You tailed their buy${exit.leaderSoldAt ? `. They sold ${timeAgo(exit.leaderSoldAt)}` : ''}.`}
        </Text>
      </View>
      <View className="flex-row" style={{ borderColor: BRAND.boardRule, borderTopWidth: 1, paddingTop: 10 }}>
        {(
          [
            ['Them, at the exit', exit.theirResultPct],
            ['You, so far', exit.resultPct],
          ] as const
        ).map(([label, pct], i) => (
          <View
            className="flex-1"
            key={label}
            style={i ? { borderColor: BRAND.boardRule, borderLeftWidth: 1, paddingLeft: 14 } : undefined}
          >
            <Text className="text-xs" style={{ color: BRAND.boardDim }}>
              {label}
            </Text>
            <Display color={lit(pct)} size={34} weight="black">
              {formatPct(pct)}
            </Display>
          </View>
        ))}
      </View>
      <View className="flex-row gap-3">
        <Pressable
          accessibilityHint="Opens the token with a sell ready, scored as a tail of their sell"
          accessibilityRole="button"
          className="flex-1 items-center rounded-xl py-3"
          onPress={onSell}
          style={({ pressed }) => ({ backgroundColor: BRAND.accent, opacity: pressed ? 0.85 : 1 })}
        >
          <Display color={BRAND.onAccent} size={18} weight="bold">
            Sell too
          </Display>
        </Pressable>
        <Pressable
          accessibilityHint="Stops showing this exit"
          accessibilityRole="button"
          className="flex-1 items-center rounded-xl py-3"
          onPress={() => markExitDone(wallet, exit.token.address)}
          style={({ pressed }) => ({
            borderColor: BRAND.boardRule,
            borderWidth: 1.5,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Display color={BRAND.boardText} size={18} weight="bold">
            {`Keep holding`}
          </Display>
        </Pressable>
      </View>
    </Animated.View>
  )
}
