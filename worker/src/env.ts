export interface Env {
  DB: D1Database
  COINGECKO_API_KEY: string
  COINGECKO_BASE_URL: string
  SOLANA_RPC_URL: string
  /** Optional: where devnet kudos are checked (see devnetRpcUrl). */
  SOLANA_DEVNET_RPC_URL?: string
  SIWS_DOMAIN: string
  /** Wallets the cron reads per run; see cronSyncWallets. */
  CRON_SYNC_WALLETS?: string
  /** Where the invite page sends someone without the app (an APK release or the dApp Store), once there is one. */
  INSTALL_URL?: string
  /** Per-wallet limit on signed-in API calls (wrangler.jsonc ratelimits). */
  API_LIMITER?: RateLimit
  /** Per-IP limit on sign-in calls. */
  AUTH_LIMITER?: RateLimit
  /** Per-IP limit on the mainnet RPC pass-through. */
  RPC_LIMITER?: RateLimit
  /** /rpc per IP: guest wallets cost nothing to make, so one script can't spread over many. */
  RPC_IP_LIMITER?: RateLimit
  /** Scouts added per IP: each starts a CoinGecko sync, and guest wallets are free to make. */
  SCOUT_IP_LIMITER?: RateLimit
  /** Invite and shared-week pages, by IP. */
  PAGE_LIMITER?: RateLimit
}
