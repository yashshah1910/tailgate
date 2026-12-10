import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { createMMKV, useMMKVString } from 'react-native-mmkv'
import Animated, { FadeOut, LinearTransition, ZoomIn } from 'react-native-reanimated'

import { type KickoffPlay, KICKOFF_PLAYS, kickoffState, parseKickoff } from '@/features/feed/kickoff-rules'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Display } from '@/features/ui/components'
import Ionicons from '@/features/ui/ionicons'

// One instance for the writers (Me, League) and the hook, so the feed hears a tick at once.
const prefs = createMMKV({ id: 'tailgate-kickoff' })
const keyFor = (wallet: string) => `kickoff:${wallet}`

/** Ticks a play (or waves the guide off) for this wallet; a second tick changes nothing. */
export function markKickoff(wallet: string, what: 'scored' | 'league' | 'dismissed') {
  const seen = parseKickoff(prefs.getString(keyFor(wallet)))
  if (seen[what]) return
  prefs.set(keyFor(wallet), JSON.stringify({ ...seen, [what]: Date.now() }))
}

export function useKickoff(wallet: string, hasTail: boolean) {
  const [raw] = useMMKVString(keyFor(wallet), prefs)
  return kickoffState(parseKickoff(raw), hasTail)
}

const PLAYS: Record<
  KickoffPlay,
  { title: string; body: string; cta: string; icon: 'copy-outline' | 'stats-chart-outline' | 'trophy-outline' }
> = {
  tail: {
    icon: 'copy-outline',
    body: 'Copy a trader’s buy while it’s still near their price, routed by Jupiter. You sign it in your wallet.',
    cta: 'Show me one',
    title: 'Tail a buy',
  },
  scored: {
    icon: 'stats-chart-outline',
    body: 'Your tail is scored against the trader’s own move, at CoinGecko’s live price.',
    cta: 'Open the scoreboard',
    title: 'See if it paid',
  },
  league: {
    icon: 'trophy-outline',
    body: 'Who in the crew is up most this week, on real trades.',
    cta: 'Open the league',
    title: 'Check the league',
  },
}

/**
 * The guided first run: three plays down a dashed line, like a play drawn on a whiteboard. Only
 * the next one has a button, and each ticks itself when it's done, wherever it was done from.
 */
export function Kickoff({
  state,
  onTail,
  elsewhere,
  demoCrew,
  onDismiss,
}: {
  state: ReturnType<typeof kickoffState>
  /** Opens a buy you can tail now; absent when nothing in the feed is close to its price. */
  onTail?: () => void
  /** With nothing to tail here: another feed (the demo crew) that has moves to copy. */
  elsewhere?: { name: string; open: () => void }
  /** The demo crew's name, when that's what you're watching. */
  demoCrew?: string
  onDismiss: () => void
}) {
  const router = useRouter()
  const go: Record<KickoffPlay, (() => void) | undefined> = {
    league: () => router.navigate('/league'),
    scored: () => router.navigate('/me'),
    tail: onTail ?? elsewhere?.open,
  }

  if (!state.next) {
    // All three done: one line on what happens next, then out of the way for good.
    return (
      <Animated.View
        className="mx-3 mb-3 gap-3 p-4"
        entering={ZoomIn.springify().damping(16)}
        exiting={FadeOut}
        style={{ backgroundColor: BRAND.stock, borderRadius: 12 }}
      >
        <View className="flex-row items-center gap-3">
          <View
            className="items-center justify-center"
            style={{ backgroundColor: BRAND.up, borderRadius: 16, height: 32, width: 32 }}
          >
            <Ionicons color="#FFFFFF" name="checkmark" size={20} />
          </View>
          <View className="flex-1">
            <Display size={20} weight="black">
              You’re set
            </Display>
            <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
              When a trader you tailed sells, this shows up right here.
            </Text>
          </View>
        </View>
        <WhistleSample />
        <View className="flex-row">
          <ActionButton label="Done" onPress={onDismiss} size="sm" variant="secondary" />
        </View>
      </Animated.View>
    )
  }

  return (
    <Animated.View
      accessibilityLabel={`Getting started, ${state.count} of 3 done`}
      className="mx-3 mb-3 p-4"
      exiting={FadeOut}
      layout={LinearTransition.springify().damping(18)}
      style={{ backgroundColor: BRAND.stock, borderRadius: 12 }}
    >
      <View className="mb-3 flex-row items-center">
        <Display size={22} weight="black">
          Your first three plays
        </Display>
        <View className="flex-1" />
        <Pressable
          accessibilityHint="Hides this guide for good"
          accessibilityLabel="Hide the guide"
          accessibilityRole="button"
          hitSlop={12}
          onPress={onDismiss}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          <Ionicons color={BRAND.graphite} name="close" size={20} />
        </Pressable>
      </View>
      {KICKOFF_PLAYS.map((play, i) => {
        const done = state.done[play]
        const current = state.next === play
        const last = i === KICKOFF_PLAYS.length - 1
        const p = PLAYS[play]
        const action = go[play]
        return (
          <View
            accessibilityLabel={`${i + 1}. ${p.title}${done ? ', done' : current ? `. ${p.body}` : ''}`}
            accessible={!current || !action}
            className="flex-row gap-3"
            key={play}
          >
            {/* The play line: a marker per play, joined by a dashed run down to the next. */}
            <View className="items-center" style={{ width: 28 }}>
              {done ? (
                <Animated.View
                  className="items-center justify-center"
                  entering={ZoomIn.springify().damping(12)}
                  style={{ backgroundColor: BRAND.up, borderRadius: 14, height: 28, width: 28 }}
                >
                  <Ionicons color="#FFFFFF" name="checkmark" size={18} />
                </Animated.View>
              ) : (
                <View
                  className="items-center justify-center"
                  style={{
                    backgroundColor: current ? BRAND.accent : 'transparent',
                    borderColor: current ? BRAND.accent : BRAND.rule,
                    borderRadius: 14,
                    borderWidth: 2,
                    height: 28,
                    width: 28,
                  }}
                >
                  <Display color={current ? BRAND.onAccent : BRAND.graphite} size={16} weight="black">
                    {String(i + 1)}
                  </Display>
                </View>
              )}
              {last ? null : (
                <View
                  style={{
                    borderColor: done ? BRAND.up : BRAND.rule,
                    borderLeftWidth: 2,
                    borderStyle: done ? 'solid' : 'dashed',
                    flex: 1,
                    marginVertical: 4,
                    minHeight: 12,
                  }}
                />
              )}
            </View>
            <View className="flex-1" style={{ paddingBottom: last ? 0 : 14, paddingTop: 2 }}>
              <Display color={current ? BRAND.ink : BRAND.graphite} size={current ? 20 : 17} weight="bold">
                {p.title}
              </Display>
              {current ? (
                <View className="gap-3 pt-1">
                  <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
                    {play === 'tail' && !onTail && elsewhere
                      ? `Nothing here is near its buy price right now. ${elsewhere.name} trades all day: tail one of theirs.`
                      : play === 'tail' && !action
                        ? 'Nothing in this feed is close to its buy price right now. New moves show up as they trade.'
                        : play === 'tail' && demoCrew
                          ? `${p.body} These are ${demoCrew}’s real trades.`
                          : p.body}
                  </Text>
                  {action ? (
                    <View className="flex-row">
                      <ActionButton
                        icon={play === 'tail' && !onTail ? 'swap-horizontal' : p.icon}
                        label={play === 'tail' && !onTail && elsewhere ? `Watch ${elsewhere.name}` : p.cta}
                        onPress={action}
                        size="sm"
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        )
      })}
    </Animated.View>
  )
}

/**
 * What the Final whistle looks like, drawn small and marked as a sample: the payoff of tailing is
 * being told when they get out, and a first run shouldn't end on a sentence about it.
 */
function WhistleSample() {
  return (
    <View
      accessibilityLabel="Sample: Final whistle. The trader is out of the token. Them at the exit, plus 24 percent. You so far, plus 19 percent. Sell too, or keep holding."
      accessible
      className="gap-2 rounded-xl p-3"
      style={{ backgroundColor: BRAND.board }}
    >
      <View className="flex-row items-center gap-2">
        <View style={{ backgroundColor: BRAND.boardLamp, borderRadius: 3, height: 6, width: 6 }} />
        <Display color={BRAND.boardLamp} size={13} weight="bold">
          Final whistle
        </Display>
        <View className="flex-1" />
        <Text className="text-xs" style={{ color: BRAND.boardDim }}>
          Sample
        </Text>
      </View>
      <Display color={BRAND.boardText} size={20} weight="black">
        Keen Comet is out of BONK
      </Display>
      <View className="flex-row items-end gap-4">
        <View>
          <Text className="text-xs" style={{ color: BRAND.boardDim }}>
            Them, at the exit
          </Text>
          <Display color={BRAND.boardUp} size={24} weight="black">
            +24%
          </Display>
        </View>
        <View>
          <Text className="text-xs" style={{ color: BRAND.boardDim }}>
            You, so far
          </Text>
          <Display color={BRAND.boardUp} size={24} weight="black">
            +19%
          </Display>
        </View>
        <View className="flex-1" />
        <View className="rounded-lg px-3 py-1.5" style={{ backgroundColor: BRAND.accent }}>
          <Display color={BRAND.onAccent} size={15} weight="bold">
            Sell too
          </Display>
        </View>
      </View>
    </View>
  )
}
