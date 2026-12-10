import { useQuery } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'

import { registerForPush, routeForNotification } from '@/features/push/push'
import { useRequiredSession } from '@/features/session/session-provider'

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

/** Signed-in shell: register for pushes and open the token sheet when one is tapped. */
export function usePushNotifications() {
  usePushStatus()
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
