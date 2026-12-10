import { describe, expect, it } from 'vitest'
import { TtlCache } from '../src/ttl-cache'

describe('TtlCache', () => {
  it('expires entries after their TTL', () => {
    let t = 0
    const c = new TtlCache<number>(10, () => t)
    c.set('a', 1, 100)
    t = 99
    expect(c.get('a')).toBe(1)
    t = 100
    expect(c.get('a')).toBeUndefined()
  })

  it('drops the oldest entries past max', () => {
    const c = new TtlCache<number>(2)
    c.set('a', 1, 1000)
    c.set('b', 2, 1000)
    c.set('c', 3, 1000)
    expect(c.get('a')).toBeUndefined()
    expect(c.get('c')).toBe(3)
  })

  it('shares one load between concurrent callers and forgets failures', async () => {
    const c = new TtlCache<Promise<unknown>>()
    let calls = 0
    const load = () => {
      calls++
      return Promise.resolve(calls)
    }
    const [x, y] = await Promise.all([c.wrap('k', 1000, load), c.wrap('k', 1000, load)])
    expect([x, y, calls]).toEqual([1, 1, 1])

    await expect(c.wrap('bad', 1000, () => Promise.reject(new Error('down')))).rejects.toThrow('down')
    await Promise.resolve()
    expect(c.get('bad')).toBeUndefined()
  })
})
