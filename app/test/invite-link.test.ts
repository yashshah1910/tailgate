import { describe, expect, it } from 'vitest'

import { inviteLink, parseInviteCode } from '@/features/crews/invite-link'

describe('invite links', () => {
  it('round-trips a code', () => {
    expect(parseInviteCode(inviteLink('ABC234'))).toBe('ABC234')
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
