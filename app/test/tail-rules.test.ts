import { describe, expect, it } from 'vitest'

import { isQuoteStale, newPendingTail, quoteWorsened } from '@/features/tail/tail-rules'
import { txOutcome } from '@/features/wallet/util/tx-outcome'

describe('tail rules', () => {
  it('stores the block height as a string so it survives JSON', () => {
    expect(newPendingTail('sig', 123n, 5)).toEqual({ at: 5, lastValidBlockHeight: '123', signature: 'sig' })
  })

  it('refreshes a quote only once it is older than the limit', () => {
    expect(isQuoteStale(1_000, 20_000, 21_000)).toBe(false)
    expect(isQuoteStale(1_000, 20_000, 21_001)).toBe(true)
  })

  it('flags a refreshed quote that gives more than 1% less', () => {
    expect(quoteWorsened('10000', '9900')).toBe(false)
    expect(quoteWorsened('10000', '9899')).toBe(true)
    expect(quoteWorsened('10000', '10500')).toBe(false)
  })
})

describe('txOutcome', () => {
  it('reports a landed transaction', () => {
    expect(txOutcome({ confirmationStatus: 'confirmed' }, 10n, 20n)).toBe('confirmed')
    expect(txOutcome({ confirmationStatus: 'finalized' }, null, null)).toBe('confirmed')
  })

  it('reports an on-chain error as failed, even when confirmed', () => {
    expect(txOutcome({ confirmationStatus: 'confirmed', err: { InstructionError: [0, 'Custom'] } }, 10n, 20n)).toBe(
      'failed',
    )
  })

  it('calls an unseen transaction expired only once the chain is past its blockhash', () => {
    expect(txOutcome(null, 21n, 20n)).toBe('expired')
    expect(txOutcome(null, 20n, 20n)).toBe('pending')
  })

  it('never calls a transaction expired without a block height to compare', () => {
    expect(txOutcome(null, 21n, null)).toBe('pending')
    expect(txOutcome(undefined, null, 20n)).toBe('pending')
  })

  it('keeps a processed-but-unconfirmed transaction pending', () => {
    expect(txOutcome({ confirmationStatus: 'processed' }, 21n, 20n)).toBe('pending')
  })
})
