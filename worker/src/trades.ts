import type { WalletTrade } from './coingecko'

export const SOL = 'So11111111111111111111111111111111111111112'
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'

/** Tokens treated as "money" rather than as a position. */
export const QUOTE_TOKENS = new Set([SOL, USDC, USDT])

export interface Trade {
  id: string
  wallet: string
  blockTs: number
  txHash: string
  side: 'buy' | 'sell'
  tokenAddress: string
  quoteAddress: string
  tokenAmount: number
  priceUsd: number
  volumeUsd: number
  poolDex: string | null
  isAnomalous: boolean
}

/**
 * Turns a CoinGecko wallet trade into a buy or sell of one token.
 * Paying SOL/USDC/USDT for a token is a buy of that token; receiving them is a sell.
 * A swap between two non-quote tokens counts as a buy of the token received.
 * Returns null for swaps between two quote tokens and trades without a usable USD price.
 */
export function normalizeTrade(wallet: string, t: WalletTrade): Trade | null {
  const a = t.attributes
  const fromIsQuote = QUOTE_TOKENS.has(a.from_token_address)
  const toIsQuote = QUOTE_TOKENS.has(a.to_token_address)
  // SOL <-> USDC and similar is moving cash around, not taking a position.
  if (fromIsQuote && toIsQuote) return null
  const isSell = toIsQuote && !fromIsQuote

  const tokenAddress = isSell ? a.from_token_address : a.to_token_address
  const quoteAddress = isSell ? a.to_token_address : a.from_token_address
  const tokenAmount = Number(isSell ? a.from_token_amount : a.to_token_amount)
  const priceUsd = Number(isSell ? a.price_from_in_usd : a.price_to_in_usd)
  const volumeUsd = a.volume_in_usd != null ? Number(a.volume_in_usd) : tokenAmount * priceUsd

  if (!(priceUsd > 0) || !(tokenAmount > 0) || !Number.isFinite(volumeUsd)) return null

  return {
    id: t.id,
    wallet,
    blockTs: Date.parse(a.block_timestamp),
    txHash: a.tx_hash,
    side: isSell ? 'sell' : 'buy',
    tokenAddress,
    quoteAddress,
    tokenAmount,
    priceUsd,
    volumeUsd,
    poolDex: a.pool_dex,
    isAnomalous: a.is_anomalous,
  }
}

/** Percent move of the token since the trade, e.g. 6.2 for +6.2%. */
export function changeSinceTrade(trade: Pick<Trade, 'priceUsd'>, nowPriceUsd: number | undefined): number | null {
  if (nowPriceUsd == null || !(trade.priceUsd > 0)) return null
  return (nowPriceUsd / trade.priceUsd - 1) * 100
}
