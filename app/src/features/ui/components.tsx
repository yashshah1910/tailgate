import Ionicons from '@expo/vector-icons/Ionicons'
import { Button } from 'heroui-native/button'
import { Spinner } from 'heroui-native/spinner'
import { type ReactNode, useState } from 'react'
import { Image, Text, View } from 'react-native'

import { BRAND } from '@/features/ui/brand'
import { formatPct, shortAddress } from '@/features/ui/format'

/**
 * GeckoTerminal's image CDN answers 403 to Android's default okhttp user agent,
 * so token logos never loaded. Any other agent string is let through.
 */
const IMAGE_HEADERS = { 'User-Agent': 'Tailgate/1.0 (Android)' }

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <View
      className={`rounded-3xl p-4 ${className}`}
      style={{ backgroundColor: BRAND.card, borderColor: BRAND.border, borderWidth: 1 }}
    >
      {children}
    </View>
  )
}

export function TokenAvatar({
  imageUrl,
  symbol,
  size = 40,
}: {
  imageUrl: string | null
  symbol: string | null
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
  return (
    <View
      className="items-center justify-center"
      style={{ backgroundColor: BRAND.border, borderRadius: size / 2, height: size, width: size }}
    >
      <Text className="font-bold text-white" style={{ fontSize: size * 0.32 }}>
        {(symbol ?? '?').slice(0, 3)}
      </Text>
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
    <View className="flex-row items-center gap-1">
      <Text className={`font-semibold text-white ${className}`} numberOfLines={1}>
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

export function Pill({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Text
      className="overflow-hidden rounded-full px-4 py-2 text-sm font-semibold"
      onPress={onPress}
      style={{
        backgroundColor: active ? BRAND.accent : BRAND.card,
        color: active ? '#000' : '#fff',
        borderColor: BRAND.border,
        borderWidth: 1,
      }}
    >
      {label}
    </Text>
  )
}

export function Loading({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 py-16">
      <Spinner />
      {label ? <Text className="text-neutral-400">{label}</Text> : null}
    </View>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View className="items-center gap-3 py-16">
      <Ionicons color={BRAND.down} name="cloud-offline-outline" size={32} />
      <Text className="text-center text-neutral-300">
        {error instanceof Error ? error.message : 'Something went wrong.'}
      </Text>
      {onRetry ? (
        <Button onPress={onRetry} size="sm" variant="secondary">
          <Button.Label>Try again</Button.Label>
        </Button>
      ) : null}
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
    <View className="items-center gap-3 px-6 py-16">
      <Ionicons color={BRAND.accent} name={icon} size={36} />
      <Text className="text-center text-lg font-bold text-white">{title}</Text>
      <Text className="text-center text-neutral-400">{body}</Text>
      {children}
    </View>
  )
}

/** CoinGecko's attribution, shown wherever its data appears. */
export function DataByCoinGecko() {
  return <Text className="py-3 text-center text-xs text-neutral-500">Market and wallet data by CoinGecko</Text>
}
