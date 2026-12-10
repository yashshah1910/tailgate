import Ionicons from '@expo/vector-icons/Ionicons'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'

import type { FeedItem } from '@/features/api/api-types'
import { BRAND } from '@/features/ui/brand'
import { AthleteName, ChangeText, TokenAvatar } from '@/features/ui/components'
import { formatAmount, formatPrice, formatUsd, timeAgo } from '@/features/ui/format'

export function FeedCard({ item, onPress, footer }: { item: FeedItem; onPress: () => void; footer?: ReactNode }) {
  const symbol = item.token.symbol ?? item.token.address.slice(0, 4)
  const verb = item.side === 'buy' ? 'bought' : 'sold'
  const amount = item.tokenAmount != null ? `${formatAmount(item.tokenAmount)} ` : ''
  // For a buy, the move since is the athlete's paper result; for a sell, it is what they left on the table.
  const sinceLabel = item.side === 'buy' ? 'since entry' : 'since exit'

  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      <View
        className="gap-3 rounded-3xl p-4"
        style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
      >
        <View className="flex-row items-center justify-between">
          <AthleteName name={item.athlete.name} verified={item.athlete.verified} wallet={item.athlete.wallet} />
          <Text className="text-xs text-neutral-500">{timeAgo(item.at)}</Text>
        </View>

        <View className="flex-row items-center gap-3">
          <TokenAvatar imageUrl={item.token.imageUrl} symbol={item.token.symbol} size={44} />
          <View className="flex-1">
            <Text className="text-lg font-bold text-white" numberOfLines={1}>
              <Text style={{ color: item.side === 'buy' ? BRAND.up : BRAND.down }}>{verb}</Text> {amount}
              {symbol}
            </Text>
            <Text className="text-sm text-neutral-400" numberOfLines={1}>
              {item.volumeUsd != null ? `${formatUsd(item.volumeUsd)} · ` : ''}at {formatPrice(item.priceUsd)}
              {item.dex ? ` · ${item.dex.replace(/_/g, ' ')}` : ''}
            </Text>
          </View>
          <View className="items-end">
            <ChangeText className="text-lg" inverse={item.side === 'sell'} value={item.changePct} />
            <Text className="text-xs text-neutral-500">{sinceLabel}</Text>
          </View>
        </View>

        {item.isAnomalous ? (
          <View className="flex-row items-center gap-1">
            <Ionicons color={BRAND.muted} name="alert-circle-outline" size={14} />
            <Text className="text-xs text-neutral-500">
              CoinGecko flagged this trade as anomalous. It does not count for the league.
            </Text>
          </View>
        ) : null}
        {footer}
      </View>
    </Pressable>
  )
}
