import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'
import { RPC_METHODS } from '../src/routes/rpc'
import { createSession } from '../src/session'
import { createTestD1 } from './helpers/d1'

const UPSTREAM = 'https://rpc.example/?api-key=secret'
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext
let env: Env
let token: string | null

beforeEach(async () => {
  env = { DB: createTestD1(), SOLANA_RPC_URL: UPSTREAM } as unknown as Env
  await env.DB.prepare('INSERT INTO athletes (wallet, created_at) VALUES (?, ?)').bind('Wallet111', Date.now()).run()
  token = await createSession(env.DB, 'Wallet111')
})

function call(body: unknown) {
  return worker.fetch(
    new Request('http://api/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
    ctx,
  )
}

afterEach(() => vi.unstubAllGlobals())

/** Every `client.rpc.<method>(` call in the app's source. */
function appRpcMethods(dir = join(__dirname, '../../app/src')): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return appRpcMethods(path)
    if (!/\.tsx?$/.test(name)) return []
    return [...readFileSync(path, 'utf8').matchAll(/\.rpc\s*\.(\w+)\(/g)].map((m) => m[1]!)
  })
}

describe('mainnet RPC pass-through', () => {
  it('limits per IP as well as per wallet, so many guest wallets on one IP share one budget', async () => {
    const keys: string[] = []
    const limiter = (cap: number) => {
      const seen = new Map<string, number>()
      return {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          seen.set(key, (seen.get(key) ?? 0) + 1)
          return { success: seen.get(key)! <= cap }
        },
      }
    }
    env = { ...env, RPC_IP_LIMITER: limiter(2), RPC_LIMITER: limiter(100) } as unknown as Env
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, result: 1 })),
    )
    const statuses = []
    for (const wallet of ['W1', 'W2', 'W3']) {
      await env.DB.prepare('INSERT INTO athletes (wallet, created_at) VALUES (?, ?)').bind(wallet, Date.now()).run()
      token = await createSession(env.DB, wallet)
      statuses.push((await call({ jsonrpc: '2.0', id: 1, method: 'getSlot' })).status)
    }
    expect(statuses).toEqual([200, 200, 429])
    expect(keys).toContain('W1')
  })

  it('forwards an allowed read to the keyed endpoint and returns its answer', async () => {
    const fetchMock = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 7, result: { value: 42 } }))
    vi.stubGlobal('fetch', fetchMock)
    const res = await call({ jsonrpc: '2.0', id: 7, method: 'getBalance', params: ['Wallet111'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 7, result: { value: 42 } })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(UPSTREAM)
    expect(JSON.parse(String(init.body))).toEqual({ jsonrpc: '2.0', id: 7, method: 'getBalance', params: ['Wallet111'] })
  })

  it("reads only the signed-in wallet's accounts, a small page at a time", async () => {
    const fetchMock = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, result: {} }))
    vi.stubGlobal('fetch', fetchMock)
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: ['Someone1111'] })).status).toBe(403)
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: ['Wallet111', { limit: 1000 }] })).status).toBe(
      400,
    )
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: ['Wallet111', { limit: 20 }] })).status).toBe(
      200,
    )
  })

  it('refuses methods the app does not use, batches and junk, without calling upstream', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const send = await call({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: ['AQ=='] })
    expect(send.status).toBe(403)
    expect(((await send.json()) as { error: { code: number } }).error.code).toBe(-32601)
    expect((await call([{ jsonrpc: '2.0', id: 1, method: 'getSlot' }])).status).toBe(400)
    expect((await call('{not json')).status).toBe(400)
    expect((await call({ id: 1, method: 'getSlot', params: ['x'.repeat(9000)] })).status).toBe(413)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers only signed-in callers', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    token = null
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'getSlot' })).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows every RPC method the app calls', () => {
    const used = new Set(appRpcMethods())
    expect(used.size).toBeGreaterThan(5)
    for (const method of used) expect(RPC_METHODS, method).toContain(method)
  })

  it('never puts the upstream URL in what it returns', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('upstream down', { status: 502 })),
    )
    const res = await call({ jsonrpc: '2.0', id: 1, method: 'getSlot' })
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain('api-key')
  })
})
