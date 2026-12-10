import { useState } from 'react'
import { Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import type { TokenSheet } from '@/features/api/api-types'
import { BRAND } from '@/features/ui/brand'

const HEIGHT = 180
const PAD = 8

/**
 * A 7-day close-price line (CoinGecko OHLCV) with the crew's entries and exits on it:
 * the "segment map" of who got in where.
 */
export function PriceChart({ chart, entries }: { chart: TokenSheet['chart']; entries: TokenSheet['entries'] }) {
  const [width, setWidth] = useState(0)
  if (chart.length < 2)
    return (
      <View className="items-center justify-center" style={{ height: HEIGHT }}>
        <Text className="text-sm" style={{ color: BRAND.graphite }}>
          Not enough trading history to draw a chart yet.
        </Text>
      </View>
    )

  const t0 = chart[0]!.t
  const t1 = chart[chart.length - 1]!.t
  const prices = chart.map((p) => p.close)
  // Log scale keeps small caps readable when the range is wide.
  const lo = Math.log(Math.min(...prices))
  const hi = Math.log(Math.max(...prices))
  const span = hi - lo || 1
  const x = (t: number) => PAD + ((t - t0) / (t1 - t0 || 1)) * (width - 2 * PAD)
  const y = (p: number) => PAD + (1 - (Math.log(p) - lo) / span) * (HEIGHT - 2 * PAD)

  // A fill price differs from the hourly close, so a dot drawn at it floats off the line.
  // Dots mark *when* a crewmate traded; they sit on the line at that time.
  const closeAt = (t: number) => {
    const j = chart.findIndex((p) => p.t >= t)
    if (j <= 0) return chart[j === 0 ? 0 : chart.length - 1]!.close
    const a = chart[j - 1]!
    const b = chart[j]!
    return a.close + ((b.close - a.close) * (t - a.t)) / (b.t - a.t || 1)
  }

  const line = chart.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.close).toFixed(1)}`).join(' ')
  const area = `${line} L${x(t1)},${HEIGHT} L${x(t0)},${HEIGHT} Z`
  const up = chart[chart.length - 1]!.close >= chart[0]!.close

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
      {width > 0 ? (
        <Svg height={HEIGHT} width={width}>
          <Defs>
            <LinearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={up ? BRAND.up : BRAND.down} stopOpacity={0.25} />
              <Stop offset="1" stopColor={up ? BRAND.up : BRAND.down} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={area} fill="url(#fill)" />
          <Path d={line} fill="none" stroke={up ? BRAND.up : BRAND.down} strokeWidth={2} />
          {entries
            .filter((e) => e.at >= t0 && e.at <= t1 + 4 * 3600_000)
            .map((e, i) => (
              <Circle
                cx={x(Math.min(e.at, t1))}
                cy={y(closeAt(Math.min(e.at, t1)))}
                fill={e.side === 'buy' ? BRAND.accent : BRAND.ground}
                key={`${e.wallet}-${e.at}-${i}`}
                r={5}
                stroke={e.side === 'buy' ? BRAND.ground : BRAND.accent}
                strokeWidth={2}
              />
            ))}
        </Svg>
      ) : null}
    </View>
  )
}
