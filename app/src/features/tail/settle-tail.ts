import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import type { PendingTail } from '@/features/tail/tail-rules'
import {
  confirmSignature,
  findTokenTxSince,
  TxExpiredError,
  TxFailedError,
  TxNotSentError,
  TxUnknownError,
  waitForBlockhashExpiry,
} from '@/features/wallet/util/confirm-signature'

/** A tail that landed: its signature, and what the panel needs to word and report it. */
export interface TailResult {
  signature: string
  tradeId?: string
  mode?: 'buy' | 'sell'
  share?: number
}

/**
 * Waits for a sent (or possibly sent) tail of `mint` to land or provably not, and only then calls
 * `release`, after which the user may tail again. A swap still going through (TxPendingError)
 * keeps the record, so the next visit resumes it.
 *
 * With no signature, the app lost track mid-wallet: it waits out the blockhash, after which
 * nothing more can land, then looks for the swap in the owner's own history.
 */
export async function settleTail(
  client: SolanaClient,
  mint: string,
  sent: PendingTail,
  release: () => void,
  timing: { maxPolls?: number; pollMs?: number } = {},
): Promise<TailResult> {
  const { maxPolls, pollMs } = timing
  const result = (signature: string): TailResult => ({
    mode: sent.mode,
    share: sent.share,
    signature,
    tradeId: sent.tradeId,
  })
  try {
    if (!sent.signature) {
      await waitForBlockhashExpiry(client, BigInt(sent.lastValidBlockHeight), maxPolls, pollMs)
      const found =
        sent.owner && sent.minSlot
          ? await findTokenTxSince(client, sent.owner, mint, BigInt(sent.minSlot)).catch(() => undefined)
          : undefined
      if (found) {
        release()
        return result(found)
      }
      throw found === null ? new TxNotSentError() : new TxUnknownError()
    }
    await confirmSignature(client, sent.signature, BigInt(sent.lastValidBlockHeight), maxPolls, pollMs)
  } catch (err) {
    if (
      err instanceof TxFailedError ||
      err instanceof TxExpiredError ||
      err instanceof TxUnknownError ||
      err instanceof TxNotSentError
    )
      release()
    throw err
  }
  release()
  return result(sent.signature)
}
