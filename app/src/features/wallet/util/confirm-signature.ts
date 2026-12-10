import type { Signature } from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { txOutcome } from '@/features/wallet/util/tx-outcome'

/** The transaction failed on chain: nothing moved, so a fresh attempt is safe. */
export class TxFailedError extends Error {
  constructor() {
    super('The transaction failed on chain. Nothing was spent.')
  }
}

/** The network dropped the transaction and it can no longer land: a fresh attempt is safe. */
export class TxExpiredError extends Error {
  constructor() {
    super('The network dropped this transaction, so nothing was spent. You can try again.')
  }
}

/** Still in flight after the wait. It may yet land, so the caller must not send again. */
export class TxPendingError extends Error {
  constructor() {
    super('Sent, but not confirmed yet. Check the explorer before trying again.')
  }
}

/**
 * Polls until the transaction is confirmed (returns), failed or dropped (throws, safe to retry),
 * or still pending after `maxPolls` (throws TxPendingError, not safe to retry).
 * With the blockhash's last valid height, a dropped transaction is recognised within ~90 s.
 */
export async function confirmSignature(
  client: SolanaClient,
  signature: string,
  lastValidBlockHeight: bigint | null = null,
  maxPolls = 80,
  pollMs = 1500,
) {
  for (let i = 0; i < maxPolls; i++) {
    const { value } = await client.rpc
      .getSignatureStatuses([signature as Signature], { searchTransactionHistory: i % 10 === 9 })
      .send()
    const blockHeight = lastValidBlockHeight != null ? await client.rpc.getBlockHeight().send() : null
    const outcome = txOutcome(value[0], blockHeight, lastValidBlockHeight)
    if (outcome === 'confirmed') return
    if (outcome === 'failed') throw new TxFailedError()
    if (outcome === 'expired') {
      // Make sure it isn't just missing from the recent-status cache before calling it dropped.
      const { value: deep } = await client.rpc
        .getSignatureStatuses([signature as Signature], { searchTransactionHistory: true })
        .send()
      const final = txOutcome(deep[0], blockHeight, lastValidBlockHeight)
      if (final === 'confirmed') return
      if (final === 'failed') throw new TxFailedError()
      throw new TxExpiredError()
    }
    await new Promise((r) => setTimeout(r, pollMs))
  }
  throw new TxPendingError()
}

/** We don't know whether a transaction was sent (the app lost track mid-wallet). */
export class TxUnknownError extends Error {
  constructor() {
    super(
      "Tailgate lost track of your last tail while your wallet was open. It may have gone through: check your wallet's activity before tailing again.",
    )
  }
}

/**
 * For a transaction whose signature we never got back: waits until its blockhash expires, after
 * which it can't land any more, then throws TxUnknownError so the user checks their wallet.
 * Throws TxPendingError if the blockhash is still valid after `maxPolls`.
 */
export async function waitForBlockhashExpiry(
  client: SolanaClient,
  lastValidBlockHeight: bigint,
  maxPolls = 80,
  pollMs = 1500,
): Promise<never> {
  for (let i = 0; i < maxPolls; i++) {
    const height = await client.rpc.getBlockHeight().send()
    if (height > lastValidBlockHeight) throw new TxUnknownError()
    await new Promise((r) => setTimeout(r, pollMs))
  }
  throw new TxPendingError()
}
