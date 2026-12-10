import { describe, expect, it } from 'vitest'

import type { PoolTrade, TrendingToken } from '../src/coingecko'
import { pickIdeas } from '../src/scout-ideas'

const token = (symbol: string): TrendingToken => ({
  address: `${symbol}mint`,
  symbol,
  name: symbol,
  imageUrl: null,
  priceUsd: 1,
  change24hPct: 10,
  volume24hUsd: 1e6,
  pool: `${symbol} / SOL`,
  poolAddress: `${symbol}pool`,
})
const buy = (wallet: string, usd: number): PoolTrade => ({ side: 'buy', volumeUsd: usd, wallet })
const sell = (wallet: string, usd: number): PoolTrade => ({ side: 'sell', volumeUsd: usd, wallet })

describe('pickIdeas', () => {
  it('suggests the biggest net buyers, biggest first, once each', () => {
    const ideas = pickIdeas(
      [
        { token: token('TWO'), trades: [buy('whale', 9000), buy('fish', 1500), buy('whale', 3000)] },
        { token: token('LDR'), trades: [buy('whale', 2000), buy('mid', 5000)] },
      ],
      new Set(),
    )
    expect(ideas.map((i) => i.wallet)).toEqual(['whale', 'mid', 'fish'])
    expect(ideas[0]).toMatchObject({ label: 'TWO buyer', reason: 'Bought $12,000 of TWO, trending today' })
  })

  it('leaves out bots, flippers, small buys and Tailgate athletes', () => {
    const bot = Array.from({ length: 8 }, () => buy('bot', 2000))
    const ideas = pickIdeas(
      [{ token: token('TWO'), trades: [...bot, buy('flip', 3000), sell('flip', 5000), buy('small', 400), buy('athlete', 9000)] }],
      new Set(['athlete']),
    )
    expect(ideas).toEqual([])
  })
})
