import { describe, expect, it } from 'vitest'

import { inviteLink, parseInviteCode } from '@/features/crews/invite-link'

describe('invite links', () => {
  it('round-trips a code', () => {
    expect(parseInviteCode(inviteLink('ABC234'))).toBe('ABC234')
    expect(parseInviteCode(inviteLink('ABC234', 'https://api.example/'))).toBe('ABC234')
  })
  it('uses the https invite page only when the API is https', () => {
    expect(inviteLink('ABC234', 'https://api.example')).toBe('https://api.example/i/ABC234')
    expect(inviteLink('ABC234', 'http://10.0.2.2:8787')).toBe('tailgate://crews?code=ABC234')
  })
  it('accepts lower case and ignores other params', () => {
    expect(parseInviteCode('tailgate://crews?ref=x&code=abc234')).toBe('ABC234')
  })
  it('rejects links without a well-formed code', () => {
    expect(parseInviteCode('tailgate://crews')).toBeNull()
    expect(parseInviteCode('tailgate://crews?code=AB')).toBeNull()
    expect(parseInviteCode('tailgate://crews?code=ABC2345')).toBeNull()
    expect(parseInviteCode(null)).toBeNull()
  })
})
