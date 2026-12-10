import Ionicons from '@expo/vector-icons/Ionicons'
import { Spinner } from 'heroui-native/spinner'
import { Alert, Pressable, Text, View } from 'react-native'

import type { FeedItem } from '@/features/api/api-types'
import { KUDOS_SKR, useKudos } from '@/features/kudos/use-kudos'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { formatError } from '@/features/wallet/util/format-error'

/**
 * A compact kudos chip for a feed post. Kudos costs 1 SKR, paid to the trader,
 * so the price stays on the chip.
 */
export function KudosButton({ item }: { item: FeedItem }) {
  const { athlete } = useRequiredSession()
  const kudos = useKudos()
  const isOwn = item.athlete.wallet === athlete.wallet
  const count = kudos.data?.kudos ?? item.kudos
  const sent = kudos.isSuccess

  return (
    <View className="flex-row items-center gap-2">
      {count > 0 ? (
        <View accessibilityLabel={`${count} kudos`} className="flex-row items-center gap-0.5">
          <Ionicons color={BRAND.accent} name="flame" size={13} />
          <Text className="text-xs" style={{ color: BRAND.muted }}>
            {count}
          </Text>
        </View>
      ) : null}
      {isOwn ? null : (
        <Pressable
          accessibilityLabel={sent ? 'Kudos sent' : `Give kudos for ${KUDOS_SKR} SKR`}
          accessibilityRole="button"
          disabled={kudos.isPending || sent}
          hitSlop={10}
          onPress={() => kudos.mutate(item, { onError: (e) => Alert.alert('Kudos not sent', formatError(e)) })}
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
        >
          <View
            className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
            style={{
              backgroundColor: sent ? BRAND.accent : 'transparent',
              borderColor: sent ? BRAND.accent : BRAND.border,
              borderWidth: 1,
            }}
          >
            {kudos.isPending ? (
              <Spinner color={BRAND.accent} size="sm" />
            ) : (
              <Ionicons color={sent ? BRAND.night : BRAND.accent} name={sent ? 'flame' : 'flame-outline'} size={14} />
            )}
            <Text className="text-xs font-semibold" style={{ color: sent ? BRAND.night : BRAND.chalk }}>
              {sent ? 'Sent' : `${KUDOS_SKR} SKR`}
            </Text>
          </View>
        </Pressable>
      )}
    </View>
  )
}
