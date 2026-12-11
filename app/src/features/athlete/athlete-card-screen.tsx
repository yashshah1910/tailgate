import { useQuery } from '@tanstack/react-query'
import { Stack, useRouter } from 'expo-router'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import Svg, { Line } from 'react-native-svg'

import { apiFetch } from '@/features/api/api-client'
import type { AthleteCard } from '@/features/api/api-types'
import { ScoutButton } from '@/features/crews/scout-form'
import { useCrews } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import Ionicons from '@/features/ui/ionicons'
import {
  ActionButton,
  AthleteAvatar,
  DataByCoinGecko,
  Display,
  EmptyState,
  ErrorState,
  jerseyNumber,
  Loading,
  Move,
  SectionTitle,
  TokenAvatar,
  useJerseys,
} from '@/features/ui/components'
import { displaySymbol, formatUsd, shortAddress } from '@/features/ui/format'
import { useMyTails } from '@/features/tail/tail-report'
import { copyRecord } from '@/features/tail/tail-rules'

function pnlColor(v: number | null) {
  return v == null || Math.abs(v) < 0.005 ? BRAND.ink : v > 0 ? BRAND.up : BRAND.down
}

/** An athlete's profile: lifetime PnL and holdings from CoinGecko's wallet endpoints. */
export function AthleteCardView({
  wallet,
  lead,
  footer,
  scoutInto,
  scoutLabel,
}: {
  wallet: string
  /** Right under the jersey: on Me, "Did tailing pay?", the number the app is for. */
  lead?: ReactNode
  footer?: ReactNode
  /** The crew a Scout tap on this card goes into: the one whose suggestions led here. */
  scoutInto?: string
  /** The nickname a suggestion carries, e.g. "Quiet Falcon". */
  scoutLabel?: string
}) {
  const { token, athlete } = useRequiredSession()
  const jersey = useJerseys()
  const q = useQuery({
    queryFn: () => apiFetch<AthleteCard>(`/athletes/${wallet}`, { token }),
    queryKey: ['athlete', wallet, token],
  })
  const isYou = wallet === athlete.wallet
  const myTails = useMyTails()
  const router = useRouter()
  // Until you're in a crew of your own, the feed you'd open is the demo crew: say so.
  const crews = useCrews()
  const inRealCrew = (crews.data ?? []).some((c) => !c.isDemo)

  // Keep the footer (Settings, Sign out on the Me tab) reachable even when the card can't load.
  if (q.isLoading || q.error || !q.data)
    return (
      <ScrollView contentContainerClassName="gap-5 px-4 pb-10">
        {q.isLoading ? (
          <Loading label="Reading lifetime PnL from CoinGecko…" />
        ) : (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        )}
        {lead}
        {footer}
      </ScrollView>
    )
  const a = q.data
  // A suggested trader has no name of their own yet: use the one they're suggested under.
  const name = a.name ?? scoutLabel ?? null
  const total = a.realizedPnlUsd != null && a.unrealizedPnlUsd != null ? a.realizedPnlUsd + a.unrealizedPnlUsd : null
  // The big number is the jersey this wallet always wears, picked from its address; say so.
  const subtitle = name
    ? shortAddress(a.wallet)
    : `${isYou ? 'Your wallet' : 'Solana wallet'}, jersey #${jerseyNumber(a.wallet)}`
  // Only two statuses mean something to a viewer: a verified Seeker, or you browsing as a guest.
  const chip = a.verified ? 'Seeker verified' : isYou ? 'Guest' : null
  const quiet = a.tokensTraded === 0 && a.holdings.length === 0
  const team = jersey(a.wallet)

  return (
    <>
      {!isYou ? <Stack.Screen options={{ title: '' }} /> : null}
      <ScrollView contentContainerClassName="gap-5 px-4 pb-10">
        {/* A trading card: the athlete's colours on the front, their numbers along the bottom. */}
        <View style={{ borderRadius: 18, overflow: 'hidden' }}>
          <View style={{ backgroundColor: team, gap: 14, padding: 20, paddingTop: 22 }}>
            <Svg height="100%" style={{ position: 'absolute' }} width="100%">
              {Array.from({ length: 14 }, (_, k) => (
                <Line
                  key={k}
                  stroke="#fff"
                  strokeOpacity={0.08}
                  strokeWidth={10}
                  x1={k * 44 - 120}
                  x2={k * 44 + 80}
                  y1={260}
                  y2={0}
                />
              ))}
            </Svg>
            <Display
              color="#fff"
              size={120}
              style={{ opacity: 0.16, position: 'absolute', right: 14, top: 4 }}
              weight="black"
            >
              {jerseyNumber(a.wallet)}
            </Display>
            <AthleteAvatar away name={name} size={88} wallet={a.wallet} />
            <View className="gap-1">
              <Display color="#fff" numberOfLines={1} size={44} weight="black">
                {name ?? shortAddress(a.wallet)}
              </Display>
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="text-sm" selectable style={{ color: 'rgba(255,255,255,0.8)' }}>
                  {subtitle}
                </Text>
                {chip ? (
                  <View
                    style={{
                      alignItems: 'center',
                      backgroundColor: '#fff',
                      borderRadius: 999,
                      flexDirection: 'row',
                      gap: 4,
                      paddingHorizontal: 12,
                      paddingVertical: 3,
                    }}
                  >
                    {a.verified ? <Ionicons color={team} name="checkmark-circle" size={13} /> : null}
                    <Text className="text-xs font-bold" style={{ color: a.verified ? team : BRAND.ink }}>
                      {chip}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          {quiet || (total == null && a.holdingsUsd == null) ? null : (
            <View className="flex-row py-4" style={{ backgroundColor: BRAND.stock }}>
              {/* Realized plus unrealized is the lifetime PnL; both parts shown so they add up. */}
              <Stat
                color={pnlColor(a.realizedPnlUsd)}
                label="Realized"
                value={formatUsd(a.realizedPnlUsd, { signed: true })}
              />
              <Stat
                color={pnlColor(a.unrealizedPnlUsd)}
                divider
                label="Unrealized"
                value={formatUsd(a.unrealizedPnlUsd, { signed: true })}
              />
              <Stat divider label="Holdings" value={formatUsd(a.holdingsUsd)} />
            </View>
          )}
        </View>

        {lead}

        {a.scoutable ? (
          <ScoutButton
            crewId={scoutInto}
            label={scoutLabel}
            name={name ?? shortAddress(a.wallet)}
            seeker={a.verified}
            wallet={a.wallet}
          />
        ) : null}

        {/* Your own record copying them: the answer to "should I tail this one again?" */}
        {(() => {
          const mine = isYou ? undefined : myTails.data?.leaders.find((l) => l.wallet === wallet)
          const line = mine ? copyRecord(mine) : null
          if (!mine || !line) return null
          return (
            <View
              className="flex-row items-center gap-3 px-4 py-3"
              style={{ backgroundColor: BRAND.stock, borderRadius: 10 }}
            >
              <Ionicons color={BRAND.accent} name="copy-outline" size={18} />
              <Text
                className="flex-1 text-sm font-semibold"
                style={{ color: mine.averagePct == null ? BRAND.ink : mine.averagePct >= 0 ? BRAND.up : BRAND.down }}
              >
                {line}
              </Text>
            </View>
          )
        })()}

        {quiet ? (
          <EmptyState
            compact
            body={
              isYou
                ? 'Swaps from this wallet show up here, and in your crews, once CoinGecko sees them on chain.'
                : 'This wallet has no Solana swaps CoinGecko can see yet.'
            }
            icon="footsteps-outline"
            title="No trades yet"
          >
            {isYou ? (
              // Somewhere to go next: the moves to follow, or the friends to follow them with.
              <View className="w-full gap-2 pt-2">
                <ActionButton
                  icon="pulse-outline"
                  label={inRealCrew ? "Browse your crew's moves" : 'Watch the demo crew trade'}
                  onPress={() => router.navigate('/')}
                />
                <ActionButton
                  icon="people-outline"
                  label="Start or join a crew"
                  onPress={() => router.navigate('/crews')}
                  variant="secondary"
                />
              </View>
            ) : null}
          </EmptyState>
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
                    left={<TokenAvatar address={t.address} imageUrl={t.imageUrl ?? null} size={36} symbol={t.symbol} />}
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
                    title={displaySymbol(t.symbol) ?? t.symbol}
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
                  left={<TokenAvatar address={h.address} imageUrl={h.imageUrl ?? null} size={36} symbol={h.symbol} />}
                  right={<Move size={20} value={h.change24hPct} />}
                  subtitle={h.valueUsd != null ? `${formatUsd(h.valueUsd)}, 24h change` : '24h change'}
                  title={displaySymbol(h.symbol) ?? h.symbol}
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
  return <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, overflow: 'hidden' }}>{children}</View>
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
