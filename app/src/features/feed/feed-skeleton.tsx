import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { BRAND } from '@/features/ui/brand'

const AVATAR = 44

function Bar({ width, height = 12 }: { width: number | `${number}%`; height?: number }) {
  return <View style={{ backgroundColor: BRAND.border, borderRadius: height / 2, height, width }} />
}

/** Placeholder posts shaped like FeedCard, pulsing gently while the feed loads. */
export function FeedSkeleton() {
  const reduced = useReducedMotion()
  const pulse = useSharedValue(1)
  useEffect(() => {
    if (!reduced) pulse.value = withRepeat(withTiming(0.45, { duration: 800 }), -1, true)
  }, [pulse, reduced])
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }))

  return (
    <Animated.View accessibilityLabel="Loading trades" style={style}>
      {[0, 1, 2, 3].map((i) => (
        <View className="gap-3 px-4 py-4" key={i} style={{ borderBottomColor: BRAND.border, borderBottomWidth: 1 }}>
          <View className="flex-row items-center gap-3">
            <View style={{ backgroundColor: BRAND.border, borderRadius: AVATAR / 2, height: AVATAR, width: AVATAR }} />
            <View className="flex-1 gap-2">
              <Bar width="40%" height={14} />
              <Bar width="65%" />
            </View>
          </View>
          <View
            className="flex-row items-center gap-3 rounded-2xl px-3 py-3"
            style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1, marginLeft: AVATAR + 12 }}
          >
            <View style={{ backgroundColor: BRAND.border, borderRadius: 18, height: 36, width: 36 }} />
            <View className="flex-1 gap-2">
              <Bar width="35%" height={16} />
              <Bar width="60%" />
            </View>
            <Bar width={56} height={20} />
          </View>
        </View>
      ))}
    </Animated.View>
  )
}
