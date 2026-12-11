import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'

const UPSTREAM = 'https://rpc.example/?api-key=secret'
const env = { SOLANA_RPC_URL: UPSTREAM } as unknown as Env
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext

function call(body: unknown) {
  return worker.fetch(
    new Request('http://api/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
    ctx,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('mainnet RPC pass-through', () => {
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
