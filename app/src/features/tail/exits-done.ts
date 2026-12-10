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
export function markExitDone(token: string, at = Date.now()) {
  const done = parse(prefs.getString(KEY))
  done.set(token, at)
  // The newest hundred is plenty: older ones are past the exit window anyway.
  const recent = [...done].sort((a, b) => b[1] - a[1]).slice(0, 100)
  prefs.set(KEY, JSON.stringify(Object.fromEntries(recent)))
}

/** Token → when you were done with its exit, shared live across Feed and Me. */
export function useExitsDone(): ReadonlyMap<string, number> {
  const [raw] = useMMKVString(KEY, prefs)
  return useMemo(() => parse(raw), [raw])
}
