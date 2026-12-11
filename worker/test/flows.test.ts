import { ed25519 } from '@noble/curves/ed25519'
import { getBase58Decoder } from '@solana/kit'
import { createSignInMessage } from '@solana/wallet-standard-util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'
import { kudosMemo, SKR_MINT, type ParsedTx } from '../src/kudos'
import { createSession } from '../src/session'
import type { IssuedSignIn } from '../src/siws'
import { createTestD1 } from './helpers/d1'

// The Seeker lookups go through RPC; the tests decide what they find.
const seeker = vi.hoisted(() => ({ mints: [] as string[], fail: false }))
vi.mock('@solana-mobile/skr-genesis-token', () => ({
  getSeekerGenesisTokens: async () => {
    if (seeker.fail) throw new Error('rpc down')
    return seeker.mints.map((mint) => ({ mint }))
  },
}))
vi.mock('@solana-mobile/skr-domain', () => ({ getPrimarySkrDomain: async () => null }))

let env: Env
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
/** A well-formed transaction signature (64 bytes, base58). */
const sig = (n: number) => getBase58Decoder().decode(new Uint8Array(64).fill(n))
/** What getTransaction answers for the kudos tests. */
let chainTx: ParsedTx | null = null
/** What CoinGecko quotes for token "Tok" right now, when a test sets it. */
let cgPrice: number | null = null

beforeEach(() => {
  seeker.mints = []
  seeker.fail = false
  chainTx = null
  cgPrice = null
  env = {
    DB: createTestD1(),
    COINGECKO_API_KEY: 'test',
    COINGECKO_PLAN: 'demo',
    COINGECKO_BASE_URL: 'https://cg.test/api/v3',
    SOLANA_RPC_URL: 'https://rpc.test',
    SIWS_DOMAIN: 'tailgate.test',
  } as unknown as Env
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.clone().text() : ''
      // Live balances for the exit check: nothing beyond the trades read, unless a test says so.
      if (body.includes('"getTokenAccountsByOwner"')) {
        const { id } = JSON.parse(body)
        return Response.json({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value: [] } })
      }
      if (body.includes('"getTransaction"')) {
        const { id } = JSON.parse(body)
        return Response.json({ jsonrpc: '2.0', id, result: chainTx })
      }
      const url = String(input instanceof Request ? input.url : input)
      if (cgPrice != null && url.includes('/token_price/'))
        return Response.json({
          data: { attributes: { token_prices: { Tok: String(cgPrice) }, total_reserve_in_usd: { Tok: '1000000' } } },
        })
      return Response.json({ data: [], meta: { next_cursor: null } })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

async function call(path: string, token?: string, body?: unknown) {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (token) headers.set('authorization', `Bearer ${token}`)
  const res = await worker.fetch(
    new Request(`https://api.test${path}`, { method: 'POST', headers, body: JSON.stringify(body ?? {}) }),
    env,
    ctx,
  )
  return { status: res.status, body: (await res.json()) as any }
}

function newWallet() {
  const secret = ed25519.utils.randomPrivateKey()
  return { secret, address: getBase58Decoder().decode(ed25519.getPublicKey(secret)) }
}

async function signIn(w = newWallet()) {
  const issued = (await call('/auth/nonce')).body as IssuedSignIn
  const signedMessage = createSignInMessage({ ...issued, address: w.address })
  const proof = {
    address: w.address,
    nonce: issued.nonce,
    signature: [...ed25519.sign(signedMessage, w.secret)],
    signedMessage: [...signedMessage],
  }
  return { proof, res: await call('/auth/verify', undefined, proof), wallet: w }
}

describe('sign in with Solana', () => {
  it('signs in a Seeker owner as a verified athlete', async () => {
    seeker.mints = ['sgt-mint-1']
    const { res, wallet } = await signIn()
    expect(res.status).toBe(200)
    expect(res.body.athlete).toMatchObject({ wallet: wallet.address, sgtMint: 'sgt-mint-1', verified: true })
    const me = await worker.fetch(
      new Request('https://api.test/athletes/me', { headers: { authorization: `Bearer ${res.body.token}` } }),
      env,
      ctx,
    )
    const body = (await me.json()) as any
    expect(body.verified).toBe(true)
    // Private until they choose: crews see % moves, not amounts.
    expect(body.showAmounts).toBe(false)
  })

  it('signs in a wallet without a Seeker as a guest', async () => {
    const { res } = await signIn()
    expect(res.body.athlete.verified).toBe(false)
  })

  it('never accepts the same signed proof twice', async () => {
    const { proof } = await signIn()
    expect((await call('/auth/verify', undefined, proof)).status).toBe(400)
  })

  it('moves a Seeker to the wallet that proved it most recently', async () => {
    seeker.mints = ['sgt-shared']
    const first = await signIn()
    await signIn()
    const row = await env.DB.prepare('SELECT sgt_mint FROM athletes WHERE wallet = ?').bind(first.wallet.address).first<any>()
    expect(row.sgt_mint).toBeNull()
  })

  it('leaves crews scouting a wallet untouched when it signs in, so nothing announces that it joined', async () => {
    const w = newWallet()
    await env.DB.prepare("INSERT INTO crews (id, name, invite_code, created_by, created_at) VALUES ('s', 's', 'SSSSSS', 'x', 0)").run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES ('s', ?, 'Whale', 0, 'x')")
      .bind(w.address)
      .run()
    expect((await signIn(w)).res.status).toBe(200)
    const left = await env.DB.prepare('SELECT label FROM crew_members WHERE wallet = ?').bind(w.address).first<any>()
    expect(left.label).toBe('Whale')
  })

  it("answers 503 when Solana can't be reached, rather than calling the user a guest", async () => {
    seeker.fail = true
    const { res } = await signIn()
    expect(res.status).toBe(503)
  })
})

describe('kudos', () => {
  async function setup() {
    const now = Date.now()
    for (const w of ['alice', 'bob']) await env.DB.prepare('INSERT INTO athletes (wallet, created_at) VALUES (?, ?)').bind(w, now).run()
    await env.DB.prepare("INSERT INTO crews (id, name, invite_code, created_by, created_at) VALUES ('c', 'c', 'CCCCCC', 'alice', ?)")
      .bind(now)
      .run()
    for (const w of ['alice', 'bob'])
      await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('c', ?, ?)").bind(w, now).run()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t1', 'bob', ?, 'sig', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(now)
      .run()
    return createSession(env.DB, 'alice')
  }

  function skrKudos(): ParsedTx {
    return {
      meta: { err: null, postTokenBalances: [{ accountIndex: 2, mint: SKR_MINT, owner: 'bob' }] },
      transaction: {
        message: {
          accountKeys: [
            { pubkey: 'alice', signer: true },
            { pubkey: 'bob', signer: false },
            { pubkey: 'bobAta', signer: false },
          ],
          instructions: [
            { program: 'spl-memo', parsed: kudosMemo('t1') },
            {
              program: 'spl-token',
              parsed: {
                type: 'transferChecked',
                info: { mint: SKR_MINT, authority: 'alice', destination: 'bobAta', tokenAmount: { amount: '1000000' } },
              },
            },
          ],
        },
      },
    }
  }

  it("counts a crewmate's verified SKR kudos once", async () => {
    const token = await setup()
    chainTx = skrKudos()
    const first = await call('/kudos', token, { tradeId: 't1', signature: sig(1), cluster: 'mainnet' })
    expect(first.body.error).toBeUndefined()
    expect(first.body).toMatchObject({ ok: true, skr: true, counted: true, kudos: 1 })
    const again = await call('/kudos', token, { tradeId: 't1', signature: sig(2), cluster: 'mainnet' })
    expect(again.status).toBe(409)
    // The same kudos reported again (the app retrying) is answered as before, not refused.
    const retry = await call('/kudos', token, { tradeId: 't1', signature: sig(1), cluster: 'mainnet' })
    expect(retry.body).toMatchObject({ counted: true, kudos: 1 })
  })

  it('keeps devnet practice kudos without counting them', async () => {
    const token = await setup()
    chainTx = skrKudos()
    const res = await call('/kudos', token, { tradeId: 't1', signature: sig(1), cluster: 'devnet' })
    expect(res.body).toMatchObject({ ok: true, counted: false, kudos: 0 })
  })

  it('refuses a malformed signature for good instead of asking for a retry', async () => {
    const token = await setup()
    expect((await call('/kudos', token, { tradeId: 't1', signature: 'nope', cluster: 'mainnet' })).status).toBe(400)
  })

  it('asks the app to retry while the transaction is not indexed yet', async () => {
    const token = await setup()
    const res = await call('/kudos', token, { tradeId: 't1', signature: sig(1), cluster: 'mainnet' })
    expect(res.status).toBe(503)
  })
})

describe('tails', () => {
  async function setup() {
    const now = Date.now()
    for (const w of ['alice', 'bob']) await env.DB.prepare('INSERT INTO athletes (wallet, created_at) VALUES (?, ?)').bind(w, now).run()
    await env.DB.prepare("INSERT INTO crews (id, name, invite_code, created_by, created_at) VALUES ('c', 'c', 'CCCCCC', 'alice', ?)")
      .bind(now)
      .run()
    for (const w of ['alice', 'bob'])
      await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('c', ?, ?)").bind(w, now).run()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t1', 'bob', ?, 'sig', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(now)
      .run()
    // Fresh sync marks, so reading the feed doesn't call CoinGecko.
    for (const w of ['alice', 'bob']) await env.DB.prepare('INSERT INTO wallet_sync (wallet, synced_at) VALUES (?, ?)').bind(w, now).run()
    return { alice: await createSession(env.DB, 'alice'), bob: await createSession(env.DB, 'bob') }
  }

  /** Alice swaps into (or out of) a token: her balance of it moves by `delta`. */
  function swapInto(
    mint: string,
    signer = 'alice',
    delta = 5n,
    blockTime = Math.ceil(Date.now() / 1000) + 5,
    program = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
  ) {
    const row = (amount: bigint) => ({ accountIndex: 1, mint, owner: 'alice', uiTokenAmount: { amount: String(amount) } })
    return {
      blockTime,
      meta: { err: null, postTokenBalances: [row(10n + delta)], preTokenBalances: [row(10n)] },
      transaction: {
        message: {
          accountKeys: [
            { pubkey: signer, signer: true },
            { pubkey: 'aliceTok', signer: false },
            { pubkey: program, signer: false },
          ],
          instructions: [{ programId: program }],
        },
      },
    } as unknown as ParsedTx
  }

  it("doesn't count a dust buy as a tail", async () => {
    const { alice } = await setup()
    // Five of the token's smallest units, at 6 decimals: worth nothing at any price.
    const dust = swapInto('Tok') as any
    for (const r of [...dust.meta.preTokenBalances, ...dust.meta.postTokenBalances]) r.uiTokenAmount.decimals = 6
    chainTx = dust
    const res = await call('/tails', alice, { tradeId: 't1', signature: sig(1) })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/Too small to count/)
  })

  it('counts a verified tail once and shows it on the feed', async () => {
    const { alice, bob } = await setup()
    chainTx = swapInto('Tok')
    const res = await call('/tails', alice, { tradeId: 't1', signature: sig(1) })
    expect(res.body).toMatchObject({ ok: true, tails: 1 })
    // A second swap on the same move isn't scored, and isn't reported as if it were.
    const again = await call('/tails', alice, { tradeId: 't1', signature: sig(2) })
    expect(again.status).toBe(409)
    // The first one reported again (a retry) is still fine.
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(200)
    const feed = await worker.fetch(new Request('https://api.test/crews/c/feed', { headers: { authorization: `Bearer ${bob}` } }), env, ctx)
    const item = ((await feed.json()) as any).items[0]
    expect(item).toMatchObject({ tails: 1, youTailed: false })
  })

  it('counts only a Jupiter swap: a transfer in from a second wallet bought nothing', async () => {
    const { alice } = await setup()
    chainTx = swapInto('Tok', 'alice', 5n, undefined, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
    const res = await call('/tails', alice, { tradeId: 't1', signature: sig(5) })
    expect(res.status).toBe(400)
    // Jupiter listed as a spare account, with only a transfer run, is still a transfer.
    const listed = swapInto('Tok', 'alice', 5n, undefined, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') as any
    listed.transaction.message.accountKeys.push({ pubkey: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', signer: false })
    chainTx = listed
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(7) })).status).toBe(400)
  })

  it('refuses a first report hours after its swap, so nobody reports only the winners', async () => {
    const { alice } = await setup()
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('early', 'bob', ?, 'sige', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(now - 4 * 3600_000)
      .run()
    chainTx = swapInto('Tok', 'alice', 5n, Math.floor((now - 3 * 3600_000) / 1000))
    const late = await call('/tails', alice, { tradeId: 'early', signature: sig(3) })
    expect(late.status).toBe(400)
    chainTx = swapInto('Tok', 'alice', 5n, Math.floor((now - 30 * 60_000) / 1000))
    expect((await call('/tails', alice, { tradeId: 'early', signature: sig(4) })).status).toBe(200)
  })

  it("counts a tail of the demo crew's traders, which nobody joins, but not of a stranger", async () => {
    const { alice } = await setup()
    const now = Date.now()
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('d', 'pro', 0)").run()
    for (const [id, w] of [
      ['p1', 'pro'],
      ['s1', 'stranger'],
    ])
      await env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, ?, ?, 'x', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
      )
        .bind(id, w, now)
        .run()
    chainTx = swapInto('Tok')
    expect((await call('/tails', alice, { tradeId: 'p1', signature: sig(1) })).status).toBe(200)
    expect((await call('/tails', alice, { tradeId: 's1', signature: sig(2) })).status).toBe(403)
  })

  it('refuses a swap of a different token, or one someone else signed', async () => {
    const { alice } = await setup()
    chainTx = swapInto('Other')
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
    chainTx = swapInto('Tok', 'mallory')
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
  })

  it("won't let you tail your own trade, and asks for a retry while unindexed", async () => {
    const { alice, bob } = await setup()
    chainTx = swapInto('Tok')
    expect((await call('/tails', bob, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
    chainTx = null
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(503)
  })

  it('refuses a sale of the token, or a swap from before the trade or days after it', async () => {
    const { alice } = await setup()
    chainTx = swapInto('Tok', 'alice', -5n)
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
    chainTx = swapInto('Tok', 'alice', 5n, Math.floor(Date.now() / 1000) - 3600)
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
    chainTx = swapInto('Tok', 'alice', 5n, Math.floor(Date.now() / 1000) + 2 * 86_400)
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
  })

  it('counts one swap once: a retry is fine, a second trade is refused', async () => {
    const { alice } = await setup()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t2', 'bob', ?, 'sig2', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now())
      .run()
    chainTx = swapInto('Tok')
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(200)
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(200)
    expect((await call('/tails', alice, { tradeId: 't2', signature: sig(1) })).status).toBe(409)
  })

  it('refuses a buy as a tail once the trader had already sold out of it', async () => {
    const { alice } = await setup()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t1s', 'bob', ?, 'sigs', 'sell', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now() + 1000)
      .run()
    chainTx = swapInto('Tok')
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
  })

  it('keeps a practice tail apart: scored on Me as practice, never counted as a real tail', async () => {
    const { alice, bob } = await setup()
    // No price today, no practice: the trader's entry would hand you their move.
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(503)
    cgPrice = 1
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(200)
    // A second tap is the same practice tail.
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(200)
    expect((await call('/tails/practice', bob, { tradeId: 't1' })).status).toBe(400)
    const get = async (path: string, token: string) =>
      (await (
        await worker.fetch(new Request(`https://api.test${path}`, { headers: { authorization: `Bearer ${token}` } }), env, ctx)
      ).json()) as any
    expect((await get('/crews/c/feed', bob)).items[0]).toMatchObject({ tails: 0 })
    const mine = await get('/tails/mine', alice)
    expect(mine.summary.tails).toBe(0)
    expect(mine.items).toHaveLength(0)
    expect(mine.practice.items).toHaveLength(1)
    expect(mine.practice.items[0]).toMatchObject({ tradeId: 't1', leaderSoldAt: null })
    // The phone's background check: same list, no CoinGecko call.
    const calls = vi.mocked(fetch).mock.calls.length
    const light = await get('/tails/mine?alerts=1', alice)
    expect(light.practice.items[0]).toMatchObject({ tradeId: 't1', resultPct: null })
    const urls = vi
      .mocked(fetch)
      .mock.calls.slice(calls)
      .map(([u]) => String(u instanceof Request ? u.url : u))
    expect(urls.filter((u) => u.includes('cg.test'))).toEqual([])
  })

  it('refuses a practice tail of a sell, of a buy they got out of, or outside your crews', async () => {
    const { alice } = await setup()
    cgPrice = 1
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t1s', 'bob', ?, 'sigs', 'sell', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1),
              ('x1', 'stranger', ?, 'sigx', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now() + 1000, Date.now())
      .run()
    expect((await call('/tails/practice', alice, { tradeId: 't1s' })).status).toBe(400)
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(400)
    expect((await call('/tails/practice', alice, { tradeId: 'x1' })).status).toBe(403)
  })

  it('holds practice tails to the 24-hour window and the chase rule', async () => {
    const { clearCoinGeckoCache } = await import('../src/coingecko')
    const { alice } = await setup()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('old', 'bob', ?, 'sigold', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now() - 3 * 86_400_000)
      .run()
    expect((await call('/tails/practice', alice, { tradeId: 'old' })).status).toBe(400)
    clearCoinGeckoCache()
    cgPrice = 1.5 // their buy was at $1
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(400)
    clearCoinGeckoCache()
    cgPrice = 1.1
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(200)
    // Once practised it stays practised, even after the price runs.
    clearCoinGeckoCache()
    cgPrice = 3
    expect((await call('/tails/practice', alice, { tradeId: 't1' })).status).toBe(200)
    // Scored from the price when you practised ($1.10), not theirs ($1): you didn't get their entry.
    const res = await worker.fetch(new Request('https://api.test/tails/mine', { headers: { authorization: `Bearer ${alice}` } }), env, ctx)
    const item = ((await res.json()) as any).practice.items[0]
    expect(item.resultPct).toBeCloseTo((3 / 1.1 - 1) * 100)
    expect(item.theirResultPct).toBeCloseTo(200)
  })

  it('refuses a tail once the price had run 30% or more from theirs, and allows one near it', async () => {
    const { clearCoinGeckoCache } = await import('../src/coingecko')
    const { alice } = await setup()
    chainTx = swapInto('Tok')
    clearCoinGeckoCache()
    cgPrice = 1.5 // their buy was at $1
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(400)
    clearCoinGeckoCache()
    cgPrice = 1.1
    expect((await call('/tails', alice, { tradeId: 't1', signature: sig(1) })).status).toBe(200)
  })

  it('counts a sell tail in a crash: following a trader out is never chasing', async () => {
    const { clearCoinGeckoCache } = await import('../src/coingecko')
    const { alice } = await setup()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('ts1', 'bob', ?, 'sigs1', 'sell', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now())
      .run()
    chainTx = swapInto('Tok', 'alice', -5n)
    clearCoinGeckoCache()
    cgPrice = 0.6 // down 40% from where they sold
    expect((await call('/tails', alice, { tradeId: 'ts1', signature: sig(1), share: 100 })).status).toBe(200)
    // Half of the 10 she held, as the chain says, whatever the app claimed.
    const row = await env.DB.prepare('SELECT share FROM tails WHERE tx_signature = ?').bind(sig(1)).first<{ share: number }>()
    expect(row?.share).toBe(50)
  })

  it("reads a sale's share from the chain: a trim reported as everything is still a trim", async () => {
    const { alice } = await setup()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('ts2', 'bob', ?, 'sigs2', 'sell', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now())
      .run()
    chainTx = swapInto('Tok', 'alice', -1n)
    expect((await call('/tails', alice, { tradeId: 'ts2', signature: sig(6), share: 100 })).status).toBe(200)
    const row = await env.DB.prepare('SELECT share FROM tails WHERE tx_signature = ?').bind(sig(6)).first<{ share: number }>()
    expect(row?.share).toBe(10)
  })

  it("doesn't judge a tail reported well after its swap by today's price", async () => {
    const { clearCoinGeckoCache } = await import('../src/coingecko')
    const { alice } = await setup()
    const hoursAgo = Date.now() - 100 * 60_000 // inside the two-hour report window
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('t3', 'bob', ?, 'sig3', 'buy', 'Tok', 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(hoursAgo)
      .run()
    // Your swap went through minutes after theirs; the app only reports it now, after a 50% run.
    chainTx = swapInto('Tok', 'alice', 5n, Math.ceil((hoursAgo + 5 * 60_000) / 1000))
    clearCoinGeckoCache()
    cgPrice = 1.5
    expect((await call('/tails', alice, { tradeId: 't3', signature: sig(1) })).status).toBe(200)
  })

  it('only counts tails from someone in a crew with the trader', async () => {
    await setup()
    await env.DB.prepare('INSERT INTO athletes (wallet, created_at) VALUES (?, ?)').bind('carol', Date.now()).run()
    const carol = await createSession(env.DB, 'carol')
    chainTx = swapInto('Tok', 'carol')
    expect((await call('/tails', carol, { tradeId: 't1', signature: sig(1) })).status).toBe(403)
  })
})

describe('reading transactions of any version', () => {
  it('asks for version 1, and for version 0 from an RPC that refuses it', async () => {
    const { parsedTransaction } = await import('../src/parsed-tx')
    const asked: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => {
        const { id, params } = JSON.parse(String(init?.body))
        asked.push(params[1].maxSupportedTransactionVersion)
        if (params[1].maxSupportedTransactionVersion === 1)
          return Response.json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params' } })
        return Response.json({ jsonrpc: '2.0', id, result: { slot: 1 } })
      }),
    )
    const sig = '5'.repeat(88) as never
    expect(await parsedTransaction('https://rpc.test', sig)).toEqual({ slot: 1n })
    expect(asked).toEqual([1, 0])
  })
})
