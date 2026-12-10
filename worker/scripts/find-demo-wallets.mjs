// Finds active, human-paced public Solana wallets for the labelled demo crew, and measures
// how fresh CoinGecko's wallet-trade index is (age of each wallet's latest indexed trade).
// Usage: node --env-file=.dev.vars scripts/find-demo-wallets.mjs
const KEY = process.env.COINGECKO_API_KEY
const BASE = process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3'
if (!KEY) throw new Error('COINGECKO_API_KEY is not set')

const TOKENS = {
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  POPCAT: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
}
const QUOTES = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
])

async function get(path) {
  const res = await fetch(BASE + path, { headers: { accept: 'application/json', 'x-cg-pro-api-key': KEY } })
  if (!res.ok) throw new Error(`${res.status} ${path.split('?')[0]}: ${(await res.text()).slice(0, 160)}`)
  return res.json()
}

// Add this week's trending Solana tokens: their traders are the ones active right now.
const trending = await get('/onchain/networks/solana/trending_pools?include=base_token&duration=24h')
for (const pool of trending.data.slice(0, 12)) {
  const base = pool.relationships?.base_token?.data?.id?.replace('solana_', '')
  if (base && !QUOTES.has(base)) TOKENS[pool.attributes.name.split(' / ')[0]] = base
}

const candidates = new Map()
const bots = new Map()
for (const [sym, addr] of Object.entries(TOKENS)) {
  let res
  try {
    res = await get(`/onchain/networks/solana/tokens/${addr}/top_traders?traders=50&include_address_label=true`)
  } catch (e) {
    console.log(`skip ${sym}: ${e.message}`)
    continue
  }
  for (const t of res.data.attributes.traders) {
    const trades = (t.total_buy_count ?? 0) + (t.total_sell_count ?? 0)
    // Skip labelled entities (exchanges, protocols) and bots with thousands of trades.
    if (!t.label && !t.type && trades > 2000 && bots.size < 6) bots.set(t.address, sym)
    if (t.label || t.type || trades < 3 || trades > 400) continue
    if (!candidates.has(t.address)) candidates.set(t.address, sym)
  }
}
console.log(`candidates: ${candidates.size}`)

const rows = []
for (const [wallet, via] of [...[...bots].map(([w, s]) => [w, `bot:${s}`]), ...[...candidates].slice(0, 60)]) {
  const res = await get(`/onchain/networks/solana/wallets/${wallet}/trades?per_page=300`)
  const trades = res.data.map((t) => t.attributes)
  if (!trades.length) continue
  const latest = Math.max(...trades.map((t) => Date.parse(t.block_timestamp)))
  const usd = trades.map((t) => Number(t.volume_in_usd ?? 0)).sort((a, b) => a - b)
  const tokens = new Set(trades.flatMap((t) => [t.from_token_address, t.to_token_address]).filter((a) => !QUOTES.has(a)))
  rows.push({
    wallet,
    via,
    trades7d: trades.length,
    latestMinAgo: Math.round((Date.now() - latest) / 60000),
    medianUsd: Math.round(usd[Math.floor(usd.length / 2)]),
    tokens: tokens.size,
  })
}
rows.sort((a, b) => a.latestMinAgo - b.latestMinAgo)
console.table(rows.filter((r) => r.via.startsWith('bot:')))
console.table(rows.filter((r) => !r.via.startsWith('bot:') && r.trades7d >= 3).slice(0, 25))
