import { Spinner } from 'heroui-native/spinner'
import { Pressable, Text, View } from 'react-native'

import type { FeedItem } from '@/features/api/api-types'
import { KUDOS_SKR, useKudos } from '@/features/kudos/use-kudos'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { formatError } from '@/features/wallet/util/format-error'

export function KudosButton({ item }: { item: FeedItem }) {
  const { athlete } = useRequiredSession()
  const kudos = useKudos()
  const isOwn = item.athlete.wallet === athlete.wallet
  const count = kudos.data?.kudos ?? item.kudos

  return (
    <View className="gap-1">
      <View className="flex-row items-center justify-between">
        <Pressable
          disabled={isOwn || kudos.isPending || kudos.isSuccess}
          hitSlop={8}
          onPress={() => kudos.mutate(item)}
          style={{ opacity: isOwn ? 0.5 : 1 }}
        >
          <View
            className="flex-row items-center gap-2 rounded-full px-3 py-1.5"
            style={{ backgroundColor: kudos.isSuccess ? BRAND.accent : BRAND.accentSoft }}
          >
            {kudos.isPending ? <Spinner size="sm" /> : <Text>🔥</Text>}
            <Text className="text-sm font-semibold" style={{ color: kudos.isSuccess ? '#000' : BRAND.accent }}>
              {kudos.isSuccess ? 'Sent' : isOwn ? 'Your trade' : `Kudos · ${KUDOS_SKR} SKR`}
            </Text>
          </View>
        </Pressable>
        {count > 0 ? <Text className="text-xs text-neutral-400">{`🔥 ${count}`}</Text> : null}
      </View>
      {kudos.error ? <Text className="text-xs text-red-400">{formatError(kudos.error)}</Text> : null}
    </View>
  )
}
