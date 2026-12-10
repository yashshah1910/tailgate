import Ionicons from '@/features/ui/ionicons'
import * as Linking from 'expo-linking'
import { Image, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { parseInviteCode, peekPendingInvite } from '@/features/crews/pending-invite'
import { useTailgateSignIn } from '@/features/session/use-tailgate-sign-in'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Display } from '@/features/ui/components'
import { formatError } from '@/features/wallet/util/format-error'

const POINTS: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  {
    icon: 'pulse',
    title: 'Real trades, posted for you',
    body: "Your crew's swaps show up on their own, read from the chain by CoinGecko. No screenshots.",
  },
  {
    icon: 'shield-checkmark',
    title: 'One Seeker, one athlete',
    body: 'The Seeker Genesis Token is your identity, so nobody fills the league with side wallets.',
  },
  {
    icon: 'flash',
    title: 'Tail a move in one tap',
    body: 'Check the chart, the safety checks and the price impact, then sign the same trade in your wallet.',
  },
]

export function WelcomeScreen() {
  const signIn = useTailgateSignIn()
  const invited = parseInviteCode(Linking.useLinkingURL()) ?? peekPendingInvite()

  return (
    <SafeAreaView style={{ backgroundColor: BRAND.ground, flex: 1 }}>
      <View className="flex-1 justify-between px-6 pb-6 pt-8">
        <View className="gap-1">
          <Image
            accessibilityIgnoresInvertColors
            source={require('../../../assets/images/splash-icon.png')}
            style={{ height: 64, marginLeft: -10, width: 64 }}
          />
          <Display size={84} style={{ letterSpacing: -1, lineHeight: 100 }} weight="black">
            Tailgate
          </Display>
          <Text className="text-lg" style={{ color: BRAND.graphite }}>
            Strava for your wallet. Your crew&apos;s real trades, a weekly league, and one tap to follow a move.
          </Text>
        </View>

        <View className="gap-5">
          {POINTS.map((p) => (
            <View className="flex-row gap-4" key={p.title}>
              <View
                className="h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: BRAND.accentSoft }}
              >
                <Ionicons color={BRAND.accent} name={p.icon} size={20} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-semibold" style={{ color: BRAND.ink }}>
                  {p.title}
                </Text>
                <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
                  {p.body}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <View className="gap-3">
          {invited ? (
            <View
              className="flex-row items-center gap-2 rounded-xl px-3 py-2"
              style={{ backgroundColor: BRAND.accentSoft }}
            >
              <Ionicons color={BRAND.accent} name="mail-open-outline" size={16} />
              <Text className="flex-1 text-sm" style={{ color: BRAND.ink }}>
                {`You're invited to a crew (code ${invited}). Connect, and it's waiting in Crews.`}
              </Text>
            </View>
          ) : null}
          {signIn.error ? (
            <Text className="text-center text-sm" style={{ color: BRAND.down }}>
              {formatError(signIn.error)}
            </Text>
          ) : null}
          <ActionButton
            icon="wallet-outline"
            label={signIn.isPending ? 'Check your wallet…' : 'Connect with Seeker'}
            loading={signIn.isPending}
            onPress={() => signIn.mutate()}
            size="lg"
          />
          <Text className="text-center text-xs leading-4" style={{ color: BRAND.graphite }}>
            You sign a free message to prove the wallet is yours. No Seeker? You can still join crews as a guest.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  )
}
