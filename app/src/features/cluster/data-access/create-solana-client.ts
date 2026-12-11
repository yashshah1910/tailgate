import { createClient } from '@solana/kit'
import { solanaRpcConnection } from '@solana/kit-plugin-rpc'
import type { SolanaCluster } from '@wallet-ui/react-native-kit'

import { API_URL } from '@/features/api/api-client'

/** Tailgate's own RPC pass-through, which only answers signed-in callers. */
export function isTailgateRpc(url: string) {
  return url.startsWith(`${API_URL}/rpc`)
}

/**
 * The session token goes only to Tailgate's API, never to a devnet or custom RPC someone set in
 * Network settings.
 */
export function createSolanaClient(cluster: SolanaCluster, token?: string) {
  const authed = token && isTailgateRpc(cluster.url)
  return createClient().use(
    solanaRpcConnection({
      rpcConfig: authed ? { headers: { authorization: `Bearer ${token}` } } : undefined,
      rpcSubscriptionsUrl: cluster.urlWs,
      rpcUrl: cluster.url,
    }),
  )
}

export type SolanaClient = ReturnType<typeof createSolanaClient>
