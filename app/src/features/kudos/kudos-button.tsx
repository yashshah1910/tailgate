import Ionicons from '@expo/vector-icons/Ionicons'
import { Spinner } from 'heroui-native/spinner'
import { Pressable, Text, View } from 'react-native'

import type { FeedItem } from '@/features/api/api-types'
import { KUDOS_SKR, useKudos } from '@/features/kudos/use-kudos'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { formatError } from '@/features/wallet/util/format-error'

/** Kudos costs 1 SKR, paid to the trader, so the price sits right on the button. */
export function KudosButton({ item }: { item: FeedItem }) {
  const { athlete } = useRequiredSession()
  const kudos = useKudos()
  const isOwn = item.athlete.wallet === athlete.wallet
  const count = kudos.data?.kudos ?? item.kudos
  const sent = kudos.isSuccess

  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-3">
        {isOwn ? null : (
          <Pressable
            accessibilityLabel={sent ? 'Kudos sent' : `Give kudos for ${KUDOS_SKR} SKR`}
            accessibilityRole="button"
            disabled={kudos.isPending || sent}
            hitSlop={8}
            onPress={() => kudos.mutate(item)}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
          >
            <View
              className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
              style={{
                backgroundColor: sent ? BRAND.accent : 'transparent',
                borderColor: sent ? BRAND.accent : BRAND.border,
                borderWidth: 1,
              }}
            >
              {kudos.isPending ? (
                <Spinner color={BRAND.accent} size="sm" />
              ) : (
                <Ionicons color={sent ? '#000' : BRAND.accent} name={sent ? 'flame' : 'flame-outline'} size={16} />
              )}
              <Text className="text-sm font-semibold" style={{ color: sent ? '#000' : BRAND.chalk }}>
                {sent ? 'Kudos sent' : 'Kudos'}
              </Text>
              {sent ? null : <Text className="text-xs" style={{ color: BRAND.muted }}>{`${KUDOS_SKR} SKR`}</Text>}
            </View>
          </Pressable>
        )}
        {count > 0 ? (
          <View className="flex-row items-center gap-1">
            <Ionicons color={BRAND.accent} name="flame" size={14} />
            <Text className="text-sm" style={{ color: BRAND.muted }}>
              {count}
            </Text>
          </View>
        ) : null}
      </View>
      {kudos.error ? (
        <Text className="text-xs" style={{ color: BRAND.down }}>
          {formatError(kudos.error)}
        </Text>
      ) : null}
    </View>
  )
}
