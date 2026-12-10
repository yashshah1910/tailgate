// End-to-end check of a running API: two throwaway wallets sign in, one creates a crew,
// the other joins with the invite code, then both read the crew.
// Usage: node scripts/smoke.mjs [baseUrl]   (default http://localhost:8787)
import { ed25519 } from '@noble/curves/ed25519'
import { getBase58Decoder } from '@solana/kit'
import { createSignInMessage } from '@solana/wallet-standard-util'

const base = process.argv[2] ?? 'http://localhost:8787'

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  console.log(method, path, res.status, JSON.stringify(json).slice(0, 160))
  return { status: res.status, json }
}

async function signIn() {
  const secret = ed25519.utils.randomPrivateKey()
  const address = getBase58Decoder().decode(ed25519.getPublicKey(secret))
  const { json: issued } = await call('POST', '/auth/nonce')
  const signedMessage = createSignInMessage({ ...issued, address })
  const signature = ed25519.sign(signedMessage, secret)
  const proof = { address, nonce: issued.nonce, signature: [...signature], signedMessage: [...signedMessage] }
  const { json } = await call('POST', '/auth/verify', proof)
  const replay = await call('POST', '/auth/verify', proof)
  if (replay.status !== 400) throw new Error('nonce replay was accepted')
  return json.token
}

const fail = (msg) => {
  console.error('FAIL:', msg)
  process.exit(1)
}

await call('GET', '/health')
const alice = await signIn()
const bob = await signIn()
if (!alice || !bob) fail('sign-in failed')
if ((await call('GET', '/crews')).status !== 401) fail('crews without a session should be 401')

const { json: crew } = await call('POST', '/crews', { name: 'Smoke test crew' }, alice)
if ((await call('GET', `/crews/${crew.id}`, undefined, bob)).status !== 403) fail('non-member could read the crew')
await call('POST', '/crews/join', { code: crew.inviteCode }, bob)
const { json: detail } = await call('GET', `/crews/${crew.id}`, undefined, bob)
if (detail.members.length !== 2) fail('expected 2 members')
await call('GET', '/athletes/me', undefined, bob)
await call('GET', `/crews/${crew.id}/feed`, undefined, alice)
await call('GET', `/crews/${crew.id}/league`, undefined, alice)
// Needs a working CoinGecko key: JUP's token sheet.
const jup = await call('GET', '/token/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', undefined, alice)
if (jup.status !== 200 || !jup.json.priceUsd) fail('token sheet failed: is COINGECKO_API_KEY set?')
console.log('OK')
