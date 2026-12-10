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
    expect(ideas[0]).toMatchObject({ reason: 'Net bought $12,000 of TWO today' })
    expect(ideas[0]!.label).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(ideas[1]!.netUsd).toBe(7000)
  })

  it("keeps a wallet's handle from day to day, and steps around initials already in your crews", async () => {
    const { initialsOf, scoutHandle, withHandles } = await import('../src/scout-ideas')
    const wallet = 'So1anaWa11etAddressXYZ'
    const usual = scoutHandle(wallet)
    expect(scoutHandle(wallet)).toBe(usual)
    expect(withHandles([{ label: '', wallet }])[0]!.label).toBe(usual)
    const moved = withHandles([{ label: '', wallet }], new Set([initialsOf(usual)]))[0]!.label
    expect(initialsOf(moved)).not.toBe(initialsOf(usual))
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
    ).toEqual({ realizedUsd: 700, unrealizedUsd: 0, tokens: 4, wins: 2, closed: 3 })
    expect(trackRecord(pnl([['0', '0']]))).toBeNull()
    // CoinGecko lists the most profitable 50: a partial list says nothing about the hit rate.
    expect(trackRecord({ ...pnl([['500', '1500']]), total_tokens: 79, total_realized_pnl_usd: '900' })).toEqual({
      realizedUsd: 900,
      unrealizedUsd: 0,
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

  it('keeps winners, best first, named by their record, and falls back to the plain list if PnL is unreachable', () => {
    const ideas = pickIdeas(
      [pool('TWO', [buy('aaaa1', 9000), buy('bbbb1', 8000), buy('cccc1', 7000), buy('dddd1', 6000), buy('eeee1', 5000)])],
      new Set(),
      8,
    )
    const ranked = rankByRecord(ideas, [
      { realizedUsd: 30_000, unrealizedUsd: -1000, tokens: 6, wins: 4, closed: 6 },
      { realizedUsd: 500_000, unrealizedUsd: 0, tokens: 90, wins: null, closed: null },
      { realizedUsd: 8000, unrealizedUsd: 0, tokens: 1, wins: 1, closed: 1 },
      { realizedUsd: 9e7, unrealizedUsd: 0, tokens: 225_000, wins: null, closed: null },
      { realizedUsd: 450_000, unrealizedUsd: -600_000, tokens: 40, wins: null, closed: null },
    ])
    // One lucky exit out, router (225k tokens) out, banked wins under bigger paper losses out.
    expect(ranked.map((i) => i.label)).toEqual(['Whale bbbb', 'Shark aaaa'])
    const plain = rankByRecord(ideas, [undefined, undefined, undefined, undefined, undefined])
    // Memorable handles, and no two share jersey initials.
    const initials = plain.map((i) =>
      i.label
        .split(' ')
        .map((w) => w[0])
        .join(''),
    )
    expect(new Set(initials).size).toBe(plain.length)
  })
})
