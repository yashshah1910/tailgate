import { createMMKV } from 'react-native-mmkv'

import type { PendingTail } from '@/features/tail/tail-rules'

const storage = createMMKV({ id: 'tailgate-tail-pending' })

export type { PendingTail } from '@/features/tail/tail-rules'

/**
 * A tail swap that was sent but isn't confirmed or dropped yet. While one exists for a token the
 * Tail button stays hidden, so a slow confirmation can never lead to paying twice.
 */
export function getPendingTail(mint: string): PendingTail | null {
  const raw = storage.getString(mint)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingTail
  } catch {
    return null
  }
}

export function savePendingTail(mint: string, pending: PendingTail) {
  storage.set(mint, JSON.stringify(pending))
}

export function clearPendingTail(mint: string) {
  storage.remove(mint)
}

/** Tokens whose tail is being prepared right now, before anything is saved. */
const starting = new Set<string>()

/**
 * Claims the right to start a tail of `mint`. Checked and taken in one synchronous step, so a
 * double tap, or a second panel, can't both get past it while the first is still awaiting the
 * wallet, a balance check or a quote. False when a tail is already starting or pending.
 */
export function claimTail(mint: string) {
  if (starting.has(mint) || getPendingTail(mint)) return false
  starting.add(mint)
  return true
}

export function releaseTailClaim(mint: string) {
  starting.delete(mint)
}
