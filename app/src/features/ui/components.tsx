import Ionicons from '@/features/ui/ionicons'
import { Spinner } from 'heroui-native/spinner'
import { type ReactNode, useState } from 'react'
import { Image, Linking, Pressable, Text, type TextStyle, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { BRAND, FONT, JERSEYS } from '@/features/ui/brand'
import { FLAT_PCT, formatPct, shortAddress, spokenPct } from '@/features/ui/format'
import { hashOf, jerseyOf, useJerseys } from '@/features/ui/jerseys'

export { jerseyOf, useJerseys }

/**
 * GeckoTerminal's image CDN answers 403 to Android's default okhttp user agent,
 * so token logos never loaded. Any other agent string is let through.
 */
const IMAGE_HEADERS = { 'User-Agent': 'Tailgate/1.0 (Android)' }

/** Condensed display type for scores, ranks, prices and titles. */
export function Display({
  children,
  size = 28,
  color = BRAND.ink,
  weight = 'bold',
  style,
  numberOfLines,
  selectable,
}: {
  children: ReactNode
  size?: number
  color?: string
  weight?: 'semi' | 'bold' | 'black'
  style?: TextStyle
  numberOfLines?: number
  selectable?: boolean
}) {
  const fontFamily = weight === 'black' ? FONT.displayBlack : weight === 'semi' ? FONT.displaySemi : FONT.display
  return (
    <Text
      // Display type is already huge; let it grow a little with the system font size, not overflow.
      maxFontSizeMultiplier={1.6}
      numberOfLines={numberOfLines}
      selectable={selectable}
      style={[
        { color, fontFamily, fontSize: size, includeFontPadding: false, lineHeight: Math.round(size * 1.12) },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <View className={`p-4 ${className}`} style={{ backgroundColor: BRAND.stock, borderRadius: 10 }}>
      {children}
    </View>
  )
}

/**
 * A ticket stub: the main part, a perforation with a notch bitten out at each end, and the
 * stub. Feed posts are tickets because you can tail them.
 */
export function Ticket({
  children,
  stub,
  stripe,
  stubWidth = 108,
}: {
  children: ReactNode
  stub: ReactNode
  /** A team colour down the left edge. */
  stripe?: string
  stubWidth?: number
}) {
  const notch = 9
  const hole = {
    backgroundColor: BRAND.ground,
    borderRadius: notch,
    height: notch * 2,
    left: 0,
    position: 'absolute' as const,
    width: notch * 2,
  }
  return (
    <View style={{ backgroundColor: BRAND.stock, borderRadius: 12, flexDirection: 'row', overflow: 'hidden' }}>
      {stripe ? <View style={{ backgroundColor: stripe, width: 6 }} /> : null}
      <View style={{ flex: 1, padding: 14 }}>{children}</View>
      {/* The perforation: a notch bitten out of each edge and a dashed tear line between. */}
      <View style={{ width: notch * 2 }}>
        <View style={{ ...hole, top: -notch }} />
        <View
          style={{
            alignItems: 'center',
            bottom: notch,
            gap: 5,
            left: notch - 1,
            overflow: 'hidden',
            position: 'absolute',
            top: notch,
            width: 2,
          }}
        >
          {Array.from({ length: 40 }, (_, k) => (
            <View key={k} style={{ backgroundColor: BRAND.rule, height: 5, width: 2 }} />
          ))}
        </View>
        <View style={{ ...hole, bottom: -notch }} />
      </View>
      <View
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 8,
          paddingVertical: 12,
          width: stubWidth,
        }}
      >
        {stub}
      </View>
    </View>
  )
}

/** A section heading inside a scrolling screen. */
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View className="flex-row items-end justify-between pt-3">
      <Display size={28} weight="black">
        {children}
      </Display>
      {right}
    </View>
  )
}

export function TokenAvatar({
  imageUrl,
  symbol,
  address = '',
  size = 40,
}: {
  imageUrl: string | null
  symbol: string | null
  address?: string
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  if (SOL_ADDRESSES.has(address) || (!address && symbol === 'SOL')) return <SolMark size={size} />
  if (imageUrl && !failed)
    return (
      <Image
        onError={() => setFailed(true)}
        source={{ headers: IMAGE_HEADERS, uri: imageUrl }}
        style={{ backgroundColor: BRAND.rule, borderRadius: size / 2, height: size, width: size }}
      />
    )
  // No logo: a coin in a colour of its own, so two unknown tokens never look alike.
  const color = JERSEYS[hashOf(address || symbol || '?') % JERSEYS.length]
  return (
    <View
      className="items-center justify-center"
      style={{
        backgroundColor: color,
        borderRadius: size / 2,
        height: size,
        width: size,
      }}
    >
      <Display color="#fff" size={size * 0.42}>
        {(symbol ?? '?').replace(/^\$/, '').slice(0, 2).toUpperCase()}
      </Display>
    </View>
  )
}

/** Wrapped SOL's mint, and the system program address some indexers use for native SOL. */
const SOL_ADDRESSES = new Set(['So11111111111111111111111111111111111111112', '11111111111111111111111111111111'])

/** SOL's own mark, bundled: the most common holding shouldn't depend on a logo download. */
function SolMark({ size }: { size: number }) {
  return (
    <Svg accessibilityLabel="SOL" height={size} viewBox="0 0 100 100" width={size}>
      <Defs>
        <LinearGradient id="sol" x1="0" x2="1" y1="1" y2="0">
          <Stop offset="0" stopColor="#9945FF" />
          <Stop offset="1" stopColor="#14F195" />
        </LinearGradient>
      </Defs>
      <Circle cx="50" cy="50" fill="#15171D" r="50" />
      <Path d="M33 28 H80 L69 39 H22 Z" fill="url(#sol)" />
      <Path d="M22 45 H69 L80 56 H33 Z" fill="url(#sol)" />
      <Path d="M33 62 H80 L69 73 H22 Z" fill="url(#sol)" />
    </Svg>
  )
}

/** Up to two letters for an athlete: "Demo trader A" is A, "Sunday Degen" is SD. */
export function initialsOf(name: string) {
  const words = name
    .replace(/\.skr$/i, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
  const last = words[words.length - 1] ?? ''
  if (words.length > 1 && last.length <= 2) return last.toUpperCase()
  // One word: two letters, so a lone "O" never reads as a zero.
  if (words.length === 1) return last.slice(0, 2).toUpperCase()
  return words
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

/** A basketball jersey's outline in a 100×100 box: straps, armholes and a scoop neck. */
const JERSEY_PATH = 'M29 3 L40 3 Q50 20 60 3 L71 3 Q73 24 90 31 L90 97 L10 97 L10 31 Q27 24 29 3 Z'

/** An athlete's shirt number, 1 to 99, derived from the wallet. */
export function jerseyNumber(wallet: string) {
  return (hashOf(wallet) % 98) + 1
}

/**
 * An athlete's avatar is their jersey: a team colour with their initials (or, for an unnamed
 * wallet, a number) where the shirt number goes. Both come from the wallet, so they never change.
 */
export function AthleteAvatar({
  wallet,
  name,
  verified = false,
  size = 40,
  away = false,
  label: lettering,
}: {
  wallet: string
  name: string | null
  verified?: boolean
  size?: number
  /** The away kit: a white jersey with numbers in the team colour, for use on the team colour. */
  away?: boolean
  /** Lettering to print instead of initials or a number, e.g. "YOU" on your own row. */
  label?: string
}) {
  const h = hashOf(wallet)
  const team = useJerseys()(wallet)
  const color = away ? '#fff' : team
  const label = lettering ?? (name ? initialsOf(name) : String((h % 98) + 1))
  const badge = Math.max(14, size * 0.38)
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ height: size, width: size }}>
      <Svg height={size} viewBox="0 0 100 100" width={size}>
        <Path d={JERSEY_PATH} fill={color} />
        {/* Neck and armhole trim, so the shape reads as a jersey even when small. */}
        <Path
          d="M40 3 Q50 20 60 3 M71 3 Q73 24 90 31 M29 3 Q27 24 10 31"
          fill="none"
          stroke={away ? team : '#fff'}
          strokeOpacity={0.6}
          strokeWidth={5}
        />
      </Svg>
      <View style={{ alignItems: 'center', left: 0, position: 'absolute', right: 0, top: size * 0.36 }}>
        <Display
          color={away ? team : '#fff'}
          size={size * (label.length > 2 ? 0.32 : label.length > 1 ? 0.42 : 0.5)}
          weight="black"
        >
          {label}
        </Display>
      </View>
      {verified ? (
        <View
          className="absolute items-center justify-center"
          style={{
            backgroundColor: BRAND.stock,
            borderRadius: badge / 2,
            bottom: -2,
            height: badge,
            right: -3,
            width: badge,
          }}
        >
          <Ionicons color={BRAND.accent} name="checkmark-circle" size={badge - 2} />
        </View>
      ) : null}
    </View>
  )
}

/** A crew's crest: its initials on a shield-like tile in a colour of its own. */
export function CrewCrest({
  id,
  name,
  demo = false,
  size = 44,
}: {
  id: string
  name: string
  demo?: boolean
  size?: number
}) {
  const color = demo ? BRAND.ink : JERSEYS[hashOf(id) % JERSEYS.length]
  return (
    <View
      className="items-center justify-center"
      style={{
        backgroundColor: color,
        borderBottomLeftRadius: size / 2,
        borderBottomRightRadius: size / 2,
        borderTopLeftRadius: size / 5,
        borderTopRightRadius: size / 5,
        height: size,
        width: size,
      }}
    >
      {demo ? (
        <Ionicons color="#fff" name="eye-outline" size={size * 0.46} />
      ) : (
        <Display color="#fff" size={size * 0.44} weight="black">
          {initialsOf(name)}
        </Display>
      )}
    </View>
  )
}

/** A name with the Seeker check when the athlete is verified by Genesis Token. */
export function AthleteName({
  name,
  wallet,
  verified,
  className = '',
  color = BRAND.ink,
}: {
  name: string | null
  wallet: string
  verified: boolean
  className?: string
  /** Text colour; the scoreboard sets its own. */
  color?: string
}) {
  return (
    <View
      accessibilityLabel={`${name ?? shortAddress(wallet)}${verified ? ', Seeker verified' : ''}`}
      accessible
      className="shrink flex-row items-center gap-1"
    >
      <Text className={`shrink font-semibold ${className}`} numberOfLines={1} style={{ color }}>
        {name ?? shortAddress(wallet)}
      </Text>
      {verified ? <Ionicons color={BRAND.accent} name="checkmark-circle" size={14} /> : null}
    </View>
  )
}

/**
 * A % change, green when it is good news for the trader: a rise after a buy,
 * or a fall after a sell (`inverse`), since that means they got out in time.
 */
export function ChangeText({
  value,
  className = '',
  inverse = false,
}: {
  value: number | null
  className?: string
  inverse?: boolean
}) {
  const good = value != null && (inverse ? value <= 0 : value >= 0)
  const color = value == null ? BRAND.graphite : good ? BRAND.up : BRAND.down
  return (
    <Text className={`font-semibold ${className}`} style={{ color }}>
      {formatPct(value)}
    </Text>
  )
}

/**
 * A scoreboard-style move: the arrow says which way the price went, the colour says
 * whether that was good for the trader (a fall after a sell is a good exit).
 */
export function Move({
  value,
  inverse = false,
  size = 30,
}: {
  value: number | null
  inverse?: boolean
  size?: number
}) {
  if (value == null || !Number.isFinite(value))
    return (
      <Display color={BRAND.graphite} size={size}>
        —
      </Display>
    )
  // A move that rounds to 0.0% is flat: grey, no caret, never a red or green "0.0%".
  if (Math.abs(value) < FLAT_PCT)
    return (
      <View accessibilityLabel="no change" accessible>
        <Display color={BRAND.graphite} size={size}>
          0.0%
        </Display>
      </View>
    )
  // After a sell, the price moving either way isn't a win or a loss of theirs: shown in ink, with the
  // caption ("missed" / "dodged") saying what it meant. Never a red up-arrow.
  const color = inverse ? BRAND.ink : value >= 0 ? BRAND.up : BRAND.down
  // One decimal, like the podium and tables, so the same week reads the same everywhere.
  const pct = Math.abs(value).toFixed(Math.abs(value) >= 1000 ? 0 : 1)
  return (
    <View accessibilityLabel={spokenPct(value)} accessible className="flex-row items-center gap-1">
      <Ionicons color={color} name={value >= 0 ? 'caret-up' : 'caret-down'} size={size * 0.55} />
      <Display color={color} size={size}>
        {`${pct}%`}
      </Display>
    </View>
  )
}

/** A row of mutually exclusive options, like a scoreboard's period selector. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  /** `spoken` is what a screen reader says for the option, when the label alone is terse. */
  options: { value: T; label: string; spoken?: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      className="flex-row p-1"
      style={{ backgroundColor: BRAND.ground, borderRadius: 10 }}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <Pressable
            accessibilityLabel={o.spoken ?? o.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: active, selected: active }}
            className="flex-1 items-center py-2"
            key={o.value}
            onPress={() => onChange(o.value)}
            style={{ backgroundColor: active ? BRAND.ink : 'transparent', borderRadius: 8 }}
          >
            <Text
              className="text-sm font-semibold"
              numberOfLines={1}
              style={{ color: active ? BRAND.stock : BRAND.graphite }}
            >
              {o.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** A small selectable chip, e.g. an amount or a crew. */
export function Pill({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      className="rounded-full px-4 py-2"
      onPress={onPress}
      style={{
        backgroundColor: active ? BRAND.ink : BRAND.stock,
        borderColor: active ? BRAND.ink : BRAND.rule,
        borderWidth: 1,
      }}
    >
      <Text className="text-sm font-semibold" style={{ color: active ? BRAND.stock : BRAND.ink }}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Tailgate's button: maize for the main action, outlined or bare for the rest. */
export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  danger = false,
  accessibilityLabel,
}: {
  label: string
  /** When the visible label alone is ambiguous, e.g. a row of "Scout" buttons. */
  accessibilityLabel?: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  loading?: boolean
  icon?: keyof typeof Ionicons.glyphMap
  danger?: boolean
}) {
  const off = disabled || loading
  const bg = variant === 'primary' ? (off && !loading ? BRAND.rule : danger ? BRAND.down : BRAND.accent) : 'transparent'
  const fg =
    variant === 'primary'
      ? off && !loading
        ? BRAND.graphite
        : BRAND.onAccent
      : danger
        ? BRAND.down
        : off
          ? BRAND.graphite
          : BRAND.ink
  const pad = size === 'lg' ? 'py-4' : size === 'sm' ? 'py-2 px-4' : 'py-3 px-5'
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: bg,
        borderColor: variant === 'secondary' ? (off ? BRAND.rule : BRAND.ink) : 'transparent',
        borderRadius: size === 'sm' ? 8 : 12,
        borderWidth: variant === 'secondary' ? 1.5 : 0,
        opacity: pressed ? 0.8 : 1,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <View className={`flex-row items-center justify-center gap-2 ${pad}`}>
        {loading ? <Spinner color={fg} size="sm" /> : icon ? <Ionicons color={fg} name={icon} size={18} /> : null}
        {size === 'sm' ? (
          <Text className="text-sm font-bold" style={{ color: fg }}>
            {label}
          </Text>
        ) : (
          <Display color={fg} size={size === 'lg' ? 24 : 20}>
            {label}
          </Display>
        )}
      </View>
    </Pressable>
  )
}

export function Loading({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 py-16">
      <Spinner color={BRAND.accent} />
      {label ? <Text style={{ color: BRAND.graphite }}>{label}</Text> : null}
    </View>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View className="items-center gap-3 px-8 py-16">
      <Ionicons color={BRAND.down} name="cloud-offline-outline" size={32} />
      <Text className="text-center" style={{ color: BRAND.ink }}>
        {error instanceof Error ? error.message : "Tailgate couldn't load this. Try again in a minute."}
      </Text>
      {onRetry ? <ActionButton label="Try again" onPress={onRetry} size="sm" variant="secondary" /> : null}
    </View>
  )
}

export function EmptyState({
  icon,
  title,
  body,
  children,
  compact,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  body: string
  children?: ReactNode
  /** Inside a screen with other content above it, rather than filling it. */
  compact?: boolean
}) {
  return (
    <View className="items-center gap-3 px-8" style={{ paddingVertical: compact ? 20 : 64 }}>
      <View
        className="h-16 w-16 items-center justify-center"
        style={{ backgroundColor: BRAND.accentSoft, borderRadius: 14 }}
      >
        <Ionicons color={BRAND.accent} name={icon} size={30} />
      </View>
      <Display size={30} style={{ textAlign: 'center' }} weight="black">
        {title}
      </Display>
      <Text className="text-center leading-5" style={{ color: BRAND.graphite }}>
        {body}
      </Text>
      {children}
    </View>
  )
}

/** CoinGecko's attribution, in the hackathon's required wording, wherever its data appears. */
/** `compact` sits in a header, right-aligned, where a long list's footer would rarely be seen. */
export function DataByCoinGecko({ compact = false }: { compact?: boolean } = {}) {
  return (
    <Pressable
      accessibilityHint="Opens CoinGecko's API page"
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => void Linking.openURL('https://www.coingecko.com/en/api')}
      style={compact ? { alignSelf: 'flex-end', marginRight: 16 } : undefined}
    >
      <Text className={compact ? 'pb-2 text-xs' : 'py-4 text-center text-xs'} style={{ color: BRAND.graphite }}>
        Data by CoinGecko API
      </Text>
    </Pressable>
  )
}
