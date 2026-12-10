import Ionicons from '@expo/vector-icons/Ionicons'
import { Button } from 'heroui-native/button'
import { Spinner } from 'heroui-native/spinner'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useTailgateSignIn } from '@/features/session/use-tailgate-sign-in'
import { formatError } from '@/features/wallet/util/format-error'
import { BRAND } from '@/features/ui/brand'

const POINTS: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  {
    icon: 'pulse',
    title: 'Real trades, posted for you',
    body: "Your crew's swaps show up on their own, read from the chain by CoinGecko. No screenshots.",
  },
  {
    icon: 'shield-checkmark',
    title: 'One Seeker, one athlete',
    body: 'The Seeker Genesis Token is your identity. No side wallets, no fake leaderboards.',
  },
  {
    icon: 'flash',
    title: 'Tail in one tap',
    body: 'See the chart, the safety checks and the price impact, then follow the move from Seed Vault.',
  },
]

export function WelcomeScreen() {
  const signIn = useTailgateSignIn()

  return (
    <SafeAreaView style={{ backgroundColor: '#000', flex: 1 }}>
      <View className="flex-1 justify-between px-6 pb-6 pt-10">
        <View className="gap-3">
          <Text className="text-5xl font-black tracking-tight text-white">
            Tail<Text style={{ color: BRAND.accent }}>gate</Text>
          </Text>
          <Text className="text-lg text-neutral-400">Strava for your wallet.</Text>
        </View>

        <View className="gap-6">
          {POINTS.map((p) => (
            <View className="flex-row gap-4" key={p.title}>
              <View
                className="h-11 w-11 items-center justify-center rounded-2xl"
                style={{ backgroundColor: BRAND.accentSoft }}
              >
                <Ionicons color={BRAND.accent} name={p.icon} size={22} />
              </View>
              <View className="flex-1 gap-1">
                <Text className="text-base font-semibold text-white">{p.title}</Text>
                <Text className="text-sm leading-5 text-neutral-400">{p.body}</Text>
              </View>
            </View>
          ))}
        </View>

        <View className="gap-3">
          {signIn.error ? <Text className="text-center text-sm text-red-400">{formatError(signIn.error)}</Text> : null}
          <Button isDisabled={signIn.isPending} onPress={() => signIn.mutate()} size="lg">
            {signIn.isPending ? <Spinner color="white" size="sm" /> : <Button.Label>Connect with Seeker</Button.Label>}
          </Button>
          <Text className="text-center text-xs text-neutral-500">
            You sign a free message to prove the wallet is yours. No Seeker? You can still join crews as a guest.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  )
}
