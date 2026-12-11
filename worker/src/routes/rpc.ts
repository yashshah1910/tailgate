import { Hono } from 'hono'
import { rateLimit } from '../rate-limit'
import { requireSession, type AppEnv } from '../session'

/**
 * The read calls the app makes against mainnet. The RPC endpoint carries a paid key, so it
 * lives here as a secret instead of in the APK; anything else is refused. The wallet sends
 * transactions itself, so no send or write method passes through.
 */
export const RPC_METHODS = new Set([
  'getBalance',
  'getBlockHeight',
  'getLatestBlockhash',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getSlot',
  'getTokenAccountsByOwner',
  'getTransaction',
])

const MAX_BODY = 8_192

type RpcCall = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }

function refuse(id: unknown, code: number, message: string, status: 400 | 403 | 413 = 400) {
  return Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status })
}

export const rpc = new Hono<AppEnv>()
// Signed-in callers only, limited per wallet and per IP: the key's credits also pay for sign-in
// checks, so a script must not be able to spend them, even by making many guest wallets.
rpc.use('*', rateLimit('RPC_IP_LIMITER', { by: 'ip' }), requireSession, rateLimit('RPC_LIMITER'))

rpc.post('/', async (c) => {
  const text = await c.req.text()
  if (text.length > MAX_BODY) return refuse(null, -32600, 'Request too large.', 413)
  let call: RpcCall
  try {
    call = JSON.parse(text) as RpcCall
  } catch {
    return refuse(null, -32700, 'Parse error.')
  }
  // One call at a time: a batch would let a single request fan out past the rate limit.
  if (!call || typeof call !== 'object' || Array.isArray(call)) return refuse(null, -32600, 'Send one JSON-RPC call.')
  if (typeof call.method !== 'string' || !RPC_METHODS.has(call.method))
    return refuse(call.id, -32601, 'Method not available through Tailgate.', 403)

  const upstream = await fetch(c.env.SOLANA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: call.id ?? null, method: call.method, params: call.params ?? [] }),
  })
  // Pass the answer through as is; never echo the upstream URL or its headers.
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
  })
})
