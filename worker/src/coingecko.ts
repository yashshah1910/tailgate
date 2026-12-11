import { isOffensive } from './moderation'
import type { Env } from './env'
import { TtlCache } from './ttl-cache'

/** Upstream responses shared by every request this isolate serves. Keys hold no secrets. */
const responses = new TtlCache<Promise<unknown>>(400)

/** For tests: forget cached CoinGecko responses. */
export function clearCoinGeckoCache() {
  responses.clear()
  prices.clear()
}
const prices = new TtlCache<{ priceUsd: number | null; reserveUsd: number | null }>(5000)
const PRICE_TTL_MS = 30_000
/** Below this much pool liquidity a price is too easy to push around to score a league on. */
export const MIN_MARK_LIQUIDITY_USD = 10_000

export class CoinGeckoError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    body: string,
  ) {
    super(`CoinGecko ${status} on ${path}: ${body.slice(0, 200)}`)
  }
}

export interface WalletTrade {
  id: string
  attributes: {
    pool_address: string
    pool_dex: string | null
    block_timestamp: string
    tx_hash: string
    kind: 'buy' | 'sell'
    from_token_address: string
    to_token_address: string
    from_token_amount: string
    to_token_amount: string
    price_from_in_usd: string | null
    price_to_in_usd: string | null
    volume_in_usd: string | null
    is_anomalous: boolean
  }
}

export interface TokenMeta {
  address: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
}

/** A token whose pool is trending on Solana right now. */
export interface TrendingToken extends TokenMeta {
  priceUsd: number | null
  change24hPct: number | null
  volume24hUsd: number | null
  pool: string
  /** The trending pool's own address, for its trades. */
  poolAddress: string
}

/** One swap in a pool, as CoinGecko's pool trades list it. */
export interface PoolTrade {
  wallet: string
  side: 'buy' | 'sell'
  volumeUsd: number
}

/** Base tokens that aren't a pick: a SOL / USDC pool trending says nothing about a coin. */
const NOT_A_PICK = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
])

/** Thin client for the CoinGecko endpoints Tailgate uses. The key never leaves the worker. */
export class CoinGecko {
  constructor(private readonly env: Pick<Env, 'COINGECKO_API_KEY' | 'COINGECKO_BASE_URL'>) {}

  /** GET a CoinGecko path. With `ttlMs`, identical calls within that window reuse one response. */
  private get<T>(path: string, query: Record<string, string | number | boolean | undefined> = {}, ttlMs = 0): Promise<T> {
    const url = new URL(this.env.COINGECKO_BASE_URL + path)
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v))
    if (!ttlMs) return this.fetchJson<T>(url, path)
    return responses.wrap(url.toString(), ttlMs, () => this.fetchJson<T>(url, path))
  }

  private async fetchJson<T>(url: URL, path: string): Promise<T> {
    const isPro = url.hostname.startsWith('pro-api.')
    const res = await fetch(url, {
      headers: {
        accept: 'application/json',
        [isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: this.env.COINGECKO_API_KEY,
      },
    })
    if (!res.ok) throw new CoinGeckoError(res.status, path, await res.text())
    return (await res.json()) as T
  }

  /** All trades of a Solana wallet in [from, to] (at most 30 days apart), newest first. */
  /** A wallet's trades, newest first; `more` when pages were left unread at maxPages. */
  async walletTrades(
    wallet: string,
    opts: { from?: Date; to?: Date; maxPages?: number } = {},
  ): Promise<{ trades: WalletTrade[]; more: boolean }> {
    const out: WalletTrade[] = []
    let cursor: string | undefined
    const range = opts.from && opts.to ? { from: toIsoMinute(opts.from), to: toIsoMinute(opts.to) } : { from: undefined, to: undefined }
    for (let page = 0; page < (opts.maxPages ?? 5); page++) {
      const res = await this.get<{ data: WalletTrade[]; meta: { next_cursor: string | null } }>(
        `/onchain/networks/solana/wallets/${wallet}/trades`,
        { ...range, per_page: 300, include_anomalous: true, cursor },
      )
      out.push(...res.data)
      if (!res.meta.next_cursor) return { more: false, trades: out }
      cursor = res.meta.next_cursor
    }
    return { more: true, trades: out }
  }

  walletPnl(wallet: string) {
    return this.get<{ data: { attributes: WalletPnlAttributes } }>(
      `/onchain/wallets/${wallet}/pnl`,
      {
        networks: 'solana',
        sort: 'realized_pnl_usd_desc',
        per_page: 50,
      },
      120_000,
    )
  }

  walletBalances(wallet: string) {
    return this.get<{ data: { attributes: WalletBalancesAttributes } }>(
      `/onchain/wallets/${wallet}/balances`,
      {
        networks: 'solana',
        value_usd_min: 1,
        per_page: 50,
      },
      120_000,
    )
  }

  /** Current USD prices for Solana tokens, cached per token for 30 s. */
  async tokenPrices(addresses: string[]): Promise<Record<string, number>> {
    const quotes = await this.tokenQuotes(addresses)
    const out: Record<string, number> = {}
    for (const [a, q] of Object.entries(quotes)) if (q.priceUsd != null) out[a] = q.priceUsd
    return out
  }

  /**
   * Prices fit to score a league with. A token whose pools hold under MIN_MARK_LIQUIDITY_USD is
   * `capped`: its price may mark a position down but never up, so a thin coin someone can pump
   * themselves can't inflate their return, and one that rugged still counts as the loss it is.
   */
  async tokenMarks(addresses: string[]): Promise<{ marks: Record<string, number>; capped: Set<string> }> {
    const quotes = await this.tokenQuotes(addresses)
    const marks: Record<string, number> = {}
    const capped = new Set<string>()
    for (const [a, q] of Object.entries(quotes)) {
      if (q.priceUsd == null) continue
      marks[a] = q.priceUsd
      if ((q.reserveUsd ?? 0) < MIN_MARK_LIQUIDITY_USD) capped.add(a)
    }
    return { capped, marks }
  }

  private async tokenQuotes(addresses: string[]) {
    const out: Record<string, { priceUsd: number | null; reserveUsd: number | null }> = {}
    const missing: string[] = []
    for (const a of unique(addresses)) {
      const hit = prices.get(a)
      if (hit === undefined) missing.push(a)
      else out[a] = hit
    }
    for (const batch of chunk(missing, 100)) {
      const res = await this.get<{
        data: {
          attributes: {
            token_prices: Record<string, string | null>
            total_reserve_in_usd?: Record<string, string | null>
          }
        }
      }>(`/onchain/simple/networks/solana/token_price/${batch.join(',')}`, { include_total_reserve_in_usd: true })
      const { token_prices: got, total_reserve_in_usd: reserves = {} } = res.data.attributes
      for (const a of batch) {
        const q = {
          priceUsd: got[a] != null ? Number(got[a]) : null,
          reserveUsd: reserves[a] != null ? Number(reserves[a]) : null,
        }
        prices.set(a, q, PRICE_TTL_MS)
        out[a] = q
      }
    }
    return out
  }

  /** Symbol, name and image for up to 30 tokens per request. */
  async tokensMeta(addresses: string[]): Promise<TokenMeta[]> {
    const out: TokenMeta[] = []
    for (const batch of chunk(unique(addresses), 30)) {
      const res = await this.get<{
        data: { attributes: { address: string; symbol: string; name: string; image_url: string | null } }[]
      }>(`/onchain/networks/solana/tokens/multi/${batch.join(',')}`)
      for (const t of res.data) {
        const a = t.attributes
        out.push({
          address: a.address,
          symbol: a.symbol,
          name: a.name,
          imageUrl: a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
        })
      }
    }
    return out
  }

  /** Tokens of the pools trending on Solana over the last day, one entry per token, best first. */
  async trendingTokens(limit = 10): Promise<TrendingToken[]> {
    const res = await this.get<{
      data: {
        attributes: {
          name: string
          address: string
          base_token_price_usd: string | null
          price_change_percentage?: { h24?: string }
          volume_usd?: { h24?: string }
        }
        relationships?: { base_token?: { data?: { id: string } } }
      }[]
      included?: { id: string; attributes: { address: string; symbol: string; name: string; image_url: string | null } }[]
    }>('/onchain/networks/solana/trending_pools', { include: 'base_token', duration: '24h' }, 300_000)
    const tokens = new Map((res.included ?? []).map((t) => [t.id, t.attributes]))
    const num = (v: string | null | undefined) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)
    const out: TrendingToken[] = []
    const seen = new Set<string>()
    for (const p of res.data) {
      const t = tokens.get(p.relationships?.base_token?.data?.id ?? '')
      if (!t || seen.has(t.address) || NOT_A_PICK.has(t.address)) continue
      // Anyone can launch a token: names carrying slurs never reach the screen.
      if (isOffensive(t.name, t.symbol, p.attributes.name)) continue
      seen.add(t.address)
      out.push({
        address: t.address,
        symbol: t.symbol,
        name: t.name,
        // A logo can't be vetted here, and any token can upload one: initials stand in.
        imageUrl: null,
        priceUsd: num(p.attributes.base_token_price_usd),
        change24hPct: num(p.attributes.price_change_percentage?.h24),
        volume24hUsd: num(p.attributes.volume_usd?.h24),
        pool: p.attributes.name,
        poolAddress: p.attributes.address,
      })
      if (out.length >= limit) break
    }
    return out
  }

  /** A pool's swaps from the last day, at least `minUsd` each, cached for five minutes. */
  async poolTrades(pool: string, minUsd = 500): Promise<PoolTrade[]> {
    const res = await this.get<{
      data: { attributes: { tx_from_address: string; kind: string; volume_in_usd: string } }[]
    }>(`/onchain/networks/solana/pools/${pool}/trades`, { trade_volume_in_usd_greater_than: minUsd }, 300_000)
    return res.data
      .filter((t) => t.attributes.tx_from_address && (t.attributes.kind === 'buy' || t.attributes.kind === 'sell'))
      .map((t) => ({
        wallet: t.attributes.tx_from_address,
        side: t.attributes.kind as 'buy' | 'sell',
        volumeUsd: Number(t.attributes.volume_in_usd) || 0,
      }))
  }

  tokenInfo(address: string) {
    return this.get<{ data: { attributes: Record<string, unknown> } }>(`/onchain/networks/solana/tokens/${address}/info`, {}, 600_000)
  }

  tokenPools(address: string) {
    return this.get<{
      data: {
        attributes: { address: string; name: string; reserve_in_usd: string; volume_usd: { h24: string } }
        relationships?: unknown
      }[]
    }>(`/onchain/networks/solana/tokens/${address}/pools`, { sort: 'h24_volume_usd_liquidity_desc' }, 60_000)
  }

  /** OHLCV rows as [unix seconds, open, high, low, close, volume], oldest first. */
  async tokenOhlcv(address: string, timeframe: 'minute' | 'hour' | 'day', aggregate: number, limit: number) {
    const res = await this.get<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>(
      `/onchain/networks/solana/tokens/${address}/ohlcv/${timeframe}`,
      { aggregate, limit, currency: 'usd' },
      120_000,
    )
    return [...res.data.attributes.ohlcv_list].sort((a, b) => a[0] - b[0])
  }
}

export interface WalletPnlAttributes {
  wallet_address: string
  total_realized_pnl_usd: string | null
  total_unrealized_pnl_usd: string | null
  total_tokens: number
  token_stats: {
    address: string
    name: string
    symbol: string
    realized_pnl_usd: string | null
    unrealized_pnl_usd: string | null
    average_buy_price_usd: string | null
    total_buy_usd: string
    total_sell_usd: string
  }[]
}

export interface WalletBalancesAttributes {
  total_value_usd: string | null
  balances: {
    address: string
    name: string
    symbol: string
    balance: string | null
    price_usd: string | null
    value_usd: string | null
    h24_price_change_percentage: string | null
  }[]
}

function toIsoMinute(d: Date) {
  return d.toISOString().slice(0, 16)
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function unique<T>(items: T[]) {
  return [...new Set(items)]
}
