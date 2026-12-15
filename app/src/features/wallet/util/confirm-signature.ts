import { address, type Signature } from '@solana/kit'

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

/** Polls in a row the RPC may fail before confirming gives up and reports the error. */
const MAX_MISSED_POLLS = 5

/**
 * Polls until the transaction is confirmed (returns), failed or dropped (throws, safe to retry),
 * or still pending after `maxPolls` (throws TxPendingError, not safe to retry).
 * With the blockhash's last valid height, a dropped transaction is recognised within ~90 s.
 */
export async function confirmSignature(
  client: SolanaClient,
  signature: string,
  lastValidBlockHeight: bigint | null = null,
  maxPolls = 60,
  pollMs = 2000,
) {
  let misses = 0
  for (let i = 0; i < maxPolls; i++) {
    let value: Awaited<ReturnType<ReturnType<SolanaClient['rpc']['getSignatureStatuses']>['send']>>['value']
    let blockHeight: bigint | null
    try {
      ;({ value } = await client.rpc
        .getSignatureStatuses([signature as Signature], { searchTransactionHistory: i % 10 === 9 })
        .send())
      // The block height only matters once the blockhash could have run out, so read it every 4th
      // poll: about 40 calls a minute in all, well inside the RPC limit.
      blockHeight = lastValidBlockHeight != null && i % 4 === 3 ? await client.rpc.getBlockHeight().send() : null
      misses = 0
    } catch (err) {
      // Coming back from the wallet, the phone's network can take a moment to return: a failed
      // poll says nothing about the transaction, so keep polling unless the RPC stays unreachable.
      if (++misses >= MAX_MISSED_POLLS) throw err
      await new Promise((r) => setTimeout(r, pollMs))
      continue
    }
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

/** The wallet history shows no such transaction once its blockhash expired: nothing was spent. */
export class TxNotSentError extends Error {
  constructor() {
    super("Your last tail didn't go out, so nothing was spent. You can tail again.")
  }
}

/**
 * Waits until the chain passes a blockhash's last valid height, after which a transaction built on
 * it can no longer land. Throws TxPendingError if it is still valid after `maxPolls`.
 */
export async function waitForBlockhashExpiry(
  client: SolanaClient,
  lastValidBlockHeight: bigint,
  maxPolls = 60,
  pollMs = 2500,
) {
  for (let i = 0; i < maxPolls; i++) {
    const height = await client.rpc.getBlockHeight().send()
    if (height > lastValidBlockHeight) return
    await new Promise((r) => setTimeout(r, pollMs))
  }
  throw new TxPendingError()
}

interface TokenBalanceRow {
  mint: string
  owner?: string
}

/**
 * The newest successful transaction `owner` signed from slot `minSlot` on that touched their
 * `mint` balance. Null only when the history provably reaches back past `minSlot` without one;
 * undefined when it couldn't be read that far, so the caller must not claim nothing was sent.
 * Slots come from the chain, so a phone clock that runs fast or slow can't skew the answer.
 */
export async function findTokenTxSince(
  client: SolanaClient,
  owner: string,
  mint: string,
  minSlot: bigint,
  pages = 3,
  pageSize = 20,
): Promise<string | null | undefined> {
  const candidates: { signature: Signature }[] = []
  let before: string | undefined
  let reachedOlder = false
  for (let page = 0; page < pages && !reachedOlder; page++) {
    const sigs = await client.rpc
      .getSignaturesForAddress(address(owner), { limit: pageSize, ...(before ? { before: before as never } : {}) })
      .send()
    for (const s of sigs) {
      if (BigInt(s.slot) < minSlot) {
        reachedOlder = true
        break
      }
      if (!s.err) candidates.push({ signature: s.signature })
    }
    if (sigs.length < pageSize) reachedOlder = true
    before = sigs.length ? String(sigs[sigs.length - 1]!.signature) : undefined
  }
  let unreadable = false
  for (const s of candidates) {
    // Version 1 transactions exist on mainnet now; an RPC that doesn't know them yet is asked for 0.
    const read = (maxSupportedTransactionVersion: 0 | 1) =>
      client.rpc
        .getTransaction(s.signature, {
          commitment: 'confirmed',
          encoding: 'jsonParsed',
          maxSupportedTransactionVersion,
        })
        .send()
    const tx = (await read(1).catch(() => read(0))) as unknown as {
      meta: { preTokenBalances?: TokenBalanceRow[]; postTokenBalances?: TokenBalanceRow[] } | null
      transaction?: { message?: { accountKeys?: { pubkey: string; signer: boolean }[] } }
    } | null
    // Not indexed yet, or the node lags: this one might be the tail, so "not sent" can't be claimed.
    if (!tx) {
      unreadable = true
      continue
    }
    // Signed by the owner: a token someone else sent them (airdrop spam) is not their tail.
    const signed = tx?.transaction?.message?.accountKeys?.some((k) => k.signer && String(k.pubkey) === owner)
    const rows = [...(tx?.meta?.preTokenBalances ?? []), ...(tx?.meta?.postTokenBalances ?? [])]
    if (signed && rows.some((b) => b.mint === mint && b.owner === owner)) return String(s.signature)
  }
  return reachedOlder && !unreadable ? null : undefined
}
