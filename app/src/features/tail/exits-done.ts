import { useMemo } from 'react'
import { createMMKV, useMMKVString } from 'react-native-mmkv'

// One instance for the writer and the hook, so every screen hears a change at once.
const prefs = createMMKV({ id: 'tailgate-exits' })
const KEY = 'exits-done'

function parse(raw: string | undefined): Map<string, number> {
  try {
    return new Map(Object.entries(JSON.parse(raw ?? '{}') as Record<string, number>))
  } catch {
    return new Map()
  }
}

/**
 * You're done with a trader's exit from this token: you sold it here, or chose to keep holding.
 * Exits up to now stop being news (a later one, after a new tail, still is).
 */
export function markExitDone(wallet: string, token: string, at = Date.now()) {
  const done = parse(prefs.getString(KEY))
  // Per wallet: a second wallet signed in on this phone has its own exits.
  done.set(`${wallet}:${token}`, at)
  // The newest hundred is plenty: older ones are past the exit window anyway.
  const recent = [...done].sort((a, b) => b[1] - a[1]).slice(0, 100)
  prefs.set(KEY, JSON.stringify(Object.fromEntries(recent)))
}

function forWallet(raw: string | undefined, wallet: string) {
  const mine = new Map<string, number>()
  const prefix = `${wallet}:`
  for (const [k, at] of parse(raw)) {
    if (k.startsWith(prefix)) mine.set(k.slice(prefix.length), at)
    // Saved before dismissals were per wallet: still honoured, so nothing comes back.
    else if (!k.includes(':') && !mine.has(k)) mine.set(k, at)
  }
  return mine
}

/** Token → when this wallet was done with its exit, read once (the background exit check). */
export function exitsDoneFor(wallet: string): ReadonlyMap<string, number> {
  return forWallet(prefs.getString(KEY), wallet)
}

/** Token → when this wallet was done with its exit, shared live across Feed and Me. */
export function useExitsDone(wallet: string): ReadonlyMap<string, number> {
  const [raw] = useMMKVString(KEY, prefs)
  return useMemo(() => forWallet(raw, wallet), [raw, wallet])
}
