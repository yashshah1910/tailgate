export type TxOutcome = 'confirmed' | 'failed' | 'expired' | 'pending'

export interface TxStatus {
  err?: unknown
  confirmationStatus?: string | null
}

/**
 * Where a sent transaction stands. A transaction the cluster doesn't know about once the chain is
 * past its blockhash's last valid height can never land: it is `expired`, so trying again is safe.
 * Without that height we can't tell dropped from slow, so it stays `pending`.
 */
export function txOutcome(
  status: TxStatus | null | undefined,
  blockHeight: bigint | null,
  lastValidBlockHeight: bigint | null,
): TxOutcome {
  if (status?.err) return 'failed'
  if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return 'confirmed'
  if (!status && blockHeight != null && lastValidBlockHeight != null && blockHeight > lastValidBlockHeight)
    return 'expired'
  return 'pending'
}
