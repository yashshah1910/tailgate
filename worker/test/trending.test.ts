import { afterEach, describe, expect, it, vi } from 'vitest'

import { CoinGecko } from '../src/coingecko'

const pool = (name: string, base: string, change: string) => ({
  attributes: {
    base_token_price_usd: '0.5',
    name,
    price_change_percentage: { h24: change },
    volume_usd: { h24: '1000' },
  },
  relationships: { base_token: { data: { id: `solana_${base}` } } },
})
const token = (address: string, symbol: string) => ({
  attributes: { address, image_url: 'missing.png', name: symbol, symbol },
  id: `solana_${address}`,
})

describe('trendingTokens', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists each trending token once, skipping SOL and stablecoin pools', async () => {
    const SOL = 'So11111111111111111111111111111111111111112'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: [
            pool('SOL / USDC', SOL, '1'),
            pool('TWO / SOL', 'Two', '3600.5'),
            pool('TWO / USDC', 'Two', '9'),
            pool('WIF / SOL', 'Wif', '-4'),
          ],
          included: [token(SOL, 'SOL'), token('Two', 'TWO'), token('Wif', 'WIF')],
        }),
      ),
    )
    const cg = new CoinGecko({ COINGECKO_API_KEY: 'test', COINGECKO_BASE_URL: 'https://example.test/api/v3' })
    const out = await cg.trendingTokens()
    expect(out.map((t) => [t.symbol, t.change24hPct, t.pool])).toEqual([
      ['TWO', 3600.5, 'TWO / SOL'],
      ['WIF', -4, 'WIF / SOL'],
    ])
    expect(out[0]!.imageUrl).toBeNull()
  })
})
