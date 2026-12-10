// The Tailgate API (worker/). It holds the CoinGecko key, so the app never does.
// Set EXPO_PUBLIC_API_URL in app/.env; 10.0.2.2 is the host machine from the Android emulator.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8787').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function apiFetch<T>(
  path: string,
  { body, method = body ? 'POST' : 'GET', token }: { body?: unknown; method?: string; token?: string | null } = {},
): Promise<T> {
  const res = await fetch(API_URL + path, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    method,
  })
  const json = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`)
  return json as T
}
