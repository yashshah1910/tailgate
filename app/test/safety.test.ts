import { describe, expect, it } from 'vitest'

import type { TokenSheet } from '@/features/api/api-types'
import { estimatedImpactPct, signingTail, slippageBps, tailMode, walletSentNothing } from '@/features/tail/tail-rules'
import { buyBlock, chartToNow, safetyFlags, safetyTally, tallyLabel } from '@/features/token/safety'

function sheet(over: Partial<TokenSheet['safety']> = {}, reserveUsd: number | null = 1_000_000): TokenSheet {
  return {
    address: 'MINT',
    chart: [],
    decimals: 6,
    entries: [],
    imageUrl: null,
    name: 'Token',
    pool: reserveUsd == null ? null : { address: 'POOL', name: 'TOK / SOL', reserveUsd, volume24hUsd: 0 },
    priceUsd: 1,
    safety: {
      extensions: [],
      freezeAuthorityRevoked: true,
      gtScore: 80,
      holders: 1000,
      honeypot: 'no',
      mintAuthorityRevoked: true,
      top10HolderPct: 20,
      ...over,
    },
    solPriceUsd: 150,
    symbol: 'TOK',
  }
}

describe('safety', () => {
  it("doesn't flag a known issuer's mint and freeze control, but still flags the rest", () => {
    const s = sheet({
      freezeAuthorityRevoked: false,
      issuer: 'xStocks',
      mintAuthorityRevoked: false,
      top10HolderPct: 64,
    })
    expect(safetyFlags(s).map((f) => f.title)).toEqual(['Top 10 holders own 64%'])
    expect(safetyTally(s).flagged).toBe(1)
  })

  it("doesn't flag a bridge's mint authority on a wrapped token", () => {
    expect(safetyFlags(sheet({ bridge: 'Wormhole', mintAuthorityRevoked: false }))).toEqual([])
    expect(safetyTally(sheet({ bridge: 'Wormhole', mintAuthorityRevoked: false })).flagged).toBe(0)
    expect(safetyFlags(sheet({ mintAuthorityRevoked: false })).map((f) => f.title)).toEqual(['Mint authority active'])
  })

  it('flags Token-2022 extensions that let someone else move or block tokens, unless the issuer is known', () => {
    const s = sheet({ extensions: ['permanentDelegate', 'transferHook'] })
    expect(safetyFlags(s)).toEqual([
      {
        body: "Its owner can move or burn tokens out of anyone's wallet. Every transfer runs its owner's program, which can block sells.",
        title: '2 risky token extensions',
      },
    ])
    expect(safetyFlags(sheet({ extensions: [], issuer: 'xStocks', issuerExtensions: ['permanentDelegate'] }))).toEqual(
      [],
    )
    // An extension the issuer isn't known to use is flagged even on an issuer's token.
    expect(safetyFlags(sheet({ extensions: ['transferFeeConfig'], issuer: 'xStocks' }))).toHaveLength(1)
    // And the tally agrees, so the checks don't fold into a green line over a flag.
    expect(safetyTally(sheet({ extensions: ['transferFeeConfig'], issuer: 'xStocks' })).flagged).toBeGreaterThan(0)
  })

  it('raises nothing for a deep, clean token', () => {
    expect(safetyFlags(sheet())).toEqual([])
    expect(safetyTally(sheet())).toEqual({ flagged: 0, known: 7, missing: 0, total: 7 })
  })

  it('names every flag the sheet shows, so the confirm matches it', () => {
    const s = sheet({ freezeAuthorityRevoked: false, gtScore: 43, top10HolderPct: 70 }, 3_027)
    expect(safetyFlags(s).map((f) => f.title)).toEqual([
      'Thin liquidity',
      'Low trust score',
      'Freeze authority active',
      'Top 10 holders own 70%',
    ])
    expect(safetyTally(s).flagged).toBe(4)
  })

  it('refuses to buy a honeypot, or a tiny pool with no honeypot reading', () => {
    expect(buyBlock(sheet({ honeypot: 'yes' }), 0.1)).toBe('honeypot')
    expect(buyBlock(sheet({ honeypot: 'unknown' }, 3_027), 0.1)).toBe('unvetted')
    expect(buyBlock(sheet({ honeypot: 'unknown' }, null), null)).toBe('unvetted')
    expect(buyBlock(sheet({ honeypot: 'no' }, 3_027), 0.1)).toBeNull()
    expect(buyBlock(sheet({ honeypot: 'unknown' }, 20_000), 0.1)).toBeNull()
  })

  it('refuses a buy that moves the price more than 15%', () => {
    expect(buyBlock(sheet(), 15)).toBeNull()
    expect(buyBlock(sheet(), 15.1)).toBe('impact')
  })
})

describe('tail rules for thin pools and the wallet handoff', () => {
  it('allows more slippage the thinner the pool', () => {
    expect(slippageBps(null)).toBe(300)
    expect(slippageBps(10_000)).toBe(300)
    expect(slippageBps(100_000)).toBe(150)
    expect(slippageBps(5_000_000)).toBe(100)
  })

  it('records a swap with no signature yet while the wallet is open', () => {
    expect(signingTail(99n, 'me', {}, 7)).toEqual({ at: 7, lastValidBlockHeight: '99', owner: 'me', signature: '' })
  })
})

describe('tailMode', () => {
  it('tails a buy by buying, whatever you hold', () => {
    expect(tailMode('buy', { status: 'pending' }, true)).toBe('buy')
  })

  it('makes no offer on a sell until your balance is known', () => {
    expect(tailMode('sell', { status: 'pending' }, true)).toBe('checking')
    expect(tailMode('sell', { status: 'error' }, true)).toBe('unknown')
  })

  it('sells yours when you hold some, and offers a buy when you hold none', () => {
    expect(tailMode('sell', { amount: 5n, status: 'success' }, true)).toBe('sell')
    expect(tailMode('sell', { amount: 0n, status: 'success' }, true)).toBe('buy')
    expect(tailMode('sell', { status: 'pending' }, false)).toBe('buy')
  })
})

describe('walletSentNothing', () => {
  const err = (code: unknown, message = 'x') => Object.assign(new Error(message), { code })

  it('trusts the wallet adapter codes for a decline or a wallet that never opened', () => {
    expect(walletSentNothing(err(-3))).toBe(true)
    expect(walletSentNothing(err('ERROR_NOT_SIGNED'))).toBe(true)
    expect(walletSentNothing(err('ERROR_WALLET_NOT_FOUND'))).toBe(true)
    expect(walletSentNothing(err('ERROR_ASSOCIATION_CANCELLED'))).toBe(true)
  })

  it('treats a dropped session or a failed submit as possibly sent, whatever the text says', () => {
    expect(walletSentNothing(err('ERROR_SESSION_CLOSED', 'cancelled'))).toBe(false)
    expect(walletSentNothing(err(-4, 'declined'))).toBe(false)
  })

  it('falls back to the wording when there is no code', () => {
    expect(walletSentNothing(new Error('User declined the request'))).toBe(true)
    expect(walletSentNothing(new Error('Network request failed'))).toBe(false)
    expect(walletSentNothing('declined')).toBe(false)
  })
})

describe('estimatedImpactPct', () => {
  it('compares what the tokens are worth with what goes in', () => {
    expect(estimatedImpactPct(10, 9, 1)).toBeCloseTo(10)
    expect(estimatedImpactPct(10, 11, 1)).toBe(0)
  })

  it('has no estimate without a price or an amount', () => {
    expect(estimatedImpactPct(10, 9, null)).toBeNull()
    expect(estimatedImpactPct(0, 9, 1)).toBeNull()
    expect(estimatedImpactPct(10, null, 1)).toBeNull()
  })
})

describe('tallyLabel', () => {
  it('counts every row shown, the ones without data included', () => {
    expect(tallyLabel({ flagged: 3, known: 5, missing: 1 })).toBe('3 flagged, 1 no data')
    expect(tallyLabel({ flagged: 0, known: 6, missing: 0 })).toBe('6 passed')
    expect(tallyLabel({ flagged: 0, known: 0, missing: 6 })).toBe('No data yet')
  })
})

describe('chartToNow', () => {
  it('ends the line on the price shown above it', () => {
    const chart = [
      { close: 1, t: 0 },
      { close: 2, t: 10 },
    ]
    expect(chartToNow(chart, 1.5, 20)).toEqual([...chart, { close: 1.5, t: 20 }])
    expect(chartToNow(chart, 2, 20)).toBe(chart)
    expect(chartToNow(chart, null, 20)).toBe(chart)
    expect(chartToNow([], 2, 20)).toEqual([])
  })
})
