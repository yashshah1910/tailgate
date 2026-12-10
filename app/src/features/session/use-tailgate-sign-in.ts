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
          signature: Array.from(output.signature),
          signedMessage: Array.from(output.signedMessage),
        },
      })
      setSession(result)
      return result
    },
  })
}
