export interface Env {
  DB: D1Database
  COINGECKO_API_KEY: string
  COINGECKO_BASE_URL: string
  SOLANA_RPC_URL: string
  SIWS_DOMAIN: string
  /** Per-wallet limit on signed-in API calls (wrangler.jsonc ratelimits). */
  API_LIMITER?: RateLimit
  /** Per-IP limit on sign-in calls. */
  AUTH_LIMITER?: RateLimit
}
