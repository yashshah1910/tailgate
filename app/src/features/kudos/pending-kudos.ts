import { createMMKV } from 'react-native-mmkv'

const storage = createMMKV({ id: 'tailgate-kudos-pending' })

export interface PendingKudos {
  signature: string
  cluster: 'mainnet' | 'devnet'
  at: number
  /** The blockhash's last valid block height, as a decimal string. Missing in entries from older builds. */
  lastValidBlockHeight?: string
}

/**
 * A kudos whose transaction was sent but not yet recorded by the API. Kept across restarts so a
 * retry records the same transaction instead of sending SKR a second time.
 */
export function getPendingKudos(tradeId: string): PendingKudos | null {
  const raw = storage.getString(tradeId)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingKudos
  } catch {
    return null
  }
}

export function savePendingKudos(tradeId: string, pending: PendingKudos) {
  storage.set(tradeId, JSON.stringify(pending))
}

export function clearPendingKudos(tradeId: string) {
  storage.remove(tradeId)
}
