import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as SecureStore from 'expo-secure-store'
import { createMMKV } from 'react-native-mmkv'

import { clearSnapshots } from '@/features/api/snapshot'
import { setUnauthorizedHandler } from '@/features/api/api-client'
import type { Athlete } from '@/features/api/api-types'

const legacy = createMMKV({ id: 'tailgate-session' })
const KEY = 'session'

export interface Session {
  token: string
  athlete: Athlete
}

interface SessionContextValue {
  session: Session | null
  setSession: (session: Session) => void
  clearSession: () => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

/** The signed-in session, outside React: the background exit check reads it. */
export function storedSession(): Session | null {
  return readStored()
}

function readStored(): Session | null {
  try {
    const raw = SecureStore.getItem(KEY) ?? migrateFromMmkv()
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

/** Sessions saved before the token moved to the Android Keystore: move them over once. */
function migrateFromMmkv() {
  const raw = legacy.getString(KEY)
  if (!raw) return null
  SecureStore.setItem(KEY, raw)
  legacy.remove(KEY)
  return raw
}

/** Keeps the API session (a bearer token, never a private key) across restarts, in the Android Keystore. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setState] = useState<Session | null>(readStored)

  const setSession = useCallback((next: Session) => {
    SecureStore.setItem(KEY, JSON.stringify(next))
    setState(next)
  }, [])

  const clearSession = useCallback(() => {
    void SecureStore.deleteItemAsync(KEY)
    clearSnapshots()
    setState(null)
  }, [])

  // An expired or revoked token sends you back to the welcome screen instead of a dead "Try again".
  useEffect(() => {
    // Only the token we still hold: a late reply for an older session must not sign out a newer one.
    setUnauthorizedHandler((rejected) => {
      if (readStored()?.token === rejected) clearSession()
    })
    return () => setUnauthorizedHandler(null)
  }, [clearSession])

  const value = useMemo(() => ({ clearSession, session, setSession }), [clearSession, session, setSession])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside SessionProvider')
  return ctx
}

/** The signed-in session. Only for screens behind the sign-in gate. */
export function useRequiredSession() {
  const { session, clearSession } = useSession()
  if (!session) throw new Error('Not signed in')
  return { ...session, clearSession }
}
