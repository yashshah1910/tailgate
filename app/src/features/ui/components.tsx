import Ionicons from '@/features/ui/ionicons'
import { Spinner } from 'heroui-native/spinner'
import { type ReactNode, useState } from 'react'
import { Image, Pressable, Text, type TextStyle, View } from 'react-native'

import { BRAND, FONT, JERSEYS } from '@/features/ui/brand'
import { formatPct, shortAddress } from '@/features/ui/format'

/**
 * GeckoTerminal's image CDN answers 403 to Android's default okhttp user agent,
 * so token logos never loaded. Any other agent string is let through.
 */
const IMAGE_HEADERS = { 'User-Agent': 'Tailgate/1.0 (Android)' }

/** FNV-1a with a final mix, so wallets that share a prefix still land on different colours. */
function hashOf(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  return h >>> 0
}

/** Condensed display type for scores, ranks, prices and titles. */
export function Display({
  children,
  size = 28,
  color = BRAND.chalk,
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
      maxFontSizeMultiplier={1.25}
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
    <View
      className={`rounded-2xl p-4 ${className}`}
      style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
    >
      {children}
    </View>
  )
}

/** A section heading inside a scrolling screen. */
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View className="flex-row items-end justify-between pt-2">
      <Display size={22}>{children}</Display>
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
  if (imageUrl && !failed)
    return (
      <Image
        onError={() => setFailed(true)}
        source={{ headers: IMAGE_HEADERS, uri: imageUrl }}
        style={{ backgroundColor: BRAND.border, borderRadius: size / 2, height: size, width: size }}
      />
    )
  // No logo: a coin in a colour of its own, so two unknown tokens never look alike.
  const color = JERSEYS[hashOf(address || symbol || '?') % JERSEYS.length]
  return (
    <View
      className="items-center justify-center"
      style={{
        backgroundColor: `${color}33`,
        borderColor: color,
        borderRadius: size / 2,
        borderWidth: 1.5,
        height: size,
        width: size,
      }}
    >
      <Display color={BRAND.chalk} size={size * 0.42}>
        {(symbol ?? '?').replace(/^\$/, '').slice(0, 2).toUpperCase()}
      </Display>
    </View>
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

/**
 * An athlete's avatar is a jersey: a team colour and initials (or a jersey number
 * for an unnamed wallet), both derived from the wallet so they never change.
 */
export function AthleteAvatar({
  wallet,
  name,
  verified = false,
  size = 40,
}: {
  wallet: string
  name: string | null
  verified?: boolean
  size?: number
}) {
  const h = hashOf(wallet)
  const color = JERSEYS[h % JERSEYS.length]
  const label = name ? initialsOf(name) : String((h % 98) + 1)
  const badge = Math.max(14, size * 0.36)
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ height: size, width: size }}>
      <View
        className="items-center justify-center"
        style={{ backgroundColor: color, borderRadius: size / 2, height: size, width: size }}
      >
        <Display color="#fff" size={size * (label.length > 1 ? 0.44 : 0.52)} weight="black">
          {label}
        </Display>
      </View>
      {verified ? (
        <View
          className="absolute items-center justify-center"
          style={{
            backgroundColor: BRAND.night,
            borderRadius: badge / 2,
            bottom: -2,
            height: badge,
            right: -2,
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
  const color = demo ? BRAND.accent : JERSEYS[hashOf(id) % JERSEYS.length]
  return (
    <View
      className="items-center justify-center"
      style={{
        backgroundColor: demo ? BRAND.accentSoft : color,
        borderBottomLeftRadius: size / 2,
        borderBottomRightRadius: size / 2,
        borderTopLeftRadius: size / 5,
        borderTopRightRadius: size / 5,
        height: size,
        width: size,
      }}
    >
      {demo ? (
        <Ionicons color={BRAND.accent} name="eye-outline" size={size * 0.46} />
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
}: {
  name: string | null
  wallet: string
  verified: boolean
  className?: string
}) {
  return (
    <View
      accessibilityLabel={`${name ?? shortAddress(wallet)}${verified ? ', Seeker verified' : ''}`}
      accessible
      className="shrink flex-row items-center gap-1"
    >
      <Text className={`shrink font-semibold ${className}`} numberOfLines={1} style={{ color: BRAND.chalk }}>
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
  const color = value == null ? BRAND.muted : good ? BRAND.up : BRAND.down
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
      <Display color={BRAND.muted} size={size}>
        —
      </Display>
    )
  const good = inverse ? value <= 0 : value >= 0
  const color = good ? BRAND.up : BRAND.down
  const pct = Math.abs(value).toFixed(Math.abs(value) >= 100 ? 0 : 1)
  return (
    <View
      accessibilityLabel={`${value >= 0 ? 'up' : 'down'} ${pct} percent`}
      accessible
      className="flex-row items-center gap-1"
    >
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
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View
      className="flex-row rounded-full p-1"
      style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            className="flex-1 items-center rounded-full py-2"
            key={o.value}
            onPress={() => onChange(o.value)}
            style={{ backgroundColor: active ? BRAND.accent : 'transparent' }}
          >
            <Text
              className="text-sm font-semibold"
              numberOfLines={1}
              style={{ color: active ? BRAND.night : BRAND.muted }}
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
        backgroundColor: active ? BRAND.accent : BRAND.card,
        borderColor: active ? BRAND.accent : BRAND.border,
        borderWidth: 1,
      }}
    >
      <Text className="text-sm font-semibold" style={{ color: active ? BRAND.night : BRAND.chalk }}>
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
}: {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  loading?: boolean
  icon?: keyof typeof Ionicons.glyphMap
  danger?: boolean
}) {
  const off = disabled || loading
  const bg =
    variant === 'primary'
      ? off && !loading
        ? BRAND.border
        : BRAND.accent
      : variant === 'secondary'
        ? BRAND.card
        : 'transparent'
  const fg =
    variant === 'primary'
      ? off && !loading
        ? BRAND.muted
        : BRAND.night
      : danger
        ? BRAND.down
        : off
          ? BRAND.muted
          : BRAND.chalk
  const pad = size === 'lg' ? 'py-4' : size === 'sm' ? 'py-2 px-4' : 'py-3 px-5'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: bg,
        borderColor: variant === 'secondary' ? BRAND.border : 'transparent',
        borderRadius: 999,
        borderWidth: variant === 'secondary' ? 1 : 0,
        opacity: pressed ? 0.8 : 1,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <View className={`flex-row items-center justify-center gap-2 ${pad}`}>
        {loading ? <Spinner color={fg} size="sm" /> : icon ? <Ionicons color={fg} name={icon} size={18} /> : null}
        <Text
          className={`font-bold ${size === 'lg' ? 'text-lg' : size === 'sm' ? 'text-sm' : 'text-base'}`}
          style={{ color: fg }}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  )
}

export function Loading({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 py-16">
      <Spinner color={BRAND.accent} />
      {label ? <Text style={{ color: BRAND.muted }}>{label}</Text> : null}
    </View>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View className="items-center gap-3 px-8 py-16">
      <Ionicons color={BRAND.down} name="cloud-offline-outline" size={32} />
      <Text className="text-center" style={{ color: BRAND.chalk }}>
        {error instanceof Error ? error.message : 'Something went wrong.'}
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
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  body: string
  children?: ReactNode
}) {
  return (
    <View className="items-center gap-3 px-8 py-16">
      <View
        className="h-16 w-16 items-center justify-center rounded-full"
        style={{ backgroundColor: BRAND.accentSoft }}
      >
        <Ionicons color={BRAND.accent} name={icon} size={30} />
      </View>
      <Display size={26} style={{ textAlign: 'center' }}>
        {title}
      </Display>
      <Text className="text-center leading-5" style={{ color: BRAND.muted }}>
        {body}
      </Text>
      {children}
    </View>
  )
}

/** CoinGecko's attribution, shown wherever its data appears. */
export function DataByCoinGecko() {
  return (
    <Text className="py-4 text-center text-xs" style={{ color: BRAND.muted }}>
      Market and wallet data by CoinGecko
    </Text>
  )
}
