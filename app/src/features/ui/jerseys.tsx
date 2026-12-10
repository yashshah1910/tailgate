import { createContext, type ReactNode, useContext, useMemo } from 'react'

import { JERSEYS } from '@/features/ui/brand'

/** FNV-1a with a final mix, so wallets that share a prefix still land on different colours. */
export function hashOf(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  return h >>> 0
}

/** The colour a wallet wears when it isn't in the crew on screen: from the wallet, so it never changes. */
export function jerseyOf(wallet: string) {
  return JERSEYS[hashOf(wallet) % JERSEYS.length]!
}

/**
 * A kit for everyone in a crew, all different while the crew is no bigger than the palette. Each
 * wallet starts from its own colour and, if a crewmate already wears it, takes the next free one.
 * Wallets are taken in address order, so the result depends only on who is in the crew.
 */
export function crewJerseys(wallets: string[]) {
  const out = new Map<string, string>()
  const taken = new Set<number>()
  for (const w of [...new Set(wallets)].sort()) {
    const preferred = hashOf(w) % JERSEYS.length
    let pick = preferred
    if (taken.size < JERSEYS.length) while (taken.has(pick)) pick = (pick + 1) % JERSEYS.length
    taken.add(pick)
    out.set(w, JERSEYS[pick]!)
  }
  return out
}

const JerseyContext = createContext<Map<string, string> | null>(null)

/** Gives everyone in `wallets` a kit no crewmate shares, for the screens inside. */
export function JerseyProvider({ wallets, children }: { wallets: string[] | undefined; children: ReactNode }) {
  const key = wallets?.join(',') ?? ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const map = useMemo(() => (wallets?.length ? crewJerseys(wallets) : null), [key])
  return <JerseyContext.Provider value={map}>{children}</JerseyContext.Provider>
}

/** Looks up a wallet's kit: the crew's assignment when it is in the crew on screen, else its own. */
export function useJerseys() {
  const map = useContext(JerseyContext)
  return (wallet: string) => map?.get(wallet) ?? jerseyOf(wallet)
}
