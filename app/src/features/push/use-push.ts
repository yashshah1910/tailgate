import { useQuery } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'

import { exitAlertStatus, markAlertsSeen, startExitWatch } from '@/features/push/exit-watch'
import { registerForPush, routeForNotification } from '@/features/push/push'
import { useRequiredSession } from '@/features/session/session-provider'
import { useMyTails } from '@/features/tail/tail-report'

/** Registers this device once per session; Me reads the status from the same query. */
export function usePushStatus() {
  const { token } = useRequiredSession()
  return useQuery({
    queryFn: () => registerForPush(token),
    queryKey: ['push-status', token],
    retry: false,
    staleTime: Infinity,
  })
}

/** Whether this phone posts "they sold" alerts itself; Me shows it and can ask. */
export function useExitAlertStatus() {
  return useQuery({ queryFn: exitAlertStatus, queryKey: ['exit-alerts'], staleTime: 0 })
}

/** Signed-in shell: register for pushes and open the token sheet when one is tapped. */
export function usePushNotifications() {
  usePushStatus()
  const { athlete } = useRequiredSession()
  const tails = useMyTails().data
  // Keeps the background check scheduled; it does nothing until notifications are allowed.
  useEffect(() => {
    void startExitWatch().catch(() => {})
  }, [])
  // What the open app shows on the Feed and Me isn't news for a notification later.
  useEffect(() => {
    if (tails) markAlertsSeen(athlete.wallet, tails)
  }, [tails, athlete.wallet])
  const router = useRouter()
  const response = Notifications.useLastNotificationResponse()
  const handled = useRef<string | null>(null)

  useEffect(() => {
    if (!response || handled.current === response.notification.request.identifier) return
    handled.current = response.notification.request.identifier
    const route = routeForNotification(response.notification.request.content.data)
    if (route) router.push(route)
  }, [response, router])
}
