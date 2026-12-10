import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createMMKV } from 'react-native-mmkv'

import { setUnauthorizedHandler } from '@/features/api/api-client'
import type { Athlete } from '@/features/api/api-types'

const storage = createMMKV({ id: 'tailgate-session' })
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

function readStored(): Session | null {
  try {
    const raw = storage.getString(KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

/** Keeps the API session (a bearer token, never a private key) across app restarts. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setState] = useState<Session | null>(readStored)

  const setSession = useCallback((next: Session) => {
    storage.set(KEY, JSON.stringify(next))
    setState(next)
  }, [])

  const clearSession = useCallback(() => {
    storage.remove(KEY)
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
