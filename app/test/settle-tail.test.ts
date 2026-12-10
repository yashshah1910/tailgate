import { describe, expect, it } from 'vitest'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { settleTail } from '@/features/tail/settle-tail'
import { confirmTitle, impactLine, type PendingTail, resultWord } from '@/features/tail/tail-rules'
import { TxFailedError, TxNotSentError, TxPendingError, TxUnknownError } from '@/features/wallet/util/confirm-signature'

const ME = 'FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc'
const MINT = 'TOK'

/** A fake chain: a block height, one status for any signature, and the owner's history. */
function chain({
  height,
  status = null,
  history = [],
}: {
  height: bigint
  status?: { err?: unknown; confirmationStatus?: string } | null
  history?: { signature: string; slot: number; mint?: string; signer?: string }[]
}) {
  const send = <T>(value: T) => ({ send: async () => value })
  return {
    rpc: {
      getBlockHeight: () => send(height),
      getSignatureStatuses: () => send({ value: [status] }),
      getSignaturesForAddress: () =>
        send(history.map((h) => ({ err: null, signature: h.signature, slot: BigInt(h.slot) }))),
      getTransaction: (sig: string) => {
        const h = history.find((x) => x.signature === sig)
        return send({
          meta: { postTokenBalances: h?.mint ? [{ mint: h.mint, owner: ME }] : [], preTokenBalances: [] },
          transaction: { message: { accountKeys: [{ pubkey: h?.signer ?? ME, signer: true }] } },
        })
      },
    },
  } as unknown as SolanaClient
}

const record = (over: Partial<PendingTail> = {}): PendingTail => ({
  at: 0,
  lastValidBlockHeight: '100',
  minSlot: '50',
  mode: 'sell',
  owner: ME,
  signature: '',
  tradeId: 't1',
  ...over,
})

function settle(client: SolanaClient, sent: PendingTail) {
  let released = 0
  const run = settleTail(client, MINT, sent, () => released++, { maxPolls: 3, pollMs: 0 })
  return { released: () => released, run }
}

describe('settleTail', () => {
  it('returns the signature, the trade and the direction once a sent tail confirms', async () => {
    const s = settle(chain({ height: 10n, status: { confirmationStatus: 'confirmed' } }), record({ signature: 'sig' }))
    await expect(s.run).resolves.toEqual({ mode: 'sell', signature: 'sig', tradeId: 't1' })
    expect(s.released()).toBe(1)
  })

  it('keeps the record while the swap could still land, so the next visit resumes it', async () => {
    const s = settle(chain({ height: 10n }), record({ signature: 'sig' }))
    await expect(s.run).rejects.toBeInstanceOf(TxPendingError)
    expect(s.released()).toBe(0)
  })

  it('releases on a failed swap', async () => {
    const s = settle(
      chain({ height: 10n, status: { confirmationStatus: 'confirmed', err: 'x' } }),
      record({ signature: 'sig' }),
    )
    await expect(s.run).rejects.toBeInstanceOf(TxFailedError)
    expect(s.released()).toBe(1)
  })

  it('finds a lost signature in the history once the blockhash expires, keeping its direction', async () => {
    const client = chain({
      height: 101n,
      history: [
        { mint: MINT, signature: 'found', slot: 60 },
        { signature: 'old', slot: 40 },
      ],
    })
    const s = settle(client, record())
    await expect(s.run).resolves.toEqual({ mode: 'sell', signature: 'found', tradeId: 't1' })
    expect(s.released()).toBe(1)
  })

  it('says nothing was spent only when the history reaches past the recorded slot', async () => {
    const s = settle(chain({ height: 101n, history: [{ signature: 'old', slot: 40 }] }), record())
    await expect(s.run).rejects.toBeInstanceOf(TxNotSentError)
    expect(s.released()).toBe(1)
  })

  it('says it is unknown, never "not sent", for an old record with no slot', async () => {
    const s = settle(chain({ height: 101n }), record({ minSlot: undefined }))
    await expect(s.run).rejects.toBeInstanceOf(TxUnknownError)
  })

  it('waits while a lost signature could still land', async () => {
    const s = settle(chain({ height: 99n }), record())
    await expect(s.run).rejects.toBeInstanceOf(TxPendingError)
    expect(s.released()).toBe(0)
  })
})

describe('resultWord', () => {
  it('words the result from what the swap did', () => {
    expect(resultWord('sell', 'sell')).toBe('Sold.')
    expect(resultWord('buy', 'sell')).toBe('Bought.')
    expect(resultWord('buy', 'buy')).toBe('Tailed.')
    expect(resultWord(undefined, 'sell')).toBe('Tailed.')
    // A plain buy, with no crewmate's trade to follow, is never called a tail.
    expect(resultWord('buy', 'buy', false)).toBe('Bought.')
    expect(resultWord(undefined, 'buy', false)).toBe('Bought.')
  })
})

describe('confirmTitle', () => {
  it('names where the flags come from', () => {
    expect(confirmTitle(0, 1)).toBe('Check the price first')
    expect(confirmTitle(1, 0)).toBe('One flag on this token')
    expect(confirmTitle(3, 1)).toBe('3 flags on this token, and the price')
  })
})

describe('impactLine', () => {
  it("shows Jupiter's figure, and the market estimate only when it adds something", () => {
    expect(impactLine(0.5, 1, 100)).toBe('Price impact 0.50%, max slippage 1%')
    expect(impactLine(0.5, 40.4, 300)).toBe("Price impact 0.50%, max slippage 3%. About 40% above CoinGecko's price.")
    expect(impactLine(null, null, 150)).toBe('Price impact —, max slippage 1.5%')
  })
})
