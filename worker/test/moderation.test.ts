import { describe, expect, it } from 'vitest'

import { isOffensive } from '../src/moderation'

describe('isOffensive', () => {
  it('catches slurs, spaced out or in leetspeak', () => {
    expect(isOffensive('N1GG4 COIN')).toBe(true)
    expect(isOffensive('f a g g o t')).toBe(true)
    expect(isOffensive(null, 'KIKE')).toBe(true)
  })

  it('leaves innocent names alone', () => {
    for (const name of ['Spicy Cat', 'Tycoon', 'Raccoon Club', 'Nigeria Pepe', 'Kikeriki', 'BONK', 'dogwifhat'])
      expect(isOffensive(name)).toBe(false)
  })
})
