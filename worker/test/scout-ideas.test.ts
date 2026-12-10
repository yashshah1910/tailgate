import { describe, expect, it } from 'vitest'

import type { PoolTrade, TrendingToken, WalletPnlAttributes } from '../src/coingecko'
import { pickIdeas, rankByRecord, trackRecord } from '../src/scout-ideas'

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
const pool = (symbol: string, big: PoolTrade[], recent: PoolTrade[] = []) => ({ token: token(symbol), big, recent })

describe('pickIdeas', () => {
  it('suggests the biggest net buyers, biggest first, once each, under names that tell them apart', () => {
    const ideas = pickIdeas(
      [
        pool('TWO', [buy('whale111', 9000), buy('fish1111', 1500), buy('whale111', 3000)]),
        pool('LDR', [buy('whale111', 2000), buy('mid11111', 5000), buy('mid11111', 4000), sell('mid11111', 2000)]),
      ],
      new Set(),
    )
    expect(ideas.map((i) => i.wallet)).toEqual(['whale111', 'mid11111', 'fish1111'])
    expect(ideas[0]).toMatchObject({ label: 'TWO buyer whal', reason: 'Net bought $12,000 of TWO today' })
    expect(ideas[1]!.netUsd).toBe(7000)
  })

  it('leaves out bots (busy in big or small trades), flippers, small buys and Tailgate athletes', () => {
    const busyBig = Array.from({ length: 8 }, () => buy('bot', 2000))
    const busySmall = Array.from({ length: 20 }, () => buy('scalper', 50))
    const ideas = pickIdeas(
      [
        pool(
          'TWO',
          [...busyBig, buy('scalper', 5000), buy('flip', 5000), sell('flip', 4500), buy('small', 400), buy('athlete', 9000)],
          busySmall,
        ),
      ],
      new Set(['athlete']),
    )
    expect(ideas).toEqual([])
  })
})

describe('track records', () => {
  const pnl = (stats: [string, string][]): WalletPnlAttributes => ({
    wallet_address: 'w',
    total_realized_pnl_usd: null,
    total_unrealized_pnl_usd: null,
    total_tokens: stats.length,
    token_stats: stats.map(([realized, sold], i) => ({
      address: `t${i}`,
      name: `T${i}`,
      symbol: `T${i}`,
      realized_pnl_usd: realized,
      unrealized_pnl_usd: null,
      average_buy_price_usd: null,
      total_buy_usd: '1000',
      total_sell_usd: sold,
    })),
  })

  it('counts realized profit and wins over the tokens a wallet has sold', () => {
    expect(
      trackRecord(
        pnl([
          ['500', '1500'],
          ['-100', '900'],
          ['300', '1300'],
          ['0', '0'],
        ]),
      ),
    ).toEqual({ realizedUsd: 700, tokens: 4, wins: 2, closed: 3 })
    expect(trackRecord(pnl([['0', '0']]))).toBeNull()
    // CoinGecko lists the most profitable 50: a partial list says nothing about the hit rate.
    expect(trackRecord({ ...pnl([['500', '1500']]), total_tokens: 79, total_realized_pnl_usd: '900' })).toEqual({
      realizedUsd: 900,
      tokens: 79,
      wins: null,
      closed: null,
    })
    // ...and a partial list with no total can't be summed honestly.
    expect(trackRecord({ ...pnl([['500', '1500']]), total_tokens: 79 })).toBeNull()
    // A missing count never becomes "across NaN tokens".
    expect(
      trackRecord({ ...pnl([['500', '1500']]), total_realized_pnl_usd: '500', total_tokens: undefined as unknown as number })!.tokens,
    ).toBe(1)
  })

  it('keeps winners, best first, and falls back to the plain list if PnL is unreachable', () => {
    const ideas = pickIdeas([pool('TWO', [buy('a', 9000), buy('b', 8000), buy('c', 7000), buy('d', 6000)])], new Set(), 8)
    const ranked = rankByRecord(ideas, [
      { realizedUsd: 100, tokens: 6, wins: 4, closed: 6 },
      { realizedUsd: 5000, tokens: 90, wins: null, closed: null },
      { realizedUsd: 8000, tokens: 1, wins: 1, closed: 1 },
      { realizedUsd: 9e7, tokens: 225_000, wins: null, closed: null },
    ])
    // One lucky exit out, router (225k tokens) out, the rest by profit.
    expect(ranked.map((i) => i.wallet)).toEqual(['b', 'a'])
    expect(rankByRecord(ideas, [undefined, undefined, undefined, undefined]).map((i) => i.wallet)).toEqual(['a', 'b', 'c', 'd'])
  })
})
