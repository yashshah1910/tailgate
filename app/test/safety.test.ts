import { describe, expect, it } from 'vitest'

import type { TokenSheet } from '@/features/api/api-types'
import { signingTail, slippageBps } from '@/features/tail/tail-rules'
import { buyBlock, safetyFlags, safetyTally } from '@/features/token/safety'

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
  it('raises nothing for a deep, clean token', () => {
    expect(safetyFlags(sheet())).toEqual([])
    expect(safetyTally(sheet())).toEqual({ flagged: 0, known: 6 })
  })

  it('names every flag the sheet shows, so the confirm matches it', () => {
    const s = sheet({ freezeAuthorityRevoked: false, gtScore: 43, top10HolderPct: 70 }, 3_027)
    expect(safetyFlags(s).map((f) => f.title)).toEqual([
      'Thin liquidity',
      'Low trust score',
      'Freeze authority active',
      'Concentrated holders',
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
    expect(signingTail(99n, 7)).toEqual({ at: 7, lastValidBlockHeight: '99', signature: '' })
  })
})
