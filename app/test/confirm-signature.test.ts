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

  it('keeps polling through a brief network failure, as when the app comes back from the wallet', async () => {
    let calls = 0
    const client = {
      rpc: {
        getBlockHeight: () => ({ send: async () => 10n }),
        getSignatureStatuses: () => ({
          send: async () => {
            if (calls++ < 2) throw new Error('Unable to resolve host')
            return { value: [{ confirmationStatus: 'confirmed' }] }
          },
        }),
      },
    } as unknown as SolanaClient
    await expect(confirmSignature(client, 'sig', 20n, 10, 0)).resolves.toBeUndefined()
  })

  it('reports the network error once the RPC stays unreachable', async () => {
    const client = {
      rpc: {
        getBlockHeight: () => ({ send: async () => 10n }),
        getSignatureStatuses: () => ({
          send: async () => {
            throw new Error('Unable to resolve host')
          },
        }),
      },
    } as unknown as SolanaClient
    await expect(confirmSignature(client, 'sig', 20n, 10, 0)).rejects.toThrow('Unable to resolve host')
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
  type Sig = { signature: string; slot: number; err?: unknown }
  /** Newest first, as the RPC returns them, served in pages that honour `before`. */
  function history(sigs: Sig[], txs: Record<string, Row[]>) {
    const send = <T>(value: T) => ({ send: async () => value })
    return {
      rpc: {
        getSignaturesForAddress: (_: unknown, opts: { limit: number; before?: string }) => {
          const from = opts.before ? sigs.findIndex((s) => s.signature === opts.before) + 1 : 0
          return send(
            sigs.slice(from, from + opts.limit).map((s) => ({ ...s, err: s.err ?? null, slot: BigInt(s.slot) })),
          )
        },
        getTransaction: (sig: string) =>
          send({
            meta: { postTokenBalances: txs[sig] ?? [], preTokenBalances: [] },
            transaction: { message: { accountKeys: [{ pubkey: signers[sig] ?? ME, signer: true }] } },
          }),
      },
    } as unknown as SolanaClient
  }
  const signers: Record<string, string> = { airdrop: 'SomeoneElse111111111111111111111111111111111' }

  it('says unknown, never "not sent", when a candidate cannot be read yet', async () => {
    const client = history(
      [
        { signature: 'unindexed', slot: 106 },
        { signature: 'old', slot: 90 },
      ],
      {},
    )
    const rpc = (client as unknown as { rpc: Record<string, unknown> }).rpc
    rpc.getTransaction = () => ({ send: async () => null })
    expect(await findTokenTxSince(client, ME, 'TOK', 100n)).toBeUndefined()
  })

  it('skips a token someone else sent the owner, since they never signed it', async () => {
    const client = history(
      [
        { signature: 'airdrop', slot: 106 },
        { signature: 'old', slot: 90 },
      ],
      { airdrop: [{ mint: 'TOK', owner: ME }] },
    )
    expect(await findTokenTxSince(client, ME, 'TOK', 100n)).toBeNull()
  })

  it('finds the swap of that token the owner signed from the recorded slot on', async () => {
    const client = history(
      [
        { signature: 'new', slot: 105 },
        { signature: 'other', slot: 104 },
        { signature: 'old', slot: 90 },
      ],
      { new: [{ mint: 'TOK', owner: ME }], other: [{ mint: 'X', owner: ME }] },
    )
    expect(await findTokenTxSince(client, ME, 'TOK', 100n)).toBe('new')
  })

  it('says null only once the history reaches back past the slot', async () => {
    const client = history(
      [
        { err: 'boom', signature: 'failed', slot: 101 },
        { signature: 'old', slot: 90 },
      ],
      { failed: [{ mint: 'TOK', owner: ME }], old: [{ mint: 'TOK', owner: ME }] },
    )
    expect(await findTokenTxSince(client, ME, 'TOK', 100n)).toBeNull()
  })

  it('pages back through a busy wallet, and says unknown when it cannot reach the slot', async () => {
    const busy = Array.from({ length: 30 }, (_, n) => ({ signature: `s${n}`, slot: 200 - n }))
    const found = history([...busy, { signature: 'tail', slot: 150 }, { signature: 'old', slot: 90 }], {
      tail: [{ mint: 'TOK', owner: ME }],
    })
    expect(await findTokenTxSince(found, ME, 'TOK', 100n, 3, 20)).toBe('tail')
    const endless = history(
      Array.from({ length: 100 }, (_, n) => ({ signature: `s${n}`, slot: 500 - n })),
      {},
    )
    expect(await findTokenTxSince(endless, ME, 'TOK', 100n, 2, 20)).toBeUndefined()
  })
})
