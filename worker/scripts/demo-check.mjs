// Signs in with a throwaway wallet and prints the demo crew's live feed and weekly table.
// Usage: node scripts/demo-check.mjs <apiBaseUrl>
import { ed25519 } from '@noble/curves/ed25519'
import { getBase58Decoder } from '@solana/kit'
import { createSignInMessage } from '@solana/wallet-standard-util'

const base = process.argv[2] ?? 'http://localhost:8787'
const post = (path, body) =>
  fetch(base + path, {
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  }).then((r) => r.json())

const secret = ed25519.utils.randomPrivateKey()
const address = getBase58Decoder().decode(ed25519.getPublicKey(secret))
const issued = await post('/auth/nonce')
const signedMessage = createSignInMessage({ ...issued, address })
const { token } = await post('/auth/verify', {
  address,
  nonce: issued.nonce,
  signature: [...ed25519.sign(signedMessage, secret)],
  signedMessage: [...signedMessage],
})
const get = (path) => fetch(base + path, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json())

const t0 = Date.now()
const feed = await get('/crews/demo/feed')
console.log(`feed: ${feed.items?.length ?? 0} trades in ${Date.now() - t0} ms${feed.error ? ` (${feed.error})` : ''}`)
for (const i of (feed.items ?? []).slice(0, 8)) {
  const mins = Math.round((Date.now() - i.at) / 60000)
  console.log(
    `  ${i.athlete.name.padEnd(14)} ${i.side.padEnd(4)} ${(i.token.symbol ?? '?').padEnd(10)} $${Math.round(i.volumeUsd)}`.padEnd(48),
    `${mins} min ago`.padEnd(12),
    i.changePct == null ? 'no price' : `${i.changePct.toFixed(1)}% since`,
  )
}
const league = await get('/crews/demo/league')
console.log('league:')
for (const r of league.rows ?? [])
  console.log(`  ${String(r.rank ?? '-').padEnd(3)} ${r.athlete.name.padEnd(14)} ROI ${r.roiPct.toFixed(1)}%  trades ${r.trades}`)
