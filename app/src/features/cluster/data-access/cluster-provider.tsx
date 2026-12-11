import { useStore } from '@nanostores/react'
import type { SolanaCluster, SolanaClusterId } from '@wallet-ui/react-native-kit'
import type { PropsWithChildren } from 'react'
import { createContext, useContext, useMemo } from 'react'

import type { AppCluster, ClusterStore } from '@/features/cluster/data-access/cluster-store'
import { createSolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { useRequiredSession } from '@/features/session/session-provider'

export interface ClusterContextValue {
  cluster: SolanaCluster
  clusters: AppCluster[]
  resetClusters(): void
  setCluster(cluster: SolanaClusterId): void
  updateClusterUrl(cluster: SolanaClusterId, url: string): void
}

export interface ClusterProviderProps {
  store: ClusterStore
}

const ClusterContext = createContext<ClusterContextValue | undefined>(undefined)

export function ClusterProvider({ children, store }: PropsWithChildren<ClusterProviderProps>) {
  const cluster = useStore(store.$cluster)
  const clusters = useStore(store.$clusters)
  const value = useMemo(
    () => ({
      cluster,
      clusters,
      resetClusters: store.resetClusters,
      setCluster: store.setCluster,
      updateClusterUrl: store.updateClusterUrl,
    }),
    [cluster, clusters, store.resetClusters, store.setCluster, store.updateClusterUrl],
  )

  return <ClusterContext.Provider value={value}>{children}</ClusterContext.Provider>
}

export function useAppCluster() {
  const context = useContext(ClusterContext)
  if (!context) {
    throw new Error('useAppCluster must be used within AppClusterProvider')
  }
  return context
}

/** The RPC client for the active cluster, signed with your session when it is Tailgate's own. */
export function useSolanaClient() {
  const { cluster } = useAppCluster()
  const { token } = useRequiredSession()
  return useMemo(() => createSolanaClient(cluster, token), [cluster, token])
}
