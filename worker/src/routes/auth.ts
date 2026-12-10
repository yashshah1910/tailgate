import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import { address, createSolanaRpc } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { rateLimit } from '../rate-limit'
import { createSession, requireSession, sha256Hex, type AppEnv } from '../session'
import { createIssuedSignIn, verifySiws, type IssuedSignIn, type SignInProof } from '../siws'

export const auth = new Hono<AppEnv>()
auth.use('*', rateLimit('AUTH_LIMITER'))

/** Step 1: the server issues the whole sign-in payload and keeps it for 5 minutes. */
auth.post('/nonce', async (c) => {
  const issued = createIssuedSignIn(c.env.SIWS_DOMAIN)
  await c.env.DB.prepare('INSERT INTO siws_nonces (nonce, payload, expires_at) VALUES (?, ?, ?)')
    .bind(issued.nonce, JSON.stringify(issued), Date.parse(issued.expirationTime))
    .run()
  return c.json(issued)
})

/**
 * Step 2: verify the signed payload, then look up the wallet's Seeker Genesis Token on mainnet.
 * A wallet with an SGT becomes a verified athlete; one without is a guest (crews only, no Seeker League).
 */
auth.post('/verify', async (c) => {
  const proof = await c.req.json<SignInProof>()
  // Consume the nonce atomically so one signature can never be used twice.
  const row = await c.env.DB.prepare('DELETE FROM siws_nonces WHERE nonce = ? AND expires_at > ? RETURNING payload')
    .bind(String(proof.nonce), Date.now())
    .first<{ payload: string }>()
  if (!row) throw new HTTPException(400, { message: 'Sign-in request expired. Try again.' })
  const issued = JSON.parse(row.payload) as IssuedSignIn
  if (!verifySiws(issued, proof)) throw new HTTPException(401, { message: 'Signature did not verify.' })

  const wallet = proof.address
  const rpc = createSolanaRpc(c.env.SOLANA_RPC_URL)
  let sgtMints: string[]
  let skrName: string | null = null
  try {
    sgtMints = (await getSeekerGenesisTokens(rpc, address(wallet))).map((t) => t.mint.toString())
    skrName = await getPrimarySkrDomain(rpc, address(wallet)).catch(() => null)
  } catch (err) {
    console.error('SGT lookup failed', err)
    // An RPC outage must not read as "you don't own a Seeker".
    throw new HTTPException(503, { message: 'Could not reach Solana to check your Seeker. Try again.' })
  }

  const now = Date.now()
  await c.env.DB.prepare(
    // New athletes start private: crews see % moves, not amounts, until they choose otherwise.
    `INSERT INTO athletes (wallet, skr_name, show_amounts, created_at) VALUES (?, ?, 0, ?)
     ON CONFLICT (wallet) DO UPDATE SET skr_name = excluded.skr_name`,
  )
    .bind(wallet, skrName, now)
    .run()

  // One device, one athlete: the SGT mint is the identity. If this device's SGT was bound to
  // another wallet, the latest signed proof of ownership wins and the old binding is cleared.
  const sgtMint = sgtMints[0] ?? null
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE athletes SET sgt_mint = NULL WHERE sgt_mint = ? AND wallet != ?').bind(sgtMint, wallet),
    c.env.DB.prepare('UPDATE athletes SET sgt_mint = ? WHERE wallet = ?').bind(sgtMint, wallet),
    // Only Seekers on the public board can be scouted. Signing in without one (or losing the
    // token to another wallet) ends every crew's scouting of you, whenever they started it.
    c.env.DB.prepare(
      `DELETE FROM crew_members WHERE scouted_by IS NOT NULL
         AND wallet IN (SELECT wallet FROM athletes WHERE (wallet = ? OR sgt_mint IS NULL) AND (sgt_mint IS NULL OR in_seeker_league = 0))`,
    ).bind(wallet),
  ])

  const token = await createSession(c.env.DB, wallet, now)
  return c.json({ token, athlete: { wallet, sgtMint, skrName, verified: sgtMint != null } })
})

/** Ends this session on the server and stops pushes to this device, so a copied token is useless. */
auth.post('/logout', requireSession, async (c) => {
  const header = c.req.header('authorization') ?? ''
  const { pushToken } = await c.req.json<{ pushToken?: string }>().catch(() => ({ pushToken: undefined }))
  const stmts = [c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(header.slice(7)))]
  if (pushToken) stmts.push(c.env.DB.prepare('DELETE FROM push_tokens WHERE token = ? AND wallet = ?').bind(pushToken, c.var.wallet))
  await c.env.DB.batch(stmts)
  return c.json({ ok: true })
})
