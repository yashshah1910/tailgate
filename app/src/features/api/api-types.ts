export interface Athlete {
  wallet: string
  sgtMint: string | null
  skrName: string | null
  verified: boolean
}

export interface MemberView {
  wallet: string
  name: string | null
  verified: boolean
  isDemoWallet: boolean
  /** A public wallet the crew follows without an invite. */
  isScout?: boolean
  /** You added this scout, so you can drop it. */
  scoutedByYou?: boolean
}

export interface CrewSummary {
  id: string
  name: string
  isDemo: boolean
  members: number
  /** Public wallets the crew follows without an invite; not counted in members. */
  scouts?: number
  joined: boolean
}

export interface CrewDetail {
  id: string
  name: string
  isDemo: boolean
  /** You started this crew, so you can change its code and remove people. */
  isCreator?: boolean
  inviteCode: string | null
  members: MemberView[]
}

export interface TokenRef {
  address: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
}

export interface FeedItem {
  id: string
  athlete: MemberView
  side: 'buy' | 'sell'
  token: TokenRef
  tokenAmount: number | null
  volumeUsd: number | null
  priceUsd: number
  nowPriceUsd: number | null
  changePct: number | null
  dex: string | null
  txHash: string
  at: number
  isAnomalous: boolean
  kudos: number
  /** You already gave kudos for this trade (on any cluster). */
  youGaveKudos: boolean
  /** Crewmates who copied this trade, checked on chain. */
  tails?: number
  youTailed?: boolean
  /** For a buy: when they first sold that token afterwards, if they have. */
  soldAt?: number | null
  /** Their round trip on a buy they've got out of: sell price against buy price. */
  soldPct?: number | null
  /** The average price they sold at on the way out. */
  soldPriceUsd?: number | null
  /** Why the trader made the move, in their words; only they can write it. */
  note?: string | null
}

export interface CrewLeagueRow {
  rank: number | null
  athlete: MemberView
  /** Null when the athlete hides amounts. */
  boughtUsd: number | null
  pnlUsd: number | null
  roiPct: number
  winRate: number | null
  trades: number
  best: { tokenAddress: string; returnPct: number } | null
  ranked: boolean
}

export interface SeekerLeagueRow {
  rank: number
  wallet: string
  name: string | null
  isYou: boolean
  roiPct: number
  winRate: number | null
  trades: number
  bestTokenAddress: string | null
}

/** A token whose pool is trending on Solana, from CoinGecko's on-chain data. */
export interface TrendingToken extends TokenRef {
  priceUsd: number | null
  change24hPct: number | null
  volume24hUsd: number | null
  pool: string
}

export interface PulseToken extends TokenRef {
  buyers: number
  sellers: number
  priceUsd: number | null
}

export interface TokenSheet {
  address: string
  name: string | null
  symbol: string | null
  imageUrl: string | null
  /** The mint's decimals read on chain; null if the RPC was unreachable. */
  decimals: number | null
  priceUsd: number | null
  solPriceUsd: number | null
  chart: { t: number; close: number }[]
  chartRange?: '7d' | '24h'
  /** `id` is missing from servers older than the opened-trade line. */
  entries: { id?: string; wallet: string; side: string; priceUsd: number; at: number; name: string | null }[]
  /** Opened on a crew buy: when the trader got out of it (half sold), else null. */
  tradeSoldAt?: number | null
  safety: {
    gtScore: number | null
    /** Null when neither the chain nor CoinGecko could say. */
    mintAuthorityRevoked: boolean | null
    freezeAuthorityRevoked: boolean | null
    honeypot: string
    /** A regulated issuer (e.g. xStocks) holding the mint authority, known from the chain. */
    issuer?: string | null
    /** A bridge (e.g. Wormhole) whose program alone mints this wrapped token. */
    bridge?: string | null
    /** Token-2022 extensions that let someone else move, block, tax or freeze tokens; null if unread. */
    extensions?: string[] | null
    /** Risky extensions the recognised issuer is known to use, so not flagged. */
    issuerExtensions?: string[]
    holders: number | null
    top10HolderPct: number | null
  }
  pool: { address: string; name: string; reserveUsd: number; volume24hUsd: number } | null
}

export interface AthleteCard {
  wallet: string
  name: string | null
  verified: boolean
  /** A Seeker League athlete outside your crews, whom you can scout. */
  scoutable?: boolean
  realizedPnlUsd: number | null
  unrealizedPnlUsd: number | null
  tokensTraded: number
  topTokens: {
    address: string
    symbol: string
    name: string
    imageUrl?: string | null
    realizedPnlUsd: number | null
    unrealizedPnlUsd: number | null
    boughtUsd: number | null
    /** Realized plus paper PnL over money put in, in percent. Shown when amounts are hidden. */
    returnPct: number | null
  }[]
  holdingsUsd: number | null
  holdings: {
    address: string
    symbol: string
    name: string
    imageUrl?: string | null
    valueUsd: number | null
    change24hPct: number | null
  }[]
}
