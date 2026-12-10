import { getBase64Encoder } from '@solana/kit'
import { useMutation } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { apiFetch } from '@/features/api/api-client'
import type { Athlete } from '@/features/api/api-types'
import { useSession } from '@/features/session/session-provider'

interface IssuedSignIn {
  chainId: string
  domain: string
  expirationTime: string
  issuedAt: string
  nonce: string
  statement: string
  uri: string
  version: string
}

/**
 * Sign-in with Solana against the Tailgate API:
 * the server issues the payload, the wallet connects and signs it in one prompt,
 * and the server verifies it and checks the wallet for a Seeker Genesis Token.
 */
export function useTailgateSignIn() {
  const { signIn } = useMobileWallet()
  const { setSession } = useSession()

  return useMutation({
    mutationFn: async () => {
      const issued = await apiFetch<IssuedSignIn>('/auth/nonce', { method: 'POST' })
      // No address: the wallet picks the account, so connect and sign-in happen together.
      const output = await signIn(issued)
      const address = output.account.address.toString()
      const result = await apiFetch<{ token: string; athlete: Athlete }>('/auth/verify', {
        body: {
          address,
          nonce: issued.nonce,
          signature: Array.from(rawSignature(output.signature)),
          signedMessage: Array.from(rawSignedMessage(output.signedMessage)),
        },
      })
      setSession(result)
      return result
    },
  })
}

// When a wallet does not support sign-in directly, Mobile Wallet Adapter falls back to signing the
// message, and that path hands back base64 text instead of raw bytes. Decode it when that happens.
const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes)

function fromBase64Text(bytes: Uint8Array): Uint8Array | null {
  const text = ascii(bytes)
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(text)) return null
  try {
    return new Uint8Array(getBase64Encoder().encode(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return null
  }
}

function rawSignature(bytes: Uint8Array) {
  if (bytes.length === 64) return bytes
  return fromBase64Text(bytes) ?? bytes
}

function rawSignedMessage(bytes: Uint8Array) {
  if (ascii(bytes.slice(0, 200)).includes(' wants you to sign in with your Solana account')) return bytes
  return fromBase64Text(bytes) ?? bytes
}
