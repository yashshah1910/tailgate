import { describe, expect, it } from 'vitest'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import {
  confirmSignature,
  findTokenTxSince,
  TxExpiredError,
  TxFailedError,
  TxPendingError,
  waitForBlockhashExpiry,
} from '@/features/wallet/util/confirm-signature'

type Status = { err?: unknown; confirmationStatus?: string } | null

/** A fake RPC: statuses and block heights are served in order, the last one repeating. */
function rpc({ recent, deep = recent, heights }: { recent: Status[]; deep?: Status[]; heights: bigint[] }) {
  let r = 0
  let d = 0
  let h = 0
  const calls = { deep: 0 }
  const send = <T>(value: T) => ({ send: async () => value })
  const client = {
    rpc: {
      getBlockHeight: () => send(heights[Math.min(h++, heights.length - 1)]!),
      getSignatureStatuses: (_: unknown, opts: { searchTransactionHistory: boolean }) => {
        if (opts.searchTransactionHistory) {
          calls.deep++
          return send({ value: [deep[Math.min(d++, deep.length - 1)]] })
        }
        return send({ value: [recent[Math.min(r++, recent.length - 1)]] })
      },
    },
  } as unknown as SolanaClient
  return { calls, client }
}

describe('confirmSignature', () => {
  it('returns once the transaction is confirmed', async () => {
    const { client } = rpc({ heights: [10n], recent: [null, { confirmationStatus: 'confirmed' }] })
    await expect(confirmSignature(client, 'sig', 20n, 5, 0)).resolves.toBeUndefined()
  })

  it('throws TxFailedError for an on-chain error', async () => {
    const { client } = rpc({ heights: [10n], recent: [{ confirmationStatus: 'confirmed', err: 'boom' }] })
    await expect(confirmSignature(client, 'sig', 20n, 5, 0)).rejects.toBeInstanceOf(TxFailedError)
  })

  it('checks full history before calling a transaction dropped', async () => {
    const { client, calls } = rpc({ deep: [null], heights: [21n], recent: [null] })
    await expect(confirmSignature(client, 'sig', 20n, 5, 0)).rejects.toBeInstanceOf(TxExpiredError)
    expect(calls.deep).toBe(1)
  })

  it('finds a transaction that landed but fell out of the recent cache', async () => {
    const { client } = rpc({ deep: [{ confirmationStatus: 'finalized' }], heights: [21n], recent: [null] })
    await expect(confirmSignature(client, 'sig', 20n, 5, 0)).resolves.toBeUndefined()
  })

  it('stays pending, never expired, without a block height to compare', async () => {
    const { client } = rpc({ heights: [999n], recent: [null] })
    await expect(confirmSignature(client, 'sig', null, 3, 0)).rejects.toBeInstanceOf(TxPendingError)
  })
})

describe('waitForBlockhashExpiry', () => {
  it('returns once the chain passes the blockhash', async () => {
    const { client } = rpc({ heights: [19n, 20n, 21n], recent: [null] })
    await expect(waitForBlockhashExpiry(client, 20n, 5, 0)).resolves.toBeUndefined()
  })

  it('stays pending while the blockhash could still land', async () => {
    const { client } = rpc({ heights: [10n], recent: [null] })
    await expect(waitForBlockhashExpiry(client, 20n, 3, 0)).rejects.toBeInstanceOf(TxPendingError)
  })
})

const ME = 'FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc'

describe('findTokenTxSince', () => {
  type Row = { mint: string; owner: string }
  function history(sigs: { signature: string; blockTime: number; err?: unknown }[], txs: Record<string, Row[]>) {
    const send = <T>(value: T) => ({ send: async () => value })
    return {
      rpc: {
        getSignaturesForAddress: () =>
          send(sigs.map((s) => ({ ...s, blockTime: BigInt(s.blockTime), err: s.err ?? null }))),
        getTransaction: (sig: string) => send({ meta: { postTokenBalances: txs[sig] ?? [], preTokenBalances: [] } }),
      },
    } as unknown as SolanaClient
  }

  it('finds the swap of that token the owner signed after the record', async () => {
    const client = history(
      [
        { blockTime: 1_000, signature: 'new' },
        { blockTime: 1_000, signature: 'other' },
      ],
      { new: [{ mint: 'TOK', owner: ME }], other: [{ mint: 'X', owner: ME }] },
    )
    expect(await findTokenTxSince(client, ME, 'TOK', 1_000_000)).toBe('new')
  })

  it('ignores older and failed transactions, and says null when nothing went out', async () => {
    const client = history(
      [
        { blockTime: 900, signature: 'old' },
        { blockTime: 1_000, err: 'boom', signature: 'failed' },
      ],
      { failed: [{ mint: 'TOK', owner: ME }], old: [{ mint: 'TOK', owner: ME }] },
    )
    expect(await findTokenTxSince(client, ME, 'TOK', 1_000_000)).toBeNull()
  })
})
