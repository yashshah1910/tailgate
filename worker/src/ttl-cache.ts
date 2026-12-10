/**
 * A small in-memory cache for one Worker isolate. Entries expire after their TTL and the
 * oldest are dropped past `max`. Concurrent loads of the same key share one promise.
 * (The Cache API is a no-op on workers.dev hosts, so this is what actually saves upstream calls.)
 */
export class TtlCache<V> {
  private readonly map = new Map<string, { value: V; expires: number }>()

  constructor(
    private readonly max = 500,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.expires <= this.now()) {
      this.map.delete(key)
      return undefined
    }
    return hit.value
  }

  set(key: string, value: V, ttlMs: number) {
    this.map.delete(key)
    this.map.set(key, { value, expires: this.now() + ttlMs })
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!)
  }

  delete(key: string) {
    this.map.delete(key)
  }

  clear() {
    this.map.clear()
  }

  /**
   * The cached promise, or `load()` stored for `ttlMs`. A failed load is not cached.
   * Meant for a TtlCache<Promise<unknown>>; callers pick the result type.
   */
  wrap<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const hit = this.get(key) as unknown as Promise<T> | undefined
    if (hit) return hit
    const p = load()
    this.set(key, p as unknown as V, ttlMs)
    p.catch(() => this.delete(key))
    return p
  }
}
