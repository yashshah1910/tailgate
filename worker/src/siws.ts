import { getBase58Encoder } from '@solana/kit'
import { verifySignIn } from '@solana/wallet-standard-util'

/** The fields the server pins when it issues a sign-in request. The client adds only `address`. */
export interface IssuedSignIn {
  chainId: 'solana:mainnet'
  domain: string
  expirationTime: string
  issuedAt: string
  nonce: string
  statement: string
  uri: string
  version: '1'
}

export interface SignInProof {
  address: string
  nonce: string
  signature: number[]
  signedMessage: number[]
}

export function createIssuedSignIn(domain: string, now = new Date(), ttlMs = 5 * 60_000): IssuedSignIn {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return {
    chainId: 'solana:mainnet',
    domain,
    expirationTime: new Date(now.getTime() + ttlMs).toISOString(),
    issuedAt: now.toISOString(),
    nonce: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''),
    statement: 'Sign in to Tailgate. This proves you own this wallet and costs nothing.',
    uri: `https://${domain}`,
    version: '1',
  }
}

/**
 * Checks a Sign-in-with-Solana proof against the payload the server issued.
 * The verifying key is derived from `address`, never taken from the request,
 * because verifySignIn does not check that key and address agree.
 */
export function verifySiws(issued: IssuedSignIn, proof: SignInProof): boolean {
  const { address, signature, signedMessage } = proof
  if (!Array.isArray(signature) || signature.length !== 64) return false
  if (!Array.isArray(signedMessage) || signedMessage.length === 0 || signedMessage.length > 2048) return false
  let publicKey: Uint8Array
  try {
    publicKey = new Uint8Array(getBase58Encoder().encode(address))
  } catch {
    return false
  }
  if (publicKey.length !== 32) return false
  return verifySignIn(
    { ...issued, address },
    {
      account: { address, chains: [], features: [], publicKey },
      signature: new Uint8Array(signature),
      signedMessage: new Uint8Array(signedMessage),
    },
  )
}
