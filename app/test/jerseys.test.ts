import { describe, expect, it } from 'vitest'

import { BRAND, JERSEYS } from '@/features/ui/brand'
import { crewJerseys, jerseyOf } from '@/features/ui/jerseys'

function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, l, s }
}

function hueGap(a: number, b: number) {
  const d = Math.abs(a - b) % 360
  return Math.min(d, 360 - d)
}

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

  it('keeps every vivid kit at least 30 degrees of hue from gain, loss, warning and the accent', () => {
    const meanings = [BRAND.accent, BRAND.up, BRAND.down, BRAND.warn].map(hsl)
    for (const kit of JERSEYS) {
      const k = hsl(kit)
      // Greys and browns this muted don't read as any of those, whatever their hue.
      if (k.s < 0.3) continue
      for (const m of meanings) expect(hueGap(k.h, m.h), `${kit} vs a meaning colour`).toBeGreaterThanOrEqual(30)
    }
    expect(JERSEYS).toContain(jerseyOf('anyone'))
  })

  it('shows up on both the white cards and the dark scoreboard', () => {
    for (const kit of JERSEYS) {
      expect(hsl(kit).l - hsl(BRAND.board).l, `${kit} on the board`).toBeGreaterThanOrEqual(0.12)
      expect(hsl(BRAND.stock).l - hsl(kit).l, `${kit} on a card`).toBeGreaterThanOrEqual(0.3)
    }
  })

  it('keeps any two kits apart in hue, lightness or saturation', () => {
    const kits = JERSEYS.map(hsl)
    for (let i = 0; i < kits.length; i++)
      for (let j = i + 1; j < kits.length; j++) {
        const a = kits[i]!
        const b = kits[j]!
        const apart = hueGap(a.h, b.h) >= 15 || Math.abs(a.l - b.l) >= 0.12 || Math.abs(a.s - b.s) >= 0.4
        expect(apart, `${JERSEYS[i]} vs ${JERSEYS[j]}`).toBe(true)
      }
  })
})
