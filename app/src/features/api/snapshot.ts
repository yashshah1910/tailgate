import { createMMKV } from 'react-native-mmkv'

/**
 * The last good answer to a few screens' requests, kept on the phone, so a cold start with the
 * server unreachable still shows the crew and its feed, marked as from earlier. Answers only:
 * never the session token, which stays in the Keystore.
 */
const store = createMMKV({ id: 'tailgate-snapshots' })

export function readSnapshot<T>(key: string): { data: T; at: number } | undefined {
  try {
    const raw = store.getString(key)
    return raw ? (JSON.parse(raw) as { data: T; at: number }) : undefined
  } catch {
    return undefined
  }
}

export function writeSnapshot(key: string, data: unknown) {
  store.set(key, JSON.stringify({ at: Date.now(), data }))
}

/** On sign-out: nothing of the last wallet's stays behind for the next one. */
export function clearSnapshots() {
  store.clearAll()
}
