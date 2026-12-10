import { ed25519 } from '@noble/curves/ed25519'
import { getBase58Decoder } from '@solana/kit'
import { createSignInMessage } from '@solana/wallet-standard-util'
import { describe, expect, it } from 'vitest'
import { createIssuedSignIn, verifySiws } from '../src/siws'

function wallet() {
  const secret = ed25519.utils.randomPrivateKey()
  const pub = ed25519.getPublicKey(secret)
  return { secret, address: getBase58Decoder().decode(pub) }
}

function sign(issued: ReturnType<typeof createIssuedSignIn>, w: ReturnType<typeof wallet>, address = w.address) {
  const signedMessage = createSignInMessage({ ...issued, address })
  const signature = ed25519.sign(signedMessage, w.secret)
  return { address, nonce: issued.nonce, signature: [...signature], signedMessage: [...signedMessage] }
}

describe('verifySiws', () => {
  const issued = createIssuedSignIn('tailgate.app')

  it('accepts a valid proof from the address owner', () => {
    const w = wallet()
    expect(verifySiws(issued, sign(issued, w))).toBe(true)
  })

  it('rejects a signature over a different domain', () => {
    const w = wallet()
    const other = { ...issued, domain: 'evil.example' }
    const proof = sign(other, w)
    expect(verifySiws(issued, proof)).toBe(false)
  })

  it("rejects someone else's address signed by a throwaway key", () => {
    const victim = wallet()
    const attacker = wallet()
    expect(verifySiws(issued, sign(issued, attacker, victim.address))).toBe(false)
  })

  it('rejects malformed input', () => {
    const w = wallet()
    const proof = sign(issued, w)
    expect(verifySiws(issued, { ...proof, signature: proof.signature.slice(1) })).toBe(false)
    expect(verifySiws(issued, { ...proof, address: 'not-base58-!!' })).toBe(false)
    expect(verifySiws(issued, { ...proof, signedMessage: [] })).toBe(false)
  })
})
