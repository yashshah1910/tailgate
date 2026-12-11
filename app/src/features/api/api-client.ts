import { AppState } from 'react-native'

// The Tailgate API (worker/). It holds the CoinGecko key, so the app never does.
// Set EXPO_PUBLIC_API_URL in app/.env; 10.0.2.2 is the host machine from the Android emulator.
if (!__DEV__ && !process.env.EXPO_PUBLIC_API_URL) {
  // A release build without it would quietly talk to the emulator's host. Fail the build's first run loudly.
  throw new Error('EXPO_PUBLIC_API_URL is not set for this release build.')
}
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8787').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export class NetworkError extends Error {}

let onUnauthorized: ((token: string) => void) | null = null

/** Called when the API rejects our bearer token (expired or revoked), so the app can sign out. */
export function setUnauthorizedHandler(handler: ((token: string) => void) | null) {
  onUnauthorized = handler
}

/** Resolves once the app is in the foreground (or after `timeoutMs`). */
function whenActive(timeoutMs = 5000) {
  if (AppState.currentState === 'active') return Promise.resolve()
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, timeoutMs)
    const sub = AppState.addEventListener('change', (state) => state === 'active' && done())
    function done() {
      clearTimeout(timer)
      sub.remove()
      resolve()
    }
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A stalled connection gives up after this, rather than spinning forever. */
export const REQUEST_TIMEOUT_MS = 20_000

/**
 * Calls right after a wallet prompt run while Android still treats the app as in the background,
 * where its network is blocked and lookups fail. Wait for the foreground and retry a network error twice.
 * `background`: the phone's own background check, which has no foreground to wait for.
 */
async function fetchWithRetry(url: string, init: RequestInit, background = false) {
  for (let attempt = 0; ; attempt++) {
    if (!background) await whenActive()
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS)
    try {
      return await fetch(url, { ...init, signal: abort.signal })
    } catch (err) {
      // A write that timed out may have landed: sending it again could do it twice.
      const timedOut = abort.signal.aborted
      if (attempt >= 2 || (timedOut && init.method !== 'GET'))
        throw new NetworkError(
          timedOut
            ? 'Tailgate is taking too long to answer. Try again in a moment.'
            : "Can't reach Tailgate. Check your connection and try again.",
          { cause: err },
        )
      await sleep(600 * (attempt + 1))
    } finally {
      clearTimeout(timer)
    }
  }
}

export async function apiFetch<T>(
  path: string,
  {
    background,
    body,
    method = body ? 'POST' : 'GET',
    token,
  }: { background?: boolean; body?: unknown; method?: string; token?: string | null } = {},
): Promise<T> {
  const res = await fetchWithRetry(
    API_URL + path,
    {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      method,
    },
    background,
  )
  const json = (await res.json().catch(() => null)) as { error?: string } | null
  if (res.status === 401 && token) onUnauthorized?.(token)
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`)
  return json as T
}
