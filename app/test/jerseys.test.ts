import { describe, expect, it } from 'vitest'

import { JERSEYS } from '@/features/ui/brand'
import { crewJerseys, jerseyOf } from '@/features/ui/jerseys'

const wallets = (n: number) => Array.from({ length: n }, (_, i) => `wallet-${i}-${'x'.repeat(i % 5)}`)

describe('crewJerseys', () => {
  it('gives everyone in a crew a different kit while the palette lasts', () => {
    for (const n of [2, 6, JERSEYS.length]) {
      const kits = crewJerseys(wallets(n))
      expect(new Set(kits.values()).size).toBe(n)
    }
  })

  it('depends only on who is in the crew, not the order they are listed', () => {
    const a = crewJerseys(wallets(6))
    const b = crewJerseys([...wallets(6)].reverse())
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort())
  })

  it('still dresses everyone in a crew bigger than the palette', () => {
    const kits = crewJerseys(wallets(JERSEYS.length + 3))
    expect(kits.size).toBe(JERSEYS.length + 3)
    expect(new Set(kits.values()).size).toBe(JERSEYS.length)
  })

  it('keeps colours that carry meaning out of the kits', () => {
    for (const meaning of ['#2D2AE0', '#0B8A55', '#E23B2E', '#B45309']) expect(JERSEYS).not.toContain(meaning)
    expect(JERSEYS).toContain(jerseyOf('anyone'))
  })
})
