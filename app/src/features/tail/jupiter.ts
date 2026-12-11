// Jupiter Swap API (keyless lite endpoint). The app builds the swap here and the
// wallet signs and sends it through Mobile Wallet Adapter; no key or custody involved.
const JUPITER = 'https://lite-api.jup.ag/swap/v1'

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const SOL_MINT = 'So11111111111111111111111111111111111111112'

export interface JupiterQuote {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  priceImpactPct: string
  slippageBps: number
  routePlan: { swapInfo: { label: string } }[]
}

export async function getQuote({
  inputMint,
  outputMint,
  amount,
  slippageBps,
}: {
  inputMint: string
  outputMint: string
  amount: bigint
  slippageBps: number
}) {
  const url = `${JUPITER}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}`
  const { res, json } = await jupiterFetch(url)
  if (!res.ok || json.error) throw new Error(json.error ?? 'No route found for this token right now.')
  return json as unknown as JupiterQuote
}

/** Returns the base64 versioned transaction for the wallet to sign and send. */
export async function buildSwap(quote: JupiterQuote, userPublicKey: string) {
  const { res, json } = await jupiterFetch(`${JUPITER}/swap`, {
    body: JSON.stringify({
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'medium' } },
      quoteResponse: quote,
      userPublicKey,
    }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  if (!res.ok || !json.swapTransaction) throw new Error(json.error ?? 'Could not build the swap.')
  return json as unknown as { swapTransaction: string; lastValidBlockHeight: number }
}

const JUPITER_TIMEOUT_MS = 15_000

/**
 * Jupiter, with a timeout and a plain answer when it's down: a rate limit or outage replies with an
 * HTML page, which would otherwise surface as a JSON parse error.
 */
async function jupiterFetch(url: string, init: RequestInit = {}) {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), JUPITER_TIMEOUT_MS)
  const busy = 'Jupiter is busy right now. Try again in a moment.'
  try {
    const res = await fetch(url, { ...init, signal: abort.signal }).catch(() => {
      throw new Error(abort.signal.aborted ? busy : "Can't reach Jupiter. Check your connection and try again.")
    })
    const json = (await res.json().catch(() => null)) as (Record<string, unknown> & { error?: string }) | null
    if (!json)
      throw new Error(res.status === 429 || res.status >= 500 ? busy : 'Jupiter sent an answer Tailgate can’t read.')
    return { json, res }
  } finally {
    clearTimeout(timer)
  }
}

/** USD amount to the input token's smallest unit. */
export function toInputAmount(usd: number, payWith: 'USDC' | 'SOL', solPriceUsd: number | null): bigint | null {
  if (payWith === 'USDC') return BigInt(Math.round(usd * 1e6))
  if (!solPriceUsd) return null
  return BigInt(Math.round((usd / solPriceUsd) * 1e9))
}
