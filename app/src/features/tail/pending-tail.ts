import { createMMKV } from 'react-native-mmkv'

import type { PendingTail } from '@/features/tail/tail-rules'

const storage = createMMKV({ id: 'tailgate-tail-pending' })

export type { PendingTail } from '@/features/tail/tail-rules'

/**
 * A tail swap that was sent but isn't confirmed or dropped yet. While one exists for a token the
 * Tail button stays hidden, so a slow confirmation can never lead to paying twice. Keyed by
 * `${wallet}:${mint}`, so each wallet signed in on this phone has its own.
 */
export function getPendingTail(key: string): PendingTail | null {
  const raw = storage.getString(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingTail
  } catch {
    return null
  }
}

export function savePendingTail(key: string, pending: PendingTail) {
  storage.set(key, JSON.stringify(pending))
}

export function clearPendingTail(key: string) {
  storage.remove(key)
}

/** Tokens whose tail is being prepared right now, before anything is saved. */
const starting = new Set<string>()

/**
 * Claims the right to start a tail for `key` (wallet and token). Checked and taken in one synchronous step, so a
 * double tap, or a second panel, can't both get past it while the first is still awaiting the
 * wallet, a balance check or a quote. False when a tail is already starting or pending.
 */
export function claimTail(key: string) {
  if (starting.has(key) || getPendingTail(key)) return false
  starting.add(key)
  return true
}

export function releaseTailClaim(key: string) {
  starting.delete(key)
}
