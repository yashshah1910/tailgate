import Ionicons from '@/features/ui/ionicons'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'

import { dexName, type FeedEntry } from '@/features/feed/group'
import { BRAND } from '@/features/ui/brand'
import { AthleteAvatar, AthleteName, Display, Move, TokenAvatar } from '@/features/ui/components'
import { formatAmount, formatPrice, formatUsd, shortAddress, spokenPct, timeAgo } from '@/features/ui/format'

const AVATAR = 44

/**
 * One crewmate's move, laid out like an activity post: who, what they did and where,
 * then a ticket with the token and how the price has moved since.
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
  /** Shown at the top right of the post, e.g. the kudos chip. */
  action?: ReactNode
}) {
  const symbol = item.token.symbol ?? item.token.address.slice(0, 4)
  const sell = item.side === 'sell'
  const verb = sell ? 'Sold' : 'Bought'
  const where = dexName(item.dex)
  const runs = item.count > 1 ? ` ${item.count} times` : ''

  return (
    <View className="gap-3 px-4 py-4" style={{ borderBottomColor: BRAND.border, borderBottomWidth: 1 }}>
      <View className="flex-row items-center gap-3">
        <Pressable
          accessibilityHint={onPressAthlete ? 'Opens their athlete card' : undefined}
          accessibilityLabel={`${item.athlete.name ?? shortAddress(item.athlete.wallet)}${item.athlete.verified ? ', Seeker verified' : ''}. ${verb}${runs}${where ? ` on ${where}` : ''}, ${timeAgo(item.at)}`}
          accessibilityRole="button"
          className="flex-1 flex-row items-center gap-3"
          disabled={!onPressAthlete}
          onPress={onPressAthlete}
        >
          <AthleteAvatar
            name={item.athlete.name}
            size={AVATAR}
            verified={item.athlete.verified}
            wallet={item.athlete.wallet}
          />
          <View className="flex-1 gap-0.5">
            <AthleteName name={item.athlete.name} verified={false} wallet={item.athlete.wallet} />
            <Text className="text-sm" numberOfLines={1} style={{ color: BRAND.muted }}>
              {`${verb}${runs}${where ? ` on ${where}` : ''}, ${timeAgo(item.at)}`}
            </Text>
          </View>
        </Pressable>
        {action}
      </View>

      <Pressable
        accessibilityHint="Opens the chart and safety checks"
        accessibilityLabel={`${symbol}, ${item.volumeUsd != null ? formatUsd(item.volumeUsd) : item.tokenAmount != null ? formatAmount(item.tokenAmount) : ''} at ${formatPrice(item.priceUsd)}, ${spokenPct(item.changePct)} ${sell ? 'since they sold' : 'since they bought'}`}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({ marginLeft: AVATAR + 12, opacity: pressed ? 0.85 : 1 })}
      >
        <View
          className="flex-row items-center gap-3 rounded-2xl px-3 py-3"
          style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
        >
          <TokenAvatar
            address={item.token.address}
            imageUrl={item.token.imageUrl}
            size={38}
            symbol={item.token.symbol}
          />
          <View className="flex-1 gap-0.5">
            <Display numberOfLines={1} size={22}>
              {symbol}
            </Display>
            <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.muted }}>
              {[
                item.volumeUsd != null
                  ? formatUsd(item.volumeUsd)
                  : item.tokenAmount != null
                    ? formatAmount(item.tokenAmount)
                    : null,
                `at ${formatPrice(item.priceUsd)}`,
              ]
                .filter(Boolean)
                .join(' ')}
            </Text>
          </View>
          <View className="items-end gap-0.5">
            <Move inverse={sell} size={26} value={item.changePct} />
            <Text className="text-xs" style={{ color: BRAND.muted }}>
              {sell ? 'since they sold' : 'since they bought'}
            </Text>
          </View>
        </View>
      </Pressable>

      {item.isAnomalous ? (
        <View className="flex-row items-center gap-1" style={{ marginLeft: AVATAR + 12 }}>
          <Ionicons color={BRAND.muted} name="alert-circle-outline" size={14} />
          <Text className="flex-1 text-xs" style={{ color: BRAND.muted }}>
            CoinGecko flagged this trade as unusual, so it does not count for the league.
          </Text>
        </View>
      ) : null}
    </View>
  )
}
