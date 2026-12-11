import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { apiFetch } from '@/features/api/api-client'

const storage = createMMKV({ id: 'tailgate-push' })
const TOKEN_KEY = 'expoPushToken'

export type PushStatus = 'on' | 'denied' | 'unavailable'

/** Crew trades arrive as banners even while the app is open. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

/**
 * Expo push needs an EAS project id (and, on Android, Firebase credentials in the build).
 * A build without them can't receive pushes, so registration is skipped and the app says so.
 */
function projectId(): string | null {
  const fromExtra = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId
  return fromExtra ?? Constants.easConfig?.projectId ?? null
}

/** The token this device registered with the API, so sign-out can remove it. */
export function registeredPushToken() {
  return storage.getString(TOKEN_KEY) ?? null
}

export function forgetPushToken() {
  storage.remove(TOKEN_KEY)
}

/** Asks once for permission, then registers this device for crew trade notifications. */
export async function registerForPush(sessionToken: string): Promise<PushStatus> {
  const id = projectId()
  if (!Device.isDevice && Platform.OS === 'ios') return 'unavailable'
  if (!id) return 'unavailable'

  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('crew-trades', {
      importance: AndroidImportance.DEFAULT,
      name: 'Crew trades',
    })

  let { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status
  if (status !== 'granted') return 'denied'

  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: id })
    if (registeredPushToken() !== data) {
      await apiFetch('/push', { body: { token: data }, token: sessionToken })
      storage.set(TOKEN_KEY, data)
    }
    return 'on'
  } catch {
    // Most often: no Firebase credentials in this Android build.
    return 'unavailable'
  }
}

/** Where a notification about a crewmate's trade should open. */
export function routeForNotification(data: unknown) {
  const d = data as
    | {
        token?: unknown
        crewId?: unknown
        side?: unknown
        tradeId?: unknown
        at?: unknown
        price?: unknown
        exit?: unknown
        practice?: unknown
      }
    | undefined
  // A trader you practised copying got out: your practice tails are on Me, not a Buy sheet.
  if (d?.practice === 1) return { params: {}, pathname: '/me' as const }
  if (typeof d?.token !== 'string') return null
  return {
    params: {
      mint: d.token,
      ...(typeof d.crewId === 'string' ? { crew: d.crewId } : {}),
      ...(d.side === 'sell' ? { side: 'sell' } : {}),
      // The crewmate's trade itself, so the sheet opens ready to tail it rather than as a plain buy.
      ...(typeof d.tradeId === 'string' ? { trade: d.tradeId } : {}),
      // When it happened: a push opened a day later is a plain buy, not a tail.
      ...(typeof d.at === 'number' ? { at: String(d.at) } : {}),
      // Their price, so a push opened after a big move offers a plain buy rather than a chase.
      ...(typeof d.price === 'number' ? { price: String(d.price) } : {}),
      // A trader's exit from a position you tailed: the screen reads as a sale.
      ...(d.exit === 1 ? { exit: '1' } : {}),
    },
    pathname: '/token/[mint]' as const,
  }
}
