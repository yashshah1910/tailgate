/**
 * "They sold" alerts without a push server: Android runs this check about every 15 minutes
 * (WorkManager decides exactly when), asks the API for your tails, and posts a notification on
 * the phone for each trader who sold since you last looked. Builds with Expo push get the same
 * alert from the server for real tails; this still covers practice tails there.
 */
import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { AppState } from 'react-native'
import { createMMKV } from 'react-native-mmkv'

import { apiFetch } from '@/features/api/api-client'
import { exitAlerts, unseenAlerts } from '@/features/push/exit-alerts'
import { registeredPushToken } from '@/features/push/push'
import { storedSession } from '@/features/session/session-provider'
import { exitsDoneFor } from '@/features/tail/exits-done'
import type { MyTails } from '@/features/tail/tail-report'

export const EXIT_WATCH = 'tailgate-exit-watch'
/** Minutes between checks at the least: Android's floor for periodic work. */
export const EXIT_WATCH_MINUTES = 15
const CHANNEL = 'exit-alerts'
/** A phone back from a week offline gets the newest few, not a stack. */
const MOST_AT_ONCE = 3

const store = createMMKV({ id: 'tailgate-exit-alerts' })

function seen(wallet: string): string[] {
  try {
    return JSON.parse(store.getString(`seen:${wallet}`) ?? '[]') as string[]
  } catch {
    return []
  }
}

function alertsFor(wallet: string, tails: MyTails, onlyReal = false) {
  // With Expo push on, the server already sends real tails' exits; practice ones are only here.
  const all = exitAlerts(tails, exitsDoneFor(wallet), Date.now(), !registeredPushToken())
  const { fresh, remember } = unseenAlerts(onlyReal ? all.filter((a) => !a.data.practice) : all, seen(wallet))
  return { fresh, remember: () => fresh.length && store.set(`seen:${wallet}`, JSON.stringify(remember)) }
}

/**
 * The open app shows a real tail's exit as the Feed's banner, so it isn't news for a notification
 * later. A practice exit has no banner: it still gets its notification at the next check.
 */
export function markAlertsSeen(wallet: string, tails: MyTails) {
  alertsFor(wallet, tails, true).remember()
}

export type CheckOutcome = 'signed-out' | 'open' | 'not-allowed' | 'checked'

/** When the last background check got as far as asking the API, for Me's "last checked". */
export function lastExitCheck(): number | null {
  return store.getNumber('checked-at') ?? null
}

/** One check: what sold since last time, posted as notifications. */
export async function checkExits(): Promise<CheckOutcome> {
  const session = storedSession()
  if (!session) return 'signed-out'
  // Open in front of you, the Feed's banner says it already.
  if (AppState.currentState === 'active') return 'open'
  if ((await Notifications.getPermissionsAsync()).status !== 'granted') return 'not-allowed'
  // The light read: stored exits only, no price lookups or syncs, since this runs all day.
  const tails = await apiFetch<MyTails>('/tails/mine?alerts=1', { background: true, token: session.token })
  store.set('checked-at', Date.now())
  const { fresh, remember } = alertsFor(session.athlete.wallet, tails)
  if (!fresh.length) return 'checked'
  await Notifications.setNotificationChannelAsync(CHANNEL, { importance: AndroidImportance.HIGH, name: 'Exit alerts' })
  for (const a of fresh.slice(0, MOST_AT_ONCE))
    await Notifications.scheduleNotificationAsync({
      content: { body: a.body, data: a.data, title: a.title },
      trigger: { channelId: CHANNEL },
    })
  // Only once they're posted: one that failed to post is tried again next time.
  remember()
  return 'checked'
}

// Defined when the bundle loads, so Android can run it with the app closed.
TaskManager.defineTask(EXIT_WATCH, async () => {
  try {
    console.info(`exit check: ${await checkExits()}`)
    return BackgroundTask.BackgroundTaskResult.Success
  } catch (err) {
    console.warn('exit check failed', String(err))
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

/** Schedules the check (once; Android keeps it across restarts). Harmless without permission. */
export async function startExitWatch() {
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return
  if (!(await TaskManager.isTaskRegisteredAsync(EXIT_WATCH)))
    await BackgroundTask.registerTaskAsync(EXIT_WATCH, { minimumInterval: EXIT_WATCH_MINUTES })
}

export type ExitAlertStatus = 'on' | 'ask' | 'denied'

export async function exitAlertStatus(): Promise<ExitAlertStatus> {
  const p = await Notifications.getPermissionsAsync()
  return p.status === 'granted' ? 'on' : p.canAskAgain ? 'ask' : 'denied'
}

/** Asks for notifications (Android 13+ shows its prompt once), then starts the check. */
export async function askForExitAlerts(): Promise<ExitAlertStatus> {
  let status = await exitAlertStatus()
  if (status === 'ask') status = (await Notifications.requestPermissionsAsync()).status === 'granted' ? 'on' : 'denied'
  if (status === 'on') await startExitWatch()
  return status
}
