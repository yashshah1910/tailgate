import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'
import { clearCrewTables } from '../src/routes/crews'
import { clearScoutIdeas } from '../src/scout-ideas'
import { clearCoinGeckoCache } from '../src/coingecko'
import { clearLeagueTables } from '../src/routes/league'
import { createSession } from '../src/session'
import { createTestD1 } from './helpers/d1'

const TOKEN = 'TokMint1111111111111111111111111111111111'
const TOKEN2 = 'TokMint2222222222222222222222222222222222'
const THIN = 'TokThin3333333333333333333333333333333333'
let env: Env
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext

/** CoinGecko answers with no new trades; TOKEN and TOKEN2 at $2 in deep pools, THIN at $50 in a $500 pool. */
function stubCoinGecko() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      // Live balances for the exit check: nothing beyond the trades read.
      if (typeof init?.body === 'string' && init.body.includes('"getTokenAccountsByOwner"'))
        return Response.json({ jsonrpc: '2.0', id: JSON.parse(init.body).id, result: { context: { slot: 1 }, value: [] } })
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/trades')) return Response.json({ data: [], meta: { next_cursor: null } })
      if (url.includes('/token_price/'))
        return Response.json({
          data: {
            attributes: {
              token_prices: { [TOKEN]: '2', [TOKEN2]: '2', [THIN]: '50' },
              total_reserve_in_usd: { [TOKEN]: '1000000', [TOKEN2]: '1000000', [THIN]: '500' },
            },
          },
        })
      if (url.includes('/pnl'))
        return Response.json({
          data: {
            attributes: {
              total_realized_pnl_usd: '50',
              total_unrealized_pnl_usd: '50',
              total_tokens: 2,
              token_stats: [
                { address: TOKEN, symbol: 'TOK', name: 'Tok', realized_pnl_usd: '50', unrealized_pnl_usd: '50', total_buy_usd: '100' },
              ],
            },
          },
        })
      if (url.includes('/balances'))
        return Response.json({
          data: {
            attributes: {
              total_value_usd: '300',
              balances: [{ address: TOKEN, symbol: 'TOK', name: 'Tok', value_usd: '300', h24_price_change_percentage: '5' }],
            },
          },
        })
      return Response.json({ data: [] })
    }),
  )
}

async function call(path: string, token?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (init.body) headers.set('content-type', 'application/json')
  const res = await worker.fetch(new Request(`https://api.test${path}`, { ...init, headers }), env, ctx)
  return { status: res.status, body: (await res.json()) as any }
}

async function athlete(wallet: string, opts: { showAmounts?: boolean } = {}) {
  await env.DB.prepare('INSERT INTO athletes (wallet, show_amounts, created_at) VALUES (?, ?, ?)')
    .bind(wallet, opts.showAmounts === false ? 0 : 1, Date.now())
    .run()
  return createSession(env.DB, wallet)
}

async function crew(id: string, members: string[], code = id.toUpperCase().padEnd(6, 'X').slice(0, 6)) {
  await env.DB.prepare('INSERT INTO crews (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, id, code, members[0] ?? 'x', Date.now())
    .run()
  for (const w of members)
    await env.DB.prepare('INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES (?, ?, ?)').bind(id, w, Date.now()).run()
}

/** $100 buys of TOKEN and TOKEN2 at $1, now worth $2: +$200, +100% this week. Marked synced. */
async function boughtThisWeek(wallet: string, id = `${wallet}-1`, tokens = [TOKEN, TOKEN2]) {
  for (const [i, token] of tokens.entries())
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES (?, ?, ?, 'sig', 'buy', ?, 'So11111111111111111111111111111111111111112', 100, 1, 100)`,
    )
      .bind(i === 0 ? id : `${id}-${i}`, wallet, Date.now() - 60_000, token)
      .run()
  await env.DB.prepare('INSERT OR REPLACE INTO wallet_sync (wallet, synced_at) VALUES (?, ?)').bind(wallet, Date.now()).run()
}

beforeEach(() => {
  clearLeagueTables()
  clearCrewTables()
  clearScoutIdeas()
  clearCoinGeckoCache()
  env = {
    DB: createTestD1(),
    COINGECKO_API_KEY: 'test',
    COINGECKO_BASE_URL: 'https://cg.test/api/v3',
    SOLANA_RPC_URL: 'https://rpc.test',
    SIWS_DOMAIN: 'tailgate.app',
  }
  stubCoinGecko()
})
afterEach(() => vi.unstubAllGlobals())

describe('sessions', () => {
  it('rejects missing and unknown tokens with 401', async () => {
    expect((await call('/crews')).status).toBe(401)
    expect((await call('/crews', 'not-a-token')).status).toBe(401)
  })

  it('stops accepting a token after logout', async () => {
    const t = await athlete('alice')
    expect((await call('/crews', t)).status).toBe(200)
    expect((await call('/auth/logout', t, { method: 'POST' })).status).toBe(200)
    expect((await call('/crews', t)).status).toBe(401)
  })
})

describe('crew access', () => {
  it('hides a private crew, its feed and its league from outsiders', async () => {
    await athlete('alice')
    const mallory = await athlete('mallory')
    await crew('friends', ['alice'])
    for (const path of ['/crews/friends', '/crews/friends/feed', '/crews/friends/league'])
      expect((await call(path, mallory)).status).toBe(403)
  })

  it('never hands out the invite code of the demo crew', async () => {
    const t = await athlete('alice')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, is_demo, created_at) VALUES ('demo', 'Open Market', 'DEMO00', 't', 1, 0)",
    ).run()
    const res = await call('/crews/demo', t)
    expect(res.status).toBe(200)
    expect(res.body.inviteCode).toBeNull()
  })

  it('only shows athlete cards of people you share a crew with', async () => {
    const t = await athlete('alice')
    await athlete('stranger')
    expect((await call('/athletes/stranger', t)).status).toBe(403)
  })

  it('refuses to join a full crew', async () => {
    const t = await athlete('late')
    await crew(
      'big',
      Array.from({ length: 50 }, (_, i) => `w${i}`),
      'BIGBIG',
    )
    const res = await call('/crews/join', t, { method: 'POST', body: JSON.stringify({ code: 'BIGBIG' }) })
    expect(res.status).toBe(409)
  })
})

describe('hidden amounts', () => {
  it('keeps dollars out of the feed and league for an athlete who hides them', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob', { showAmounts: false })
    await crew('friends', ['alice', 'bob'])
    await boughtThisWeek('alice')
    await boughtThisWeek('bob')

    const feed = await call('/crews/friends/feed', alice)
    const bobPost = feed.body.items.find((i: any) => i.athlete.wallet === 'bob')
    const alicePost = feed.body.items.find((i: any) => i.athlete.wallet === 'alice')
    expect(bobPost.volumeUsd).toBeNull()
    expect(alicePost.volumeUsd).toBe(100)

    const league = await call('/crews/friends/league', alice)
    const bobRow = league.body.rows.find((r: any) => r.athlete.wallet === 'bob')
    expect(bobRow.pnlUsd).toBeNull()
    expect(bobRow.boughtUsd).toBeNull()
    expect(bobRow.roiPct).toBeCloseTo(100)
    expect(JSON.stringify(bobRow)).not.toMatch(/"(pnl|bought|realized|unrealized)Usd":\d/)

    // Bob still sees his own numbers.
    const own = await call('/crews/friends/league', bob)
    expect(own.body.rows.find((r: any) => r.athlete.wallet === 'bob').pnlUsd).toBeCloseTo(200)
  })
})

describe('feed paging', () => {
  it('does not skip trades that share a timestamp across a page break', async () => {
    const t = await athlete('alice')
    await crew('solo', ['alice'])
    const ts = Date.now() - 60_000
    for (let i = 0; i < 45; i++)
      await env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, 'alice', ?, 'sig', 'buy', ?, 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
      )
        .bind(`t${String(i).padStart(2, '0')}`, ts, TOKEN)
        .run()
    await env.DB.prepare('INSERT INTO wallet_sync (wallet, synced_at) VALUES (?, ?)').bind('alice', Date.now()).run()

    const first = await call('/crews/solo/feed', t)
    const last = first.body.items.at(-1)
    const second = await call(`/crews/solo/feed?before=${encodeURIComponent(`${last.at}:${last.id}`)}`, t)
    const ids = new Set([...first.body.items, ...second.body.items].map((i: any) => i.id))
    expect(first.body.items).toHaveLength(40)
    expect(ids.size).toBe(45)
  })
})

describe('kudos', () => {
  it('refuses kudos on your own trade', async () => {
    const t = await athlete('alice')
    await boughtThisWeek('alice', 'own')
    const res = await call('/kudos', t, { method: 'POST', body: JSON.stringify({ tradeId: 'own', signature: 'x' }) })
    expect(res.status).toBe(400)
  })
})

describe('seeker league', () => {
  it('marks only the viewer as "you" even when the table comes from cache', async () => {
    const sam = await athlete('sam')
    const sue = await athlete('sue')
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt-' || wallet WHERE wallet IN ('sam', 'sue')").run()
    await boughtThisWeek('sam')
    await boughtThisWeek('sue')
    const forSam = await call('/league/seekers', sam)
    const forSue = await call('/league/seekers', sue)
    expect(forSam.body.rows.filter((r: any) => r.isYou).map((r: any) => r.wallet)).toEqual(['sam'])
    expect(forSue.body.rows.filter((r: any) => r.isYou).map((r: any) => r.wallet)).toEqual(['sue'])
  })
})

describe('league integrity', () => {
  it('values a position in a thin pool at cost, so pumping it scores nothing', async () => {
    const t = await athlete('pumper')
    await crew('c', ['pumper'])
    await boughtThisWeek('pumper', 'p', [TOKEN, THIN])
    const row = (await call('/crews/c/league', t)).body.rows[0]
    // TOKEN doubled (+$100); THIN "rose" 50x but its $500 pool is ignored.
    expect(row.pnlUsd).toBeCloseTo(100)
    expect(row.roiPct).toBeCloseTo(50)
  })
})

describe('seeker privacy', () => {
  async function seeker(wallet: string) {
    const t = await athlete(wallet)
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt-' || wallet WHERE wallet = ?").bind(wallet).run()
    return t
  }

  it('shows a Seeker League athlete to strangers as percentages only', async () => {
    const viewer = await athlete('viewer')
    await seeker('pro')
    const card = await call('/athletes/pro', viewer)
    expect(card.status).toBe(200)
    expect(card.body.realizedPnlUsd).toBeNull()
    expect(card.body.holdingsUsd).toBeNull()
    expect(card.body.topTokens[0].boughtUsd).toBeNull()
    expect(card.body.topTokens[0].returnPct).toBeCloseTo(100)
  })

  it('takes an athlete who opts out off the public table and their card', async () => {
    const viewer = await athlete('viewer')
    const pro = await seeker('pro')
    await boughtThisWeek('pro')
    expect((await call('/league/seekers', viewer)).body.rows.map((r: any) => r.wallet)).toContain('pro')
    clearLeagueTables()
    expect((await call('/athletes/me', pro, { method: 'PATCH', body: JSON.stringify({ inSeekerLeague: false }) })).status).toBe(200)
    expect((await call('/athletes/pro', viewer)).status).toBe(403)
    const table = await call('/league/seekers', viewer)
    expect(table.body.rows.map((r: any) => r.wallet)).not.toContain('pro')
  })

  it('drops the transaction hash from posts whose amounts are hidden', async () => {
    const alice = await athlete('alice')
    await athlete('bob', { showAmounts: false })
    await crew('friends', ['alice', 'bob'])
    await boughtThisWeek('bob')
    const feed = await call('/crews/friends/feed', alice)
    expect(feed.body.items.every((i: any) => i.txHash === null)).toBe(true)
  })
})

describe('token sheet', () => {
  it('refuses tokens nobody on Tailgate traded and that are not trending, asking CoinGecko only for the trending list', async () => {
    const t = await athlete('alice')
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    const res = await call('/token/Unknwn1111111111111111111111111111111111', t)
    expect(res.status).toBe(404)
    // The one call allowed is the shared, cached trending list: never anything about this address.
    for (const [url] of fetchSpy.mock.calls) {
      expect(String(url)).toContain('/trending_pools')
      expect(String(url)).not.toContain('Unknwn')
    }
  })
  it('keeps opening a token Pulse listed in the last day, and forgets it after', async () => {
    const t = await athlete('alice')
    const mint = 'Trendd1111111111111111111111111111111111'
    await env.DB.prepare('INSERT INTO trending_seen (address, seen_at) VALUES (?, ?)')
      .bind(mint, Date.now() - 3600_000)
      .run()
    expect((await call(`/token/${mint}`, t)).status).not.toBe(404)
    await env.DB.prepare('UPDATE trending_seen SET seen_at = ?')
      .bind(Date.now() - 25 * 3600_000)
      .run()
    expect((await call(`/token/${mint}`, t)).status).toBe(404)
  })
})

describe('invites', () => {
  it('lets only the crew starter change the code, and the old code stops working', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    await crew('friends', ['alice', 'bob'], 'FRND42')
    expect((await call('/crews/friends/code', bob, { method: 'POST' })).status).toBe(403)
    const res = await call('/crews/friends/code', alice, { method: 'POST' })
    expect(res.status).toBe(200)
    expect(res.body.inviteCode).toMatch(/^[A-Z2-9]{6}$/)
    expect((await call('/crews/preview?code=FRND42', bob)).status).toBe(404)
    expect((await call('/crews/friends', alice)).body).toMatchObject({ isCreator: true, inviteCode: res.body.inviteCode })
    expect((await call('/crews/friends', bob)).body.isCreator).toBe(false)
  })

  it('lets the crew starter remove someone, who then cannot rejoin with the old code', async () => {
    const alice = await athlete('alice')
    const mallory = await athlete('mallory')
    await crew('friends', ['alice', 'mallory'], 'FRND42')
    expect((await call('/crews/friends/members/alice', mallory, { method: 'DELETE' })).status).toBe(403)
    expect((await call('/crews/friends/members/alice', alice, { method: 'DELETE' })).status).toBe(400)
    expect((await call('/crews/friends/members/mallory', alice, { method: 'DELETE' })).status).toBe(200)
    expect((await call('/crews/friends', mallory)).status).toBe(403)
    const rejoin = await call('/crews/join', mallory, { method: 'POST', body: JSON.stringify({ code: 'FRND42' }) })
    expect(rejoin.status).toBe(404)
    expect((await call('/crews/friends/members/mallory', alice, { method: 'DELETE' })).status).toBe(404)
  })

  it('previews a crew by code and says whether you are in it', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    await crew('friends', ['alice'], 'FRND42')
    const forBob = await call('/crews/preview?code=frnd42', bob)
    expect(forBob.body).toMatchObject({ id: 'friends', name: 'friends', members: 1, joined: false, full: false })
    expect((await call('/crews/preview?code=FRND42', alice)).body.joined).toBe(true)
    expect((await call('/crews/preview?code=NOPE00', bob)).status).toBe(404)
  })

  it('serves an https landing page that escapes the crew name and opens the app', async () => {
    await crew('x', ['alice'], 'ABC123')
    await env.DB.prepare("UPDATE crews SET name = '<b>Degens</b>' WHERE id = 'x'").run()
    const res = await worker.fetch(new Request('https://api.test/i/abc123'), env, ctx)
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toContain('&#60;b&#62;Degens')
    expect(html).not.toContain('<b>Degens')
    expect(html).toContain('intent://crews?code=ABC123')
    const missing = await worker.fetch(new Request('https://api.test/i/ZZZZZZ'), env, ctx)
    expect(missing.status).toBe(404)
  })
})

describe('scouts', () => {
  const SCOUT = 'Scout1111111111111111111111111111111111111'

  it('lets a member follow any public wallet, which then shows in the feed like a member', async () => {
    const alice = await athlete('alice')
    await crew('solo', ['alice'])
    const added = await call('/crews/solo/scouts', alice, { body: JSON.stringify({ label: 'Smart money', target: SCOUT }), method: 'POST' })
    expect(added.status).toBe(201)
    await boughtThisWeek(SCOUT)
    const detail = await call('/crews/solo', alice)
    const scout = detail.body.members.find((m: any) => m.wallet === SCOUT)
    expect(scout).toMatchObject({ isDemoWallet: false, isScout: true, name: 'Smart money', scoutedByYou: true })
    const feed = await call('/crews/solo/feed', alice)
    expect(feed.body.items.some((i: any) => i.athlete.wallet === SCOUT)).toBe(true)
    // Twice is refused.
    expect((await call('/crews/solo/scouts', alice, { body: JSON.stringify({ target: SCOUT }), method: 'POST' })).status).toBe(409)
  })

  it('turns a join away once the crew is full, unless the joiner already has a place in it', async () => {
    const { MAX_CREW_MEMBERS } = await import('../src/routes/crews')
    const bob = await athlete('bob')
    const carol = await athlete('carol')
    await crew(
      'big',
      Array.from({ length: MAX_CREW_MEMBERS - 1 }, (_, i) => `m${i}`),
      'BIGBIG',
    )
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, scouted_by, joined_at) VALUES ('big', 'carol', 'm0', 0)").run()
    const join = (t: string) => call('/crews/join', t, { method: 'POST', body: JSON.stringify({ code: 'BIGBIG' }) })
    expect((await join(bob)).status).toBe(409)
    // Carol was scouted into it: joining turns her row into a membership, no new place taken.
    expect((await join(carol)).status).toBe(200)
    const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM crew_members WHERE crew_id = 'big'").first<{ n: number }>())!
    expect(n).toBe(MAX_CREW_MEMBERS)
  })

  it('refreshes a crew without a verified Seeker less often when it is opened', async () => {
    const alice = await athlete('alice')
    await crew('solo', ['alice'])
    await env.DB.prepare('INSERT INTO crew_members (crew_id, wallet, scouted_by, joined_at) VALUES (?, ?, ?, ?)')
      .bind('solo', SCOUT, 'alice', Date.now())
      .run()
    const tenMinutesAgo = Date.now() - 10 * 60_000
    const syncedAt = async () =>
      (await env.DB.prepare('SELECT synced_at FROM wallet_sync WHERE wallet = ?').bind(SCOUT).first<{ synced_at: number }>())?.synced_at
    await env.DB.prepare('INSERT OR REPLACE INTO wallet_sync (wallet, synced_at) VALUES (?, ?)').bind(SCOUT, tenMinutesAgo).run()
    await call('/crews/solo/feed', alice)
    expect(await syncedAt()).toBe(tenMinutesAgo)
    // Once a verified Seeker is in it, ten minutes old is stale.
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt-alice' WHERE wallet = 'alice'").run()
    await call('/crews/solo/feed', alice)
    expect(await syncedAt()).toBeGreaterThan(tenMinutesAgo)
  })

  it('refuses outsiders, the demo crew, and Tailgate athletes, who join by invite instead', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    await crew('friends', ['alice'])
    const add = (token: string, crewId: string, target: string) =>
      call(`/crews/${crewId}/scouts`, token, { body: JSON.stringify({ target }), method: 'POST' })
    expect((await add(bob, 'friends', SCOUT)).status).toBe(403)
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, is_demo, created_at) VALUES ('demo', 'Demo', 'DEMO00', 'x', 1, 0)",
    ).run()
    expect((await add(alice, 'demo', SCOUT)).status).toBe(403)
    await athlete('Athe3te111111111111111111111111111111111111')
    // A private athlete gets the same answer as any wallet, and looks exactly like a public wallet
    // that hasn't traded: nickname only, no badge, no .skr name, no trades, CoinGecko's card.
    const PRIVATE = 'Athe3te111111111111111111111111111111111111'
    await env.DB.prepare("UPDATE athletes SET skr_name = 'secret.skr', sgt_mint = 'sgt9', in_seeker_league = 0 WHERE wallet = ?")
      .bind(PRIVATE)
      .run()
    await boughtThisWeek(PRIVATE)
    expect((await add(alice, 'friends', PRIVATE)).status).toBe(201)
    const row = (await call('/crews/friends', alice)).body.members.find((m: any) => m.wallet === PRIVATE)
    expect(row).toMatchObject({ isScout: true, verified: false })
    expect(row.name).not.toBe('secret.skr')
    expect((await add(alice, 'friends', PRIVATE)).status).toBe(409)
    expect((await call('/crews/friends/feed', alice)).body.items.some((t: any) => t.athlete.wallet === PRIVATE)).toBe(false)
    const PLAIN = 'Pubwa2et11111111111111111111111111111111111'
    expect((await add(alice, 'friends', PLAIN)).status).toBe(201)
    const rows = (await call('/crews/friends/league', alice)).body.rows
    const without = (r: any) => ({ ...r, wallet: 'x', athlete: { ...r.athlete, wallet: 'x', name: 'x' } })
    const quietRow = rows.find((r: any) => r.athlete.wallet === PRIVATE)
    expect(quietRow.rank).toBeNull()
    expect(without(quietRow)).toEqual(without(rows.find((r: any) => r.athlete.wallet === PLAIN)))
    const card = await call(`/athletes/${PRIVATE}`, alice)
    const plainCard = await call(`/athletes/${PLAIN}`, alice)
    expect(card.status).toBe(200)
    const shape = (b: any) => ({ ...b, wallet: 'x', name: 'x' })
    expect(shape(card.body)).toEqual(shape(plainCard.body))
    expect(card.body.name).not.toBe('secret.skr')
    expect((await add(alice, 'friends', 'not a wallet!')).status).toBe(400)
  })

  it('lets a crew scout a verified Seeker from the public board, in percentages only', async () => {
    const alice = await athlete('alice')
    await crew('friends', ['alice'])
    const seeker = 'Seeker1111111111111111111111111111111111111'
    await athlete(seeker)
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt1', in_seeker_league = 1 WHERE wallet = ?").bind(seeker).run()
    const added = await call('/crews/friends/scouts', alice, { body: JSON.stringify({ target: seeker }), method: 'POST' })
    expect(added.status).toBe(201)
    await boughtThisWeek(seeker)
    const feed = await call('/crews/friends/feed', alice)
    const post = feed.body.items.find((i: any) => i.athlete.wallet === seeker)
    expect(post.volumeUsd).toBeNull()
    expect(post.changePct).not.toBeNull()
    const league = await call('/crews/friends/league', alice)
    expect(league.body.rows.find((r: any) => r.athlete.wallet === seeker).pnlUsd).toBeNull()
  })

  it('lets only whoever added a scout, or the starter, drop it', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    const carol = await athlete('carol')
    await crew('friends', ['alice', 'bob', 'carol'])
    await call('/crews/friends/scouts', bob, { body: JSON.stringify({ target: SCOUT }), method: 'POST' })
    expect((await call(`/crews/friends/scouts/${SCOUT}`, carol, { method: 'DELETE' })).status).toBe(403)
    expect((await call(`/crews/friends/scouts/${SCOUT}`, alice, { method: 'DELETE' })).status).toBe(200)
    expect((await call('/crews/friends', alice)).body.members.some((m: any) => m.wallet === SCOUT)).toBe(false)
  })
})

describe('trade notes', () => {
  it('lets a trader say why on their own trade, and shows it to the crew', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    await boughtThisWeek('alice', 'a1', [TOKEN])
    const tradeId = (await call('/crews/friends/feed', bob)).body.items[0].id
    expect(tradeId).toBeTruthy()
    const write = (token: string, note: string) => call(`/notes/${tradeId}`, token, { body: JSON.stringify({ note }), method: 'PUT' })
    expect((await write(bob, 'not mine')).status).toBe(403)
    expect((await write(alice, 'x'.repeat(141))).status).toBe(400)
    expect((await write(alice, '  Team doxxed,   LP locked  ')).body.note).toBe('Team doxxed, LP locked')
    expect((await call('/crews/friends/feed', bob)).body.items[0].note).toBe('Team doxxed, LP locked')
    expect((await write(alice, '')).body.note).toBeNull()
    expect((await call('/crews/friends/feed', bob)).body.items[0].note).toBeNull()
  })
})

describe('share my week', () => {
  it('snapshots only your own week, and the invite page shows it in percentages', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob', { showAmounts: false })
    await crew('friends', ['alice', 'bob'], 'FRND42')
    await boughtThisWeek('alice')
    // Nothing traded yet: nothing to share.
    expect((await call('/crews/friends/brag', bob, { method: 'POST' })).status).toBe(409)
    const made = await call('/crews/friends/brag', alice, { method: 'POST' })
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ inviteCode: 'FRND42', rank: 1 })

    const page = async (path: string) => {
      const res = await worker.fetch(new Request(`https://api.test${path}`), env, ctx)
      return { status: res.status, html: await res.text() }
    }
    const shared = await page(`/i/FRND42?s=${made.body.id}`)
    expect(shared.status).toBe(200)
    expect(shared.html).toContain('+100.0%')
    expect(shared.html).toContain('og:title')
    expect(shared.html).not.toMatch(/\$\d/)
    // Sharing again the same week refreshes the same link rather than piling up rows.
    expect((await call('/crews/friends/brag', alice, { method: 'POST' })).body.id).toBe(made.body.id)
    // Last week's link says which week it was.
    await env.DB.prepare('UPDATE brags SET week_start = week_start - 7 * 86400000').run()
    const old = await page(`/i/FRND42?s=${made.body.id}`)
    expect(old.html).toContain('the week of')
    expect(old.html).not.toContain('this week,')
    // A snapshot only shows on its own crew's page.
    await crew('other', ['bob'], 'OTHR42')
    expect((await page(`/i/OTHR42?s=${made.body.id}`)).html).not.toContain('+100.0%')
    // No install link until there's somewhere to install from; then a web link only.
    expect((await page('/i/FRND42')).html).toContain('ask whoever sent this for the app')
    const withInstall = async (url: string) =>
      (await worker.fetch(new Request('https://api.test/i/FRND42'), { ...env, INSTALL_URL: url }, ctx)).text()
    expect(await withInstall('https://example.com/tailgate.apk')).toContain('href="https://example.com/tailgate.apk"')
    expect(await withInstall('javascript:alert(1)')).not.toContain('javascript:')
  })
})

describe('scouts stay outside the crew', () => {
  const SEEKER = 'Seeker1111111111111111111111111111111111111'
  async function scoutedSeeker() {
    const alice = await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'], 'FRND42')
    const seeker = await athlete(SEEKER)
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt1', in_seeker_league = 1 WHERE wallet = ?").bind(SEEKER).run()
    expect((await call('/crews/friends/scouts', alice, { body: JSON.stringify({ target: SEEKER }), method: 'POST' })).status).toBe(201)
    return { alice, seeker }
  }

  it('never lets a scouted wallet see the crew, its code, its members or their cards', async () => {
    const { seeker } = await scoutedSeeker()
    expect((await call('/crews', seeker)).body.some((c: any) => c.id === 'friends')).toBe(false)
    expect((await call('/crews/friends', seeker)).status).toBe(403)
    expect((await call('/crews/friends/feed', seeker)).status).toBe(403)
    expect((await call('/athletes/bob', seeker)).status).toBe(403)
    expect((await call('/crews/friends/brag', seeker, { method: 'POST' })).status).toBe(403)
  })

  it('shows a scouted Seeker to the crew in percentages only, and stops when they leave the board', async () => {
    const { alice, seeker } = await scoutedSeeker()
    const card = await call(`/athletes/${SEEKER}`, alice)
    expect(card.status).toBe(200)
    expect(card.body.holdingsUsd).toBeNull()
    expect(card.body.scoutable).toBe(false)
    await boughtThisWeek(SEEKER)
    // Their why notes are for their own crews, not for strangers scouting them.
    await env.DB.prepare(
      "INSERT INTO trade_notes (trade_id, wallet, note, updated_at) SELECT id, wallet, 'my secret plan', 0 FROM trades WHERE wallet = ?",
    )
      .bind(SEEKER)
      .run()
    const theirs = (await call('/crews/friends/feed', alice)).body.items.filter((t: any) => t.athlete.wallet === SEEKER)
    expect(theirs.length).toBeGreaterThan(0)
    for (const t of theirs) expect(t.note).toBeNull()
    await call('/athletes/me', seeker, { body: JSON.stringify({ inSeekerLeague: false }), method: 'PATCH' })
    // Their row goes quiet: still listed (nothing points at them), but no trades and no numbers.
    expect((await call('/crews/friends', alice)).body.members.some((m: any) => m.wallet === SEEKER)).toBe(true)
    expect((await call('/crews/friends/feed', alice)).body.items.some((t: any) => t.athlete.wallet === SEEKER)).toBe(false)
    expect((await call(`/athletes/${SEEKER}`, alice)).body).toMatchObject({ verified: false, scoutable: false })
  })

  it('turns a scout who joins with the code into a full crewmate', async () => {
    const { seeker } = await scoutedSeeker()
    expect((await call('/crews/join', seeker, { body: JSON.stringify({ code: 'FRND42' }), method: 'POST' })).status).toBe(200)
    const detail = await call('/crews/friends', seeker)
    expect(detail.status).toBe(200)
    expect(detail.body.members.find((m: any) => m.wallet === SEEKER).isScout).toBe(false)
  })

  it('keeps a private athlete scouted before they signed in out of the feed entirely', async () => {
    const alice = await athlete('alice')
    await crew('friends', ['alice'])
    await athlete('guest1', { showAmounts: true })
    await env.DB.prepare(
      "INSERT INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES ('friends', 'guest1', 'G', 0, 'alice')",
    ).run()
    await boughtThisWeek('guest1')
    const feed = await call('/crews/friends/feed', alice)
    expect(feed.body.items.filter((t: any) => t.athlete.wallet === 'guest1')).toEqual([])
  })

  it('ranks a brag among athletes only, lets a scout join a full crew, and keeps the code when a scout is dropped', async () => {
    const { alice } = await scoutedSeeker()
    await boughtThisWeek('alice')
    await boughtThisWeek(SEEKER)
    const brag = await call('/crews/friends/brag', alice, { method: 'POST' })
    expect(brag.status).toBe(201)
    const row = await env.DB.prepare('SELECT of_n FROM brags WHERE id = ?').bind(brag.body.id).first<any>()
    expect(row.of_n).toBe(1)
    const before = (await call('/crews/friends', alice)).body.inviteCode
    const dropped = await call(`/crews/friends/members/${SEEKER}`, alice, { method: 'DELETE' })
    expect(dropped.body.inviteCode).toBe(before)
  })

  it('suggests scouts to any signed-in athlete, and to no one else', async () => {
    const alice = await athlete('alice')
    expect((await call('/crews/scout-ideas')).status).toBe(401)
    const res = await call('/crews/scout-ideas', alice)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.ideas)).toBe(true)
  })

  it('lets anyone look at a suggested wallet before scouting it, and no other stranger', async () => {
    const alice = await athlete('alice')
    const IDEA = 'Idea111111111111111111111111111111111111111'
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('trending_pools'))
        return Response.json({
          data: [
            {
              attributes: { name: 'TWO / SOL', address: 'pool1', base_token_price_usd: '1' },
              relationships: { base_token: { data: { id: 'solana_two' } } },
            },
          ],
          included: [{ id: 'solana_two', attributes: { address: 'TwoMint', symbol: 'TWO', name: 'Two', image_url: null } }],
        })
      if (url.includes('/pools/pool1/trades'))
        return Response.json({ data: [{ attributes: { tx_from_address: IDEA, kind: 'buy', volume_in_usd: '5000' } }] })
      if (url.includes(`/wallets/${IDEA}/pnl`))
        return Response.json({
          data: {
            attributes: {
              total_realized_pnl_usd: '9000',
              total_unrealized_pnl_usd: '0',
              total_tokens: 6,
              token_stats: Array.from({ length: 6 }, (_, i) => ({
                address: `t${i}`,
                symbol: `T${i}`,
                name: `T${i}`,
                realized_pnl_usd: '1500',
                unrealized_pnl_usd: '0',
                total_buy_usd: '1000',
                total_sell_usd: '2500',
              })),
            },
          },
        })
      return base(input)
    })
    const ideas = await call('/crews/scout-ideas', alice)
    expect(ideas.body.ideas.map((i: any) => i.wallet)).toEqual([IDEA])
    expect(ideas.body.ideas[0].record).toMatchObject({ realizedUsd: 9000, wins: 6, closed: 6 })
    const card = await call(`/athletes/${IDEA}`, alice)
    expect(card.status).toBe(200)
    expect(card.body.scoutable).toBe(true)
    expect((await call('/athletes/Rand1111111111111111111111111111111111111', alice)).status).toBe(403)
  })

  it('refuses a scout nickname with a slur, and answers a malformed name with a 400, not a 500', async () => {
    const alice = await athlete('alice')
    await crew('friends', ['alice'])
    const add = (body: object) => call('/crews/friends/scouts', alice, { body: JSON.stringify(body), method: 'POST' })
    expect((await add({ label: 'kike', target: 'Scout1111111111111111111111111111111111111' })).status).toBe(400)
    for (const target of ['maya.sol', 'https://x.y/z', 'a.b.skr', '...']) expect((await add({ target })).status).toBe(400)
  })
})

describe('pushes about a scout', () => {
  it('reach only real members, and keep a scouted Seeker in percentages', async () => {
    const { notifyCrewmates } = await import('../src/push')
    const SEEKER = 'Seeker1111111111111111111111111111111111111'
    const alice = await athlete('alice')
    await crew('friends', ['alice'])
    await athlete(SEEKER)
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt1', in_seeker_league = 1, skr_name = 'maya.skr' WHERE wallet = ?")
      .bind(SEEKER)
      .run()
    await call('/crews/friends/scouts', alice, { body: JSON.stringify({ target: SEEKER }), method: 'POST' })
    for (const [token, wallet] of [
      ['ExpoA', 'alice'],
      ['ExpoS', SEEKER],
    ])
      await env.DB.prepare('INSERT INTO push_tokens (token, wallet, updated_at) VALUES (?, ?, 0)').bind(token, wallet).run()
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    const trade = {
      id: 't1',
      wallet: SEEKER,
      blockTs: Date.now(),
      txHash: 'h',
      side: 'buy' as const,
      tokenAddress: TOKEN,
      quoteAddress: 'q',
      tokenAmount: 10,
      priceUsd: 48,
      volumeUsd: 4800,
      poolDex: null,
      isAnomalous: false,
    }
    await notifyCrewmates(env, SEEKER, [trade])
    const sent = fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))
    expect(sent).toHaveLength(1)
    const messages = JSON.parse(String((sent[0]![1] as RequestInit).body))
    expect(messages.map((m: any) => m.to)).toEqual(['ExpoA'])
    expect(messages[0].title).toContain('maya.skr')
    expect(messages[0].title).not.toMatch(/\$\d/)
    // One scout push per device per 15 minutes, and only for big buys.
    fetchSpy.mockClear()
    await notifyCrewmates(env, SEEKER, [{ ...trade, id: 't2' }])
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))).toHaveLength(0)
    await env.DB.prepare('UPDATE push_tokens SET scout_pushed_at = 0').run()
    await notifyCrewmates(env, SEEKER, [{ ...trade, id: 't3', volumeUsd: 300 }])
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))).toHaveLength(0)
  })

  it("opens a friend's push in the crew you share as friends, not one where they're your scout", async () => {
    const { notifyCrewmates } = await import('../src/push')
    await athlete('alice')
    await athlete('bob')
    await crew('aaa', ['alice'])
    await env.DB.prepare(
      "INSERT INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES ('aaa', 'bob', 'Whale', 0, 'alice')",
    ).run()
    await crew('zzz', ['alice', 'bob'])
    await env.DB.prepare("INSERT INTO push_tokens (token, wallet, updated_at) VALUES ('ExpoA', 'alice', 0)").run()
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    await notifyCrewmates(env, 'bob', [
      {
        id: 't1',
        wallet: 'bob',
        txHash: 'h',
        tokenAddress: TOKEN,
        quoteAddress: 'q',
        tokenAmount: 10,
        priceUsd: 1,
        poolDex: null,
        isAnomalous: false,
        blockTs: Date.now(),
        side: 'buy',
        volumeUsd: 20,
      },
    ])
    const sent = fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))
    expect(sent).toHaveLength(1)
    const push = JSON.parse(String((sent[0]![1] as RequestInit).body))[0]
    expect(push.data.crewId).toBe('zzz')
    expect(push.title).not.toContain('Whale')
  })

  it("scores each of your tails from the price you got, next to the trader's own move", async () => {
    const alice = await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    await boughtThisWeek('bob', 'b1', [TOKEN])
    await env.DB.prepare("INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES ('mysig', 'alice', 'b1', ?)")
      .bind(Date.now())
      .run()
    // Not synced yet: the trader's $1 stands in for alice's price.
    let mine = (await call('/tails/mine', alice)).body
    expect(mine.items[0]).toMatchObject({ estimated: true, leader: { wallet: 'bob' }, side: 'buy', tradeId: 'b1' })
    expect(mine.items[0].resultPct).toBeCloseTo(100)
    // Her own swap, synced at $1.25: she paid more than bob did.
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('a1', 'alice', ?, 'mysig', 'buy', ?, 'q', 10, 1.25, 12.5)`,
    )
      .bind(Date.now(), TOKEN)
      .run()
    mine = (await call('/tails/mine', alice)).body
    expect(mine.items[0].estimated).toBe(false)
    expect(mine.items[0].resultPct).toBeCloseTo(60)
    expect(mine.items[0].theirResultPct).toBeCloseTo(100)
    expect(mine.summary).toMatchObject({ paid: 1, scored: 1, tails: 1 })
    expect(mine.leaders).toEqual([{ averagePct: expect.closeTo(60), name: null, paid: 1, scored: 1, tails: 1, wallet: 'bob' }])
    expect((await call('/tails/mine', await athlete('carol'))).body.items).toEqual([])
  })

  it('reads wallets someone gets pushes about every run, and everyone else at most every half hour', async () => {
    const { runScheduledSync } = await import('../src/push')
    await athlete('alice')
    await crew('friends', ['alice', 'Bobfriend111111111111111111111111111111111'])
    await env.DB.prepare("INSERT INTO push_tokens (token, wallet, updated_at) VALUES ('ExpoA', 'alice', 0)").run()
    const idleRecent = 'Seekerrecent1111111111111111111111111111111'
    const idleOld = 'Seeker0ld111111111111111111111111111111111'
    for (const w of [idleRecent, idleOld]) {
      await athlete(w)
      await env.DB.prepare('UPDATE athletes SET sgt_mint = ? WHERE wallet = ?').bind(`sgt-${w}`, w).run()
    }
    const now = Date.now()
    await env.DB.prepare('INSERT INTO wallet_sync (wallet, synced_at) VALUES (?, ?), (?, ?), (?, ?)')
      .bind(idleRecent, now - 10 * 60_000, idleOld, now - 40 * 60_000, 'Bobfriend111111111111111111111111111111111', now - 10 * 60_000)
      .run()
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    await runScheduledSync(env)
    const asked = (w: string) => fetchSpy.mock.calls.some(([u]) => String(u).includes(w))
    expect(asked('Bobfriend111111111111111111111111111111111')).toBe(true)
    expect(asked(idleOld)).toBe(true)
    expect(asked(idleRecent)).toBe(false)
    // Someone tailed idleRecent's buy and gets pushes: now it's watched, read every run.
    await boughtThisWeek(idleRecent, 'ir1', [TOKEN])
    await env.DB.prepare('UPDATE wallet_sync SET synced_at = ? WHERE wallet = ?')
      .bind(now - 10 * 60_000, idleRecent)
      .run()
    await env.DB.prepare("INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES ('t-ir', 'alice', 'ir1', ?)")
      .bind(now)
      .run()
    fetchSpy.mockClear()
    await runScheduledSync(env)
    expect(asked(idleRecent)).toBe(true)
  })

  it('serves crews with a verified Seeker before guest-only ones, however stale', async () => {
    const { runScheduledSync } = await import('../src/push')
    await athlete('vera')
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt-vera' WHERE wallet = 'vera'").run()
    await athlete('guest')
    const real = 'Realcrewmate1111111111111111111111111111111'
    const spam = 'Spamscout11111111111111111111111111111111111'
    await crew('real', ['vera', real])
    await crew('spam', ['guest', spam])
    await env.DB.prepare('INSERT INTO wallet_sync (wallet, synced_at) VALUES (?, ?), (?, ?)')
      .bind(real, Date.now() - 40 * 60_000, 'vera', Date.now())
      .run()
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    // Room for one wallet: the never-synced guest scout waits.
    await runScheduledSync({ ...env, CRON_SYNC_WALLETS: '1' })
    const asked = (w: string) => fetchSpy.mock.calls.some(([u]) => String(u).includes(w))
    expect(asked(real)).toBe(true)
    expect(asked(spam)).toBe(false)
  })

  it('hands the crew to the next member when its starter leaves, and closes it when the last one does', async () => {
    const alice = await athlete('alice')
    const bob = await athlete('bob')
    await crew('mine', ['alice', 'bob'])
    await env.DB.prepare(
      "INSERT INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES ('mine', 'w1', 'Whale', 0, 'alice')",
    ).run()
    await call('/crews/mine/leave', alice, { method: 'POST' })
    const after = await env.DB.prepare("SELECT created_by FROM crews WHERE id = 'mine'").first<any>()
    expect(after.created_by).toBe('bob')
    expect((await call('/crews/mine/code', bob, { method: 'POST' })).status).toBe(200)
    const code = (await env.DB.prepare("SELECT invite_code FROM crews WHERE id = 'mine'").first<any>()).invite_code
    await call('/crews/mine/leave', bob, { method: 'POST' })
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM crew_members WHERE crew_id = 'mine'").first<{ n: number }>()
    expect(left!.n).toBe(0)
    const closed = await env.DB.prepare("SELECT invite_code FROM crews WHERE id = 'mine'").first<any>()
    expect(closed.invite_code).not.toBe(code)
  })

  it('tells you when a trader you tailed sells, once, and only while you can still see them', async () => {
    const { notifyCrewmates } = await import('../src/push')
    await athlete('alice')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, label, joined_at) VALUES ('d', 'pro', 'The Closer', 0)").run()
    for (const [id, w] of [
      ['p1', 'pro'],
      ['s1', 'stranger'],
    ] as const) {
      await boughtThisWeek(w, id, [TOKEN])
      await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(`sig-${id}`, 'alice', id, Date.now())
        .run()
    }
    await env.DB.prepare("INSERT INTO push_tokens (token, wallet, updated_at) VALUES ('ExpoA', 'alice', 0)").run()
    // Stored first, as a sync does before it notifies.
    const sell = async (w: string, id = `${w}-sell`, tokenAmount = 60) => {
      const at = Date.now()
      await env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, ?, ?, ?, 'sell', ?, 'q', ?, 2, 20)`,
      )
        .bind(id, w, at, `h-${id}`, TOKEN, tokenAmount)
        .run()
      return {
        id,
        wallet: w,
        txHash: `h-${id}`,
        tokenAddress: TOKEN,
        quoteAddress: 'q',
        tokenAmount,
        priceUsd: 2,
        poolDex: null,
        isAnomalous: false,
        blockTs: at,
        side: 'sell' as const,
        volumeUsd: 20,
      }
    }
    const fetchSpy = vi.mocked(fetch)
    const exitPushes = () => fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))
    // A trim (10 of the 100 they bought) isn't an exit: no push.
    fetchSpy.mockClear()
    await notifyCrewmates(env, 'pro', [await sell('pro', 'pro-trim', 10)])
    expect(exitPushes()).toHaveLength(0)
    fetchSpy.mockClear()
    await notifyCrewmates(env, 'pro', [await sell('pro')])
    await notifyCrewmates(env, 'stranger', [await sell('stranger')])
    const sent = fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))
    expect(sent).toHaveLength(1)
    const push = JSON.parse(String((sent[0]![1] as RequestInit).body))[0]
    expect(push.title).toMatch(/^The Closer sold /)
    expect(push.data).toMatchObject({ side: 'sell', token: TOKEN })
    // A second chunk of the same exit doesn't push again.
    fetchSpy.mockClear()
    await notifyCrewmates(env, 'pro', [await sell('pro', 'pro-sell-2')])
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))).toHaveLength(0)
    // A sale stored without its alert (the exit check failed that time) is retried by the cron, once.
    const { retryExitAlerts } = await import('../src/push')
    fetchSpy.mockClear()
    await sell('stranger', 'stranger-sell-2')
    await retryExitAlerts(env, 'stranger')
    await retryExitAlerts(env, 'pro')
    expect(exitPushes()).toHaveLength(0)
    await boughtThisWeek('pro', 'p2', [TOKEN2])
    await env.DB.prepare("INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES ('sig-p2', 'alice', 'p2', ?)")
      .bind(Date.now())
      .run()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('pro-sell-t2', 'pro', ?, 'h-t2', 'sell', ?, 'q', 100, 2, 200)`,
    )
      .bind(Date.now(), TOKEN2)
      .run()
    await retryExitAlerts(env, 'pro')
    expect(exitPushes()).toHaveLength(1)
    expect(JSON.parse(String((exitPushes()[0]![1] as RequestInit).body))[0].data).toMatchObject({ token: TOKEN2 })
    await retryExitAlerts(env, 'pro')
    expect(exitPushes()).toHaveLength(1)
    // The report shows it without a push: they sold, you still hold.
    const report = (await call('/tails/mine', await createSession(env.DB, 'alice'))).body
    const proTail = report.items.find((i: any) => i.tradeId === 'p1')
    expect(proTail).toMatchObject({ leader: { name: 'The Closer' }, youSold: false })
    expect(proTail.leaderSoldAt).toBeGreaterThan(0)
    expect(report.items.find((i: any) => i.tradeId === 's1').leaderSoldAt).toBeNull()
    expect(proTail.leaderSellId).toBe('pro-sell')
  })

  it('scores a round trip at your sale: a buy tail closed by a sell tail is one result, not two', async () => {
    await athlete('alice')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, label, joined_at) VALUES ('d', 'pro', 'The Closer', 0)").run()
    await boughtThisWeek('pro', 'rb', [TOKEN]) // their buy at $1
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('rs', 'pro', ?, 'hs', 'sell', ?, 'q', 100, 3, 300)`,
    )
      .bind(Date.now() - 20_000, TOKEN)
      .run()
    for (const [sig, id, at] of [
      ['tb', 'rb', Date.now() - 50_000],
      ['ts', 'rs', Date.now() - 10_000],
    ] as const)
      await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(sig, 'alice', id, at)
        .run()
    const report = (await call('/tails/mine', await createSession(env.DB, 'alice'))).body
    // Price now is $2, but the round trip closed at $3: +200%, theirs too. The sell isn't scored again.
    expect(report.items).toHaveLength(1)
    expect(report.items[0]).toMatchObject({ closed: true, resultPct: 200, theirResultPct: 200, tradeId: 'rb', youSold: true })
    expect(report.summary).toMatchObject({ paid: 1, scored: 1 })
  })

  it('one exit push per device naming every token sold, and none for tailers who already sold', async () => {
    const { notifyCrewmates } = await import('../src/push')
    await athlete('alice')
    await athlete('bob')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, label, joined_at) VALUES ('d', 'pro', 'The Closer', 0)").run()
    await boughtThisWeek('pro', 'p') // p (TOKEN) and p-1 (TOKEN2)
    for (const [sig, who, id] of [
      ['a1', 'alice', 'p'],
      ['a2', 'alice', 'p-1'],
      ['b1', 'bob', 'p'],
    ])
      await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(sig, who, id, Date.now() - 30_000)
        .run()
    // Bob has already sold his.
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('bob-out', 'bob', ?, 'hb', 'sell', ?, 'q', 10, 2, 20)`,
    )
      .bind(Date.now() - 10_000, TOKEN)
      .run()
    await env.DB.prepare("INSERT INTO push_tokens (token, wallet, updated_at) VALUES ('ExpoA', 'alice', 0), ('ExpoB', 'bob', 0)").run()
    const sell = (id: string, token: string) => ({
      id,
      wallet: 'pro',
      txHash: id,
      tokenAddress: token,
      quoteAddress: 'q',
      tokenAmount: 100,
      priceUsd: 2,
      poolDex: null,
      isAnomalous: false,
      blockTs: Date.now(),
      side: 'sell' as const,
      volumeUsd: 20,
    })
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    const both = [sell('x1', TOKEN), sell('x2', TOKEN2)]
    for (const t of both)
      await env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, 'pro', ?, ?, 'sell', ?, 'q', 100, 2, 200)`,
      )
        .bind(t.id, t.blockTs, t.txHash, t.tokenAddress)
        .run()
    await Promise.all([notifyCrewmates(env, 'pro', both), notifyCrewmates(env, 'pro', both)])
    const pushes = fetchSpy.mock.calls
      .filter(([u]) => String(u).includes('exp.host'))
      .flatMap(([, init]) => JSON.parse(String((init as RequestInit).body)))
      .filter((p: any) => p.data?.side === 'sell')
    expect(pushes.map((p: any) => p.to)).toEqual(['ExpoA'])
    expect(pushes[0].title).toMatch(/^The Closer sold .+ and 1 more you tailed$/)
  })

  it('claim the slot before sending, so racing syncs make one push, and open the big buy it names', async () => {
    const { notifyCrewmates } = await import('../src/push')
    const SEEKER = 'Seeker1111111111111111111111111111111111111'
    const alice = await athlete('alice')
    await crew('friends', ['alice'])
    await athlete(SEEKER)
    await env.DB.prepare("UPDATE athletes SET sgt_mint = 'sgt1', in_seeker_league = 1 WHERE wallet = ?").bind(SEEKER).run()
    await call('/crews/friends/scouts', alice, { body: JSON.stringify({ target: SEEKER }), method: 'POST' })
    await env.DB.prepare("INSERT INTO push_tokens (token, wallet, updated_at) VALUES ('ExpoA', 'alice', 0)").run()
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    const base = {
      wallet: SEEKER,
      txHash: 'h',
      tokenAddress: TOKEN,
      quoteAddress: 'q',
      tokenAmount: 10,
      priceUsd: 1,
      poolDex: null,
      isAnomalous: false,
    }
    const bigBuy = { ...base, id: 'big', blockTs: Date.now() - 60_000, side: 'buy' as const, volumeUsd: 5000 }
    const smallSell = { ...base, id: 'small', blockTs: Date.now(), side: 'sell' as const, volumeUsd: 20 }
    await Promise.all([notifyCrewmates(env, SEEKER, [bigBuy, smallSell]), notifyCrewmates(env, SEEKER, [bigBuy, smallSell])])
    const sent = fetchSpy.mock.calls.filter(([u]) => String(u).includes('exp.host'))
    expect(sent).toHaveLength(1)
    expect(JSON.parse(String((sent[0]![1] as RequestInit).body))[0].data.tradeId).toBe('big')
  })
})

describe('when a trader is out', () => {
  const trade = (id: string, wallet: string, side: 'buy' | 'sell', at: number, amount: number, price: number) =>
    env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES (?, ?, ?, ?, ?, ?, 'q', ?, ?, ?)`,
    )
      .bind(id, wallet, at, `h-${id}`, side, TOKEN, amount, price, amount * price)
      .run()

  it("isn't after a trim while they keep adding, and is at half of everything they bought, at the average exit price", async () => {
    const alice = await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    const t0 = Date.now() - 10 * 60_000
    await trade('b1', 'bob', 'buy', t0, 100, 1)
    await trade('b2', 'bob', 'buy', t0 + 60_000, 1000, 1)
    await trade('s1', 'bob', 'sell', t0 + 120_000, 60, 3)
    const sold = async () =>
      Object.fromEntries(
        (await call('/crews/friends/feed', alice)).body.items
          .filter((i: any) => i.side === 'buy')
          .map((i: any) => [i.id, { at: i.soldAt, price: i.soldPriceUsd }]),
      )
    // 60 of the 1100 they hold: a trim, not an exit (it used to mark b1 sold on its own size).
    expect(await sold()).toEqual({ b1: { at: null, price: null }, b2: { at: null, price: null } })
    await trade('s2', 'bob', 'sell', t0 + 180_000, 600, 1.5)
    const after = await sold()
    // 660 of 1100: out of both, at the amount-weighted average of the two sells.
    expect(after.b1.at).toBe(t0 + 180_000)
    expect(after.b2.at).toBe(t0 + 180_000)
    expect(after.b1.price).toBeCloseTo((60 * 3 + 600 * 1.5) / 660, 6)
  })

  it('counts the bag they already held: topping up then trimming a little is not getting out', async () => {
    const alice = await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    const t0 = Date.now() - 10 * 60_000
    await trade('old', 'bob', 'buy', t0 - 86_400_000, 100_000, 1) // a bag from yesterday
    await trade('top', 'bob', 'buy', t0, 10_000, 1)
    await trade('trim', 'bob', 'sell', t0 + 60_000, 6_000, 2)
    const soldAt = async () => (await call('/crews/friends/feed', alice)).body.items.find((i: any) => i.id === 'top')?.soldAt ?? null
    // 6k of a 110k bag: a trim. Counting only the 10k top-up would have called it an exit.
    expect(await soldAt()).toBeNull()
    await trade('dump', 'bob', 'sell', t0 + 120_000, 60_000, 2)
    expect(await soldAt()).toBe(t0 + 120_000)
  })

  it("doesn't end your tail on a trim of yours: you're out at half, like the trader", async () => {
    await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    const t0 = Date.now() - 10 * 60_000
    await trade('lead', 'bob', 'buy', t0, 100, 1)
    await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
      .bind('h-mine', 'alice', 'lead', t0 + 10_000)
      .run()
    await trade('mine', 'alice', 'buy', t0 + 10_000, 100, 1) // your synced tail swap (tx h-mine)
    await trade('mytrim', 'alice', 'sell', t0 + 20_000, 10, 1.2)
    // A trim done as a tail of the trader's trim: once its swap is synced, its size decides.
    await trade('bobtrim', 'bob', 'sell', t0 + 15_000, 10, 1.2)
    await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at) VALUES (?, ?, ?, ?)')
      .bind('h-tailtrim', 'alice', 'bobtrim', t0 + 25_000)
      .run()
    await trade('tailtrim', 'alice', 'sell', t0 + 25_000, 15, 1.2)
    const mine = async () =>
      (await call('/tails/mine', await createSession(env.DB, 'alice'))).body.items.find((i: any) => i.tradeId === 'lead')
    expect(await mine()).toMatchObject({ youSold: false })
    await trade('myexit', 'alice', 'sell', t0 + 30_000, 30, 1.5)
    // 10 + 15 + 30 = 55 of 100: out, at the sale that took you past half.
    expect(await mine()).toMatchObject({ youSold: true, resultPct: 50 })
  })

  it('opens a token on a crew buy knowing whether the trader is out of it', async () => {
    const alice = await athlete('alice')
    await athlete('bob')
    await crew('friends', ['alice', 'bob'])
    await trade('tb', 'bob', 'buy', Date.now() - 60_000, 100, 1)
    void alice
    const { crewTradeSoldAt } = await import('../src/exits')
    expect(await crewTradeSoldAt(env.DB, 'friends', 'tb', TOKEN)).toBeNull()
    await trade('ts', 'bob', 'sell', Date.now() - 1000, 100, 1)
    expect(await crewTradeSoldAt(env.DB, 'friends', 'tb', TOKEN)).toBeGreaterThan(0)
    // Not a trade in that crew: nothing to say.
    expect(await crewTradeSoldAt(env.DB, 'other', 'tb', TOKEN)).toBeNull()
  })
})

describe('scout names', () => {
  it('renames only the labels Tailgate made up, to handles whose jerseys differ in the crew', async () => {
    await athlete('alice')
    await crew('mine', ['alice'])
    const add = (wallet: string, label: string) =>
      env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES ('mine', ?, ?, 0, 'alice')")
        .bind(wallet, label)
        .run()
    await add('5pHeWalletOne', 'TWO buyer 5pHe')
    await add('5xzDWalletTwo', 'CLAUDIA buyer 5xzD')
    await add('Ewd4WalletThree', 'My buyer pick') // typed by a person: kept
    const { relabelAutoScouts, initialsOf } = await import('../src/scout-ideas')
    expect(await relabelAutoScouts(env.DB)).toBe(2)
    const labels = (
      await env.DB.prepare("SELECT wallet, label FROM crew_members WHERE crew_id = 'mine' AND scouted_by IS NOT NULL ORDER BY wallet").all<{
        wallet: string
        label: string
      }>()
    ).results
    expect(labels.find((l) => l.wallet === 'Ewd4WalletThree')!.label).toBe('My buyer pick')
    const renamed = labels.filter((l) => l.wallet !== 'Ewd4WalletThree').map((l) => l.label)
    expect(renamed.every((l) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(l))).toBe(true)
    expect(new Set(renamed.map(initialsOf)).size).toBe(2)
    // Done once: nothing left to rename.
    expect(await relabelAutoScouts(env.DB)).toBe(0)
  })
})

describe('one exit, scored once', () => {
  it('counts a tailed trim and a tailed exit as part of the buy they follow, not as results of their own', async () => {
    await athlete('alice')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('d', 'pro', 0)").run()
    await boughtThisWeek('pro', 'rb', [TOKEN])
    for (const [id, amount, ago] of [
      ['trim', 25, 40_000],
      ['dump', 75, 20_000],
    ] as const)
      await env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, 'pro', ?, ?, 'sell', ?, 'q', ?, 3, ?)`,
      )
        .bind(id, Date.now() - ago, `h-${id}`, TOKEN, amount, amount * 3)
        .run()
    for (const [sig, id, ago, share] of [
      ['tb', 'rb', 50_000, null],
      ['tt', 'trim', 30_000, 25],
      ['td', 'dump', 10_000, 100],
    ] as const)
      await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at, share) VALUES (?, ?, ?, ?, ?)')
        .bind(sig, 'alice', id, Date.now() - ago, share)
        .run()
    // Another trader's sell of the same token is a call of its own: scored, not folded in.
    await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('d', 'other', 0)").run()
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('osell', 'other', ?, 'h-osell', 'sell', ?, 'q', 10, 3, 30)`,
    )
      .bind(Date.now() - 8_000, TOKEN)
      .run()
    await env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at, share) VALUES (?, ?, ?, ?, ?)')
      .bind('to', 'alice', 'osell', Date.now() - 5_000, 100)
      .run()
    const report = (await call('/tails/mine', await createSession(env.DB, 'alice'))).body
    expect(report.items.map((i: any) => i.tradeId).sort()).toEqual(['osell', 'rb'])
    report.items = report.items.filter((i: any) => i.tradeId === 'rb')
    // Closed at the exit tail (the trim was under half), not at the trim.
    expect(report.items[0]).toMatchObject({ closed: true, tradeId: 'rb', youSold: true })
    expect(report.summary.tails).toBe(2)
  })
  it("keeps another trader's sell out of your buy's exit, but knows you no longer hold", async () => {
    await athlete('alice')
    await env.DB.prepare(
      "INSERT INTO crews (id, name, invite_code, created_by, created_at, is_demo) VALUES ('d', 'Open', 'DEMODM', 'x', 0, 1)",
    ).run()
    for (const w of ['pro', 'other'])
      await env.DB.prepare("INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES ('d', ?, 0)").bind(w).run()
    await boughtThisWeek('pro', 'rb', [TOKEN])
    const sell = (id: string, wallet: string, ago: number, price: number) =>
      env.DB.prepare(
        `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
         VALUES (?, ?, ?, ?, 'sell', ?, 'q', 100, ?, ?)`,
      )
        .bind(id, wallet, Date.now() - ago, `h-${id}`, TOKEN, price, 100 * price)
        .run()
    const tail = (sig: string, id: string, ago: number, share: number | null) =>
      env.DB.prepare('INSERT INTO tails (tx_signature, wallet, trade_id, created_at, share) VALUES (?, ?, ?, ?, ?)')
        .bind(sig, 'alice', id, Date.now() - ago, share)
        .run()
    await tail('tb', 'rb', 50_000, null)
    // You sell 60% tailing someone else: your own call, and you're out of the bag, but it isn't
    // the exit of the pro's buy you tailed.
    await sell('osell', 'other', 40_000, 5)
    await tail('to', 'osell', 30_000, 60)
    const mine = async () => (await call('/tails/mine', await createSession(env.DB, 'alice'))).body.items
    let rb = (await mine()).find((i: any) => i.tradeId === 'rb')
    expect(rb).toMatchObject({ closed: false, youSold: true })
    // Then the pro gets out and you tail that with the rest: it's this buy's exit, folded into it.
    await sell('dump', 'pro', 20_000, 3)
    await tail('td', 'dump', 10_000, 100)
    const items = await mine()
    expect(items.map((i: any) => i.tradeId).sort()).toEqual(['osell', 'rb'])
    rb = items.find((i: any) => i.tradeId === 'rb')
    expect(rb).toMatchObject({ closed: true, youSold: true })
  })
})

describe('cron size', () => {
  it('reads 30 wallets a run on the Free plan unless told otherwise', async () => {
    const { cronSyncWallets } = await import('../src/push')
    expect(cronSyncWallets({})).toBe(30)
    expect(cronSyncWallets({ CRON_SYNC_WALLETS: '120' })).toBe(120)
    expect(cronSyncWallets({ CRON_SYNC_WALLETS: 'lots' })).toBe(30)
  })
})

describe('unknown trades', () => {
  it("answer kudos and notes as a trade you can't touch, never 'not found'", async () => {
    const t = await athlete('alice')
    const kudos = await call('/kudos', t, { method: 'POST', body: JSON.stringify({ tradeId: 'nope', signature: 'x' }) })
    expect(kudos.status).toBe(403)
    const note = await call('/notes/nope', t, { method: 'PUT', body: JSON.stringify({ note: 'hi' }) })
    expect(note.status).toBe(403)
    // A real trade by someone outside your crews gets the very same answer.
    await env.DB.prepare(
      `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
       VALUES ('far', 'stranger', ?, 'sigf', 'buy', ?, 'So11111111111111111111111111111111111111112', 1, 1, 1)`,
    )
      .bind(Date.now(), TOKEN)
      .run()
    const far = await call('/kudos', t, { method: 'POST', body: JSON.stringify({ tradeId: 'far', signature: 'x' }) })
    expect(far).toEqual(kudos)
  })
})

describe('crew cap', () => {
  it("stops one wallet making or joining more than 10 crews, so scripts can't flood the cron", async () => {
    const t = await athlete('alice')
    for (let i = 0; i < 10; i++)
      expect((await call('/crews', t, { method: 'POST', body: JSON.stringify({ name: `C${i}` }) })).status).toBe(201)
    expect((await call('/crews', t, { method: 'POST', body: JSON.stringify({ name: 'One more' }) })).status).toBe(409)
  })
})
