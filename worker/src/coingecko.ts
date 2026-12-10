import type { Env } from './env'
import { TtlCache } from './ttl-cache'

/** Upstream responses shared by every request this isolate serves. Keys hold no secrets. */
const responses = new TtlCache<Promise<unknown>>(400)
const prices = new TtlCache<number | null>(5000)
const PRICE_TTL_MS = 30_000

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

/** Thin client for the CoinGecko endpoints Tailgate uses. The key never leaves the worker. */
export class CoinGecko {
  constructor(private readonly env: Pick<Env, 'COINGECKO_API_KEY' | 'COINGECKO_BASE_URL'>) {}

  /** GET a CoinGecko path. With `ttlMs`, identical calls within that window reuse one response. */
  private get<T>(
    path: string,
    query: Record<string, string | number | boolean | undefined> = {},
    ttlMs = 0,
  ): Promise<T> {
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
  async walletTrades(wallet: string, opts: { from?: Date; to?: Date; maxPages?: number } = {}): Promise<WalletTrade[]> {
    const out: WalletTrade[] = []
    let cursor: string | undefined
    const range =
      opts.from && opts.to ? { from: toIsoMinute(opts.from), to: toIsoMinute(opts.to) } : { from: undefined, to: undefined }
    for (let page = 0; page < (opts.maxPages ?? 5); page++) {
      const res = await this.get<{ data: WalletTrade[]; meta: { next_cursor: string | null } }>(
        `/onchain/networks/solana/wallets/${wallet}/trades`,
        { ...range, per_page: 300, include_anomalous: true, cursor },
      )
      out.push(...res.data)
      if (!res.meta.next_cursor) break
      cursor = res.meta.next_cursor
    }
    return out
  }

  walletPnl(wallet: string) {
    return this.get<{ data: { attributes: WalletPnlAttributes } }>(`/onchain/wallets/${wallet}/pnl`, {
      networks: 'solana',
      sort: 'realized_pnl_usd_desc',
      per_page: 50,
    }, 120_000)
  }

  walletBalances(wallet: string) {
    return this.get<{ data: { attributes: WalletBalancesAttributes } }>(`/onchain/wallets/${wallet}/balances`, {
      networks: 'solana',
      value_usd_min: 1,
      per_page: 50,
    }, 120_000)
  }

  /** Current USD prices for up to 100 Solana token addresses. */
  async tokenPrices(addresses: string[]): Promise<Record<string, number>> {
    const out: Record<string, number> = {}
    // Prices are cached per token for 30 s, so only tokens not seen recently go upstream.
    const missing: string[] = []
    for (const a of unique(addresses)) {
      const hit = prices.get(a)
      if (hit === undefined) missing.push(a)
      else if (hit != null) out[a] = hit
    }
    for (const batch of chunk(missing, 100)) {
      const res = await this.get<{ data: { attributes: { token_prices: Record<string, string | null> } } }>(
        `/onchain/simple/networks/solana/token_price/${batch.join(',')}`,
      )
      const got = res.data.attributes.token_prices
      for (const a of batch) {
        const price = got[a] != null ? Number(got[a]) : null
        prices.set(a, price, PRICE_TTL_MS)
        if (price != null) out[a] = price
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

  tokenInfo(address: string) {
    return this.get<{ data: { attributes: Record<string, unknown> } }>(`/onchain/networks/solana/tokens/${address}/info`, {}, 600_000)
  }

  tokenPools(address: string) {
    return this.get<{ data: { attributes: { address: string; name: string; reserve_in_usd: string; volume_usd: { h24: string } }; relationships?: unknown }[] }>(
      `/onchain/networks/solana/tokens/${address}/pools`,
      { sort: 'h24_volume_usd_liquidity_desc' },
      60_000,
    )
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
