import Ionicons from '@/features/ui/ionicons'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'

import { dexName, type FeedEntry } from '@/features/feed/group'
import { TradeNote } from '@/features/feed/trade-note'
import { BRAND } from '@/features/ui/brand'
import { AthleteAvatar, AthleteName, Display, Move, Ticket, TokenAvatar, useJerseys } from '@/features/ui/components'
import {
  moveCaption,
  displaySymbol,
  formatAmount,
  formatPrice,
  formatUsd,
  shortAddress,
  spokenPct,
  timeAgo,
} from '@/features/ui/format'

const AVATAR = 40

/**
 * One crewmate's move as a ticket: who and what on the main part, in their jersey colour,
 * and on the stub how the price has moved since. Tap the ticket to see the token and tail it.
 */
export function FeedCard({
  item,
  onPress,
  onPressAthlete,
  action,
}: {
  item: FeedEntry
  onPress: () => void
  onPressAthlete?: () => void
  /** Shown along the bottom of the ticket, e.g. the kudos chip. */
  action?: ReactNode
}) {
  const jersey = useJerseys()
  const symbol = displaySymbol(item.token.symbol) ?? item.token.address.slice(0, 4)
  const sell = item.side === 'sell'
  const where = dexName(item.dex)
  // "3 buys" rather than "Bought 3 times", so the time still fits on one line.
  const verb = item.count > 1 ? `${item.count} ${sell ? 'sells' : 'buys'}` : sell ? 'Sold' : 'Bought'

  const amount =
    item.volumeUsd != null
      ? formatUsd(item.volumeUsd)
      : item.tokenAmount != null
        ? formatAmount(item.tokenAmount)
        : null

  // Who followed this move: the social half of tailing.
  const tails = item.tails ?? 0
  const tailed = !tails
    ? null
    : item.youTailed
      ? tails === 1
        ? 'You tailed this'
        : `You and ${tails - 1} more tailed`
      : `${tails} tailed`
  // A buy they've got out of shows what they made on it, not a move on a position they no longer hold.
  // A sale with the buy it closed folded in (see pairRoundTrips): the whole trade, in and out.
  const trip = item.roundTrip
  const out = (item.side === 'buy' && item.soldPct != null) || (trip != null && trip.pct != null)
  const stubPct = trip ? trip.pct : out ? item.soldPct! : item.changePct
  const stubCaption = out ? 'round trip' : moveCaption(item.side, item.changePct)
  const stamp = trip ? 'Round trip' : sell ? 'Sold' : 'Bought'
  const stampColor = trip ? ((trip.pct ?? 0) >= 0 ? BRAND.up : BRAND.down) : sell ? BRAND.down : BRAND.ink
  return (
    <View style={{ paddingBottom: 12, paddingHorizontal: 12 }}>
      <Ticket
        stripe={jersey(item.athlete.wallet)}
        stub={
          <Pressable
            accessibilityHint="Opens the chart and safety checks"
            accessibilityLabel={`${symbol}, ${spokenPct(stubPct)} ${stubCaption.replace('\n', ' ')}`}
            accessibilityRole="button"
            className="items-center gap-1"
            onPress={onPress}
            // Pressed in like a stub being torn: a small give under the thumb.
            style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }] })}
          >
            <Move inverse={sell && !out} size={28} value={stubPct ?? null} />
            <Text className="text-center text-xs leading-4" style={{ color: BRAND.graphite }}>
              {stubCaption}
            </Text>
          </Pressable>
        }
      >
        <Pressable
          accessibilityHint={onPressAthlete ? 'Opens their athlete card' : undefined}
          accessibilityLabel={`${item.athlete.name ?? shortAddress(item.athlete.wallet)}${item.athlete.verified ? ', Seeker verified' : ''}. ${verb}${where ? ` on ${where}` : ''}, ${timeAgo(item.at)}`}
          accessibilityRole="button"
          disabled={!onPressAthlete}
          style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}
          onPress={onPressAthlete}
        >
          <AthleteAvatar
            name={item.athlete.name}
            size={AVATAR}
            verified={item.athlete.verified}
            wallet={item.athlete.wallet}
          />
          <View className="flex-1">
            <AthleteName name={item.athlete.name} verified={false} wallet={item.athlete.wallet} />
            <Text className="text-xs" numberOfLines={2} style={{ color: BRAND.graphite }}>
              {`${verb}${where ? ` on ${where}` : ''}, ${timeAgo(item.at)}`}
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityHint="Opens the chart and safety checks"
          accessibilityLabel={
            trip
              ? `${symbol}, round trip: in at ${formatPrice(trip.buyPriceUsd)}, out at ${formatPrice(trip.outPriceUsd ?? item.priceUsd)}`
              : `${symbol}${amount ? `, ${amount}` : ''} at ${formatPrice(item.priceUsd)}`
          }
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => ({
            alignItems: 'center',
            flexDirection: 'row',
            gap: 10,
            marginTop: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <TokenAvatar
            address={item.token.address}
            imageUrl={item.token.imageUrl}
            size={30}
            symbol={item.token.symbol}
          />
          <View className="flex-1">
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
              <Display numberOfLines={1} size={26} style={{ flexShrink: 1 }} weight="black">
                {symbol}
              </Display>
              {/* Stamped like a ticket: a buy in solid ink, a sell in a dashed outline. */}
              <View
                style={{
                  borderColor: stampColor,
                  borderRadius: 4,
                  borderStyle: sell && !trip ? 'dashed' : 'solid',
                  borderWidth: 1.5,
                  paddingHorizontal: 5,
                  transform: [{ rotate: '-4deg' }],
                }}
              >
                <Display color={stampColor} size={13} weight="bold">
                  {stamp}
                </Display>
              </View>
            </View>
            <Text className="text-xs" numberOfLines={trip ? 2 : 1} style={{ color: BRAND.graphite }}>
              {trip
                ? `In at ${formatPrice(trip.buyPriceUsd)} ${timeAgo(trip.buyAt)}${trip.buys > 1 ? ` over ${trip.buys} buys` : ''}, out at ${formatPrice(trip.outPriceUsd ?? item.priceUsd)}${trip.outPriceUsd != null && Math.abs(trip.outPriceUsd / item.priceUsd - 1) > 0.005 ? ' on average' : ''}`
                : [amount, `at ${formatPrice(item.priceUsd)}`].filter(Boolean).join(' ')}
            </Text>
          </View>
        </Pressable>

        {trip?.buyNote && trip.buyNote !== item.note ? (
          // The reason they went in, kept when the trade closes: the moment it's most worth reading.
          <View
            accessibilityLabel={`Why they bought: ${trip.buyNote}`}
            accessible
            style={{ borderLeftColor: jersey(item.athlete.wallet), borderLeftWidth: 3, marginTop: 12, paddingLeft: 10 }}
          >
            <Text className="text-xs" style={{ color: BRAND.graphite }}>
              Why they bought
            </Text>
            <Text className="text-sm italic leading-5" style={{ color: BRAND.ink }}>
              {`“${trip.buyNote}”`}
            </Text>
          </View>
        ) : null}
        <TradeNote color={jersey(item.athlete.wallet)} item={item} />

        {action || item.isAnomalous || tailed ? (
          <View style={{ alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {action}
            {tailed ? (
              <View
                accessibilityLabel={tailed}
                style={{
                  alignItems: 'center',
                  backgroundColor: BRAND.accentSoft,
                  borderRadius: 8,
                  flexDirection: 'row',
                  gap: 4,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                }}
              >
                <Ionicons color={BRAND.accent} name="git-branch-outline" size={13} />
                <Text className="text-xs font-bold" style={{ color: BRAND.accent }}>
                  {tailed}
                </Text>
              </View>
            ) : null}
            {item.isAnomalous ? (
              <View className="flex-1 flex-row items-center gap-1">
                <Ionicons color={BRAND.graphite} name="alert-circle-outline" size={14} />
                <Text className="flex-1 text-xs" style={{ color: BRAND.graphite }}>
                  Flagged as unusual by CoinGecko, so it doesn&apos;t count for the league.
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Ticket>
    </View>
  )
}
