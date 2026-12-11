import Ionicons from '@/features/ui/ionicons'
import * as Linking from 'expo-linking'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { parseInviteCode, peekPendingInvite } from '@/features/crews/pending-invite'
import { useTailgateSignIn } from '@/features/session/use-tailgate-sign-in'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, AthleteAvatar, Display, jerseyOf, Move, Ticket } from '@/features/ui/components'
import { formatError } from '@/features/wallet/util/format-error'

const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'pulse', text: "Your crew's swaps post themselves, read from the chain. No screenshots." },
  { icon: 'shield-checkmark', text: 'One Seeker, one athlete: no side wallets in the league.' },
  { icon: 'flash', text: 'Check the safety stamps, then sign the same trade in your wallet.' },
]

/** An example post for the hero, drawn as the feed draws it. */
function SampleTicket({
  wallet,
  name,
  verb,
  symbol,
  move,
}: {
  wallet: string
  name: string
  verb: string
  symbol: string
  move: number
}) {
  return (
    <Ticket
      stripe={jerseyOf(wallet)}
      stub={
        <View className="items-center gap-1">
          <Move size={26} value={move} />
          <Text className="text-center text-xs" style={{ color: BRAND.graphite }}>
            since they bought
          </Text>
        </View>
      }
    >
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
        <AthleteAvatar name={name} size={40} wallet={wallet} />
        <View>
          <Text className="font-semibold" style={{ color: BRAND.ink }}>
            {name}
          </Text>
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            {verb}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        {/* Made up to show the look: an app pitched against edited screenshots says so. */}
        <Text className="text-xs" style={{ color: BRAND.graphite }}>
          Example
        </Text>
      </View>
      <Display size={28} style={{ marginTop: 10 }} weight="black">
        {symbol}
      </Display>
    </Ticket>
  )
}

export function WelcomeScreen() {
  const signIn = useTailgateSignIn()
  const invited = parseInviteCode(Linking.useLinkingURL()) ?? peekPendingInvite()

  return (
    <SafeAreaView style={{ backgroundColor: BRAND.ground, flex: 1 }}>
      <View className="flex-1 justify-between px-5 pb-5 pt-6">
        <View className="gap-2">
          <Display size={88} style={{ letterSpacing: -1, lineHeight: 108 }} weight="black">
            Tailgate
          </Display>
          <Text className="text-lg leading-6" style={{ color: BRAND.graphite }}>
            Your crew&apos;s real trades, a weekly league, and one tap to follow a move.
          </Text>
        </View>

        {/* The hero: a couple of feed tickets fanned out, the way the app shows a crew's moves. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 262 }}>
          <View style={{ left: 18, position: 'absolute', right: -6, top: 0, transform: [{ rotate: '3deg' }] }}>
            <SampleTicket
              move={18.4}
              name="Night Shift"
              symbol="JUP"
              verb="Bought on Meteora, 1 h ago"
              wallet="FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc"
            />
          </View>
          <View style={{ left: -6, position: 'absolute', right: 18, top: 118, transform: [{ rotate: '-2deg' }] }}>
            <SampleTicket
              move={42.1}
              name="The Closer"
              symbol="BONK"
              verb="Bought on Raydium, 3 h ago"
              wallet="C7jCtYQvFqUVv7SsgRbAUht36dyjzCycRK5RT9dZvBBM"
            />
          </View>
        </View>

        <View className="gap-3">
          {POINTS.map((p) => (
            <View className="flex-row items-center gap-3" key={p.text}>
              <Ionicons color={BRAND.accent} name={p.icon} size={18} />
              <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.ink }}>
                {p.text}
              </Text>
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
