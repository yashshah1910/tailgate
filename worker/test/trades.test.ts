import { describe, expect, it } from 'vitest'
import type { WalletTrade } from '../src/coingecko'
import { changeSinceTrade, normalizeTrade, normalizeTrades, SOL, USDC } from '../src/trades'

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

function trade(over: Partial<WalletTrade['attributes']>): WalletTrade {
  return {
    id: 'solana_1',
    attributes: {
      pool_address: 'pool',
      pool_dex: 'raydium',
      block_timestamp: '2026-12-08T10:00:00Z',
      tx_hash: 'sig',
      kind: 'buy',
      from_token_address: SOL,
      to_token_address: BONK,
      from_token_amount: '0.5',
      to_token_amount: '2000000',
      price_from_in_usd: '100',
      price_to_in_usd: '0.000025',
      volume_in_usd: '50',
      is_anomalous: false,
      ...over,
    },
  }
}

describe('normalizeTrade', () => {
  it('treats paying SOL for a token as a buy of that token', () => {
    const t = normalizeTrade('w', trade({}))!
    expect(t.side).toBe('buy')
    expect(t.tokenAddress).toBe(BONK)
    expect(t.tokenAmount).toBe(2_000_000)
    expect(t.priceUsd).toBe(0.000025)
    expect(t.volumeUsd).toBe(50)
    expect(t.blockTs).toBe(Date.parse('2026-12-08T10:00:00Z'))
  })

  it('treats receiving USDC for a token as a sell of that token', () => {
    const t = normalizeTrade(
      'w',
      trade({
        from_token_address: JUP,
        to_token_address: USDC,
        from_token_amount: '100',
        to_token_amount: '80',
        price_from_in_usd: '0.8',
        price_to_in_usd: '1',
        volume_in_usd: '80',
      }),
    )!
    expect(t.side).toBe('sell')
    expect(t.tokenAddress).toBe(JUP)
    expect(t.quoteAddress).toBe(USDC)
    expect(t.priceUsd).toBe(0.8)
  })

  it('counts a token-to-token swap as a buy of the token received', () => {
    const t = normalizeTrade('w', trade({ from_token_address: JUP, price_from_in_usd: '0.8' }))!
    expect(t.side).toBe('buy')
    expect(t.tokenAddress).toBe(BONK)
  })

  it('splits a token-to-token swap into a sell of the token given up and a buy of the one received', () => {
    const legs = normalizeTrades('w', trade({ from_token_address: JUP, from_token_amount: '62.5', price_from_in_usd: '0.8' }))
    expect(legs.map((l) => [l.id, l.side, l.tokenAddress])).toEqual([
      ['solana_1:sold', 'sell', JUP],
      ['solana_1', 'buy', BONK],
    ])
    expect(legs[0]).toMatchObject({ tokenAmount: 62.5, priceUsd: 0.8, quoteAddress: BONK, txHash: 'sig' })
    // Into JitoSOL is getting out: one sell, no JitoSOL position.
    const out = normalizeTrades('w', trade({ from_token_address: JUP, to_token_address: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn' }))
    expect(out.map((l) => [l.side, l.tokenAddress])).toEqual([['sell', JUP]])
    expect(normalizeTrades('w', trade({}))).toHaveLength(1)
  })

  it('drops swaps between two quote tokens', () => {
    expect(normalizeTrade('w', trade({ from_token_address: USDC, to_token_address: SOL }))).toBeNull()
  })

  it('drops trades without a USD price', () => {
    expect(normalizeTrade('w', trade({ price_to_in_usd: null }))).toBeNull()
  })

  it('falls back to amount x price when volume is missing', () => {
    expect(normalizeTrade('w', trade({ volume_in_usd: null }))!.volumeUsd).toBeCloseTo(50)
  })
})

describe('changeSinceTrade', () => {
  it('returns the percent move since the trade price', () => {
    expect(changeSinceTrade({ priceUsd: 2 }, 2.5)).toBeCloseTo(25)
    expect(changeSinceTrade({ priceUsd: 2 }, undefined)).toBeNull()
  })
})
