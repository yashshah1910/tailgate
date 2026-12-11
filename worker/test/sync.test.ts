import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCoinGeckoCache } from '../src/coingecko'
import type { Env } from '../src/env'
import { syncWallet } from '../src/sync'
import { SOL } from '../src/trades'
import { createTestD1 } from './helpers/d1'

const TOK = 'TokMint1111111111111111111111111111111111'
let env: Env

function swap(id: string, at: number) {
  return {
    id,
    attributes: {
      pool_address: 'pool',
      pool_dex: 'raydium',
      block_timestamp: new Date(at).toISOString(),
      tx_hash: `tx-${id}`,
      kind: 'buy',
      from_token_address: SOL,
      to_token_address: TOK,
      from_token_amount: '1',
      to_token_amount: '100',
      price_from_in_usd: '100',
      price_to_in_usd: '1',
      volume_in_usd: '100',
      is_anomalous: false,
    },
  }
}

beforeEach(() => {
  env = { DB: createTestD1(), COINGECKO_API_KEY: 'k', COINGECKO_BASE_URL: 'https://cg.test' } as unknown as Env
  clearCoinGeckoCache()
})
afterEach(() => vi.unstubAllGlobals())

describe('syncWallet', () => {
  it("reads a busy wallet's week on back from where a page limit stopped it", async () => {
    const now = Date.now()
    const urls: string[] = []
    let page = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        urls.push(url)
        if (url.includes('/trades')) {
          // First sync: three full pages and more left. Then the backfill page, which finishes.
          page++
          if (page <= 3) return Response.json({ data: [swap(`n${page}`, now - page * 3600_000)], meta: { next_cursor: `c${page}` } })
          // Only a read that ends before the newest pages (the backfill) reaches the older trade.
          const to = new URL(url).searchParams.get('to')
          if (to && Date.parse(to) < now - 3600_000)
            return Response.json({ data: [swap('old', now - 3 * 86_400_000)], meta: { next_cursor: null } })
          return Response.json({ data: [], meta: { next_cursor: null } })
        }
        return Response.json({ data: [] })
      }),
    )
    await syncWallet(env, 'w')
    const row = await env.DB.prepare('SELECT backfill_to FROM wallet_sync').first<{ backfill_to: number }>()
    expect(row!.backfill_to).toBe(Date.parse(new Date(now - 3 * 3600_000).toISOString()))
    await syncWallet(env, 'w', { force: true })
    const ids = (await env.DB.prepare('SELECT id FROM trades ORDER BY id').all<{ id: string }>()).results.map((r) => r.id)
    expect(ids).toContain('old')
    expect((await env.DB.prepare('SELECT backfill_to FROM wallet_sync').first<{ backfill_to: number | null }>())!.backfill_to).toBeNull()
  })

  it("keeps a sync's new trades when token names can't be fetched", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/trades')) return Response.json({ data: [swap('t1', Date.now())], meta: { next_cursor: null } })
        return new Response('busy', { status: 429 })
      }),
    )
    const fresh = await syncWallet(env, 'w')
    expect(fresh.map((t) => t.id)).toEqual(['t1'])
  })
})
