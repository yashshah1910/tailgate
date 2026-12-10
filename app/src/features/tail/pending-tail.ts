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
