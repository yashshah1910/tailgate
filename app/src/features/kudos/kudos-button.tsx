import Ionicons from '@/features/ui/ionicons'
import { useRouter } from 'expo-router'
import { Spinner } from 'heroui-native/spinner'
import { Pressable, Text, View } from 'react-native'

import type { FeedItem } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { getPendingKudos } from '@/features/kudos/pending-kudos'
import { KUDOS_SKR, useKudos } from '@/features/kudos/use-kudos'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { confirmAction } from '@/features/ui/confirm-sheet'
import { formatError } from '@/features/wallet/util/format-error'

/**
 * A compact kudos chip for a feed post. On mainnet kudos costs 1 SKR, paid to the trader,
 * so the price stays on the chip; on devnet it is a free practice memo.
 * Demo wallets are strangers, so they get no SKR tips.
 */
export function KudosButton({ item }: { item: FeedItem }) {
  const { athlete } = useRequiredSession()
  const kudos = useKudos()
  const { cluster } = useAppCluster()
  const isMainnet = cluster.id === 'solana:mainnet'
  const yours = item.athlete.wallet === athlete.wallet
  // Demo wallets are strangers: no SKR tips. The chip still shows, and explains how kudos work.
  const scout = !!item.athlete.isScout
  const demo = isMainnet && (item.athlete.isDemoWallet || scout)
  const canGive = !yours && !demo
  const router = useRouter()
  const count = kudos.data?.kudos ?? item.kudos
  const sent = kudos.isSuccess || item.youGaveKudos
  // Sent on chain but not recorded yet (timeout, offline): finishing it costs nothing more.
  const pending = !sent && !kudos.isPending && getPendingKudos(item.id) != null
  const label = pending ? 'Finish' : isMainnet ? `${KUDOS_SKR} SKR` : 'Kudos'

  const send = () =>
    kudos.mutate(item, {
      onError: (e) =>
        confirmAction({
          body: formatError(e),
          cancel: 'Not now',
          confirm: 'Try again',
          onConfirm: send,
          title: 'Kudos not sent',
        }),
    })
  const confirm = () => {
    if (!isMainnet || pending) return send()
    const who = item.athlete.name ?? 'this trader'
    confirmAction({
      body: "It goes straight to their wallet. If they've never held SKR, your wallet also pays about 0.002 SOL to open their SKR account.",
      confirm: `Send ${KUDOS_SKR} SKR`,
      onConfirm: send,
      title: `Send ${KUDOS_SKR} SKR to ${who}?`,
    })
  }

  return (
    <View className="flex-row items-center gap-2">
      {count > 0 ? (
        <View accessibilityLabel={`${count} kudos`} className="flex-row items-center gap-0.5">
          <Ionicons color={BRAND.accent} name="flame" size={13} />
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            {count}
          </Text>
        </View>
      ) : null}
      {demo ? (
        <Pressable
          accessibilityHint="Explains how kudos work"
          accessibilityLabel="Kudos"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() =>
            confirmAction({
              body: scout
                ? `A kudos sends ${KUDOS_SKR} SKR straight to a crewmate's wallet for a good call. A scout is a public wallet you follow, not a crewmate, so invite your friends to give and get them.`
                : `A kudos sends ${KUDOS_SKR} SKR straight to a crewmate's wallet for a good call. These demo wallets are strangers, so start a crew with your friends to give and get them.`,
              cancel: 'Not now',
              confirm: 'Start a crew',
              onConfirm: () => router.navigate('/crews'),
              title: 'Kudos are for your crew',
            })
          }
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
        >
          <View
            className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
            style={{ borderColor: BRAND.rule, borderStyle: 'dashed', borderWidth: 1 }}
          >
            <Ionicons color={BRAND.graphite} name="flame-outline" size={14} />
            <Text className="text-xs font-semibold" style={{ color: BRAND.graphite }}>
              Kudos
            </Text>
          </View>
        </Pressable>
      ) : null}
      {!canGive ? null : (
        <Pressable
          accessibilityLabel={
            pending
              ? 'Finish recording your kudos'
              : sent
                ? 'Kudos sent'
                : isMainnet
                  ? `Give kudos for ${KUDOS_SKR} SKR`
                  : 'Give practice kudos'
          }
          accessibilityRole="button"
          disabled={kudos.isPending || sent}
          hitSlop={10}
          onPress={confirm}
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
        >
          <View
            className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
            style={{
              backgroundColor: sent ? BRAND.accent : 'transparent',
              borderColor: sent ? BRAND.accent : BRAND.rule,
              borderWidth: 1,
            }}
          >
            {kudos.isPending ? (
              <Spinner color={BRAND.accent} size="sm" />
            ) : (
              <Ionicons
                color={sent ? BRAND.onAccent : BRAND.accent}
                name={sent ? 'flame' : 'flame-outline'}
                size={14}
              />
            )}
            <Text className="text-xs font-semibold" style={{ color: sent ? BRAND.onAccent : BRAND.ink }}>
              {sent ? 'Sent' : label}
            </Text>
          </View>
        </Pressable>
      )}
    </View>
  )
}
