import '../global.css'

import {
  BigShouldersDisplay_600SemiBold,
  BigShouldersDisplay_800ExtraBold,
  BigShouldersDisplay_900Black,
  useFonts,
} from '@expo-google-fonts/big-shoulders-display'
import Ionicons from '@/features/ui/ionicons'
import * as Linking from 'expo-linking'
import { Tabs } from 'expo-router/js-tabs'
import * as SplashScreen from 'expo-splash-screen'
import { type ComponentProps, type ReactNode, useEffect } from 'react'

import { PrivacyPrompt } from '@/features/athlete/privacy-prompt'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { parseInviteCode, savePendingInvite } from '@/features/crews/pending-invite'
import { useActiveCrew, useCrew } from '@/features/crews/use-crews'
import { usePushNotifications } from '@/features/push/use-push'
import { SessionProvider, useSession } from '@/features/session/session-provider'
import { WelcomeScreen } from '@/features/session/welcome-screen'
import { BRAND } from '@/features/ui/brand'
import { ConfirmHost } from '@/features/ui/confirm-sheet'
import { JerseyProvider } from '@/features/ui/jerseys'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  const [fontsLoaded, fontError] = useFonts({
    BigShouldersDisplay_600SemiBold,
    BigShouldersDisplay_800ExtraBold,
    BigShouldersDisplay_900Black,
  })
  const ready = fontsLoaded || !!fontError
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync()
  }, [ready])
  if (!ready) return null

  return (
    <AppProviders>
      <SessionProvider>
        <SignInGate />
      </SessionProvider>
    </AppProviders>
  )
}

function SignInGate() {
  const { session } = useSession()
  // Remember an invite link even if it arrives before sign-in; the crews screen picks it up.
  const url = Linking.useLinkingURL()
  useEffect(() => {
    const code = parseInviteCode(url)
    if (code) savePendingInvite(code)
  }, [url])
  return session ? <AppTabs /> : <WelcomeScreen />
}

type IconName = ComponentProps<typeof Ionicons>['name']

function tab(title: string, icon: IconName, activeIcon: IconName) {
  return {
    tabBarIcon: ({ color, focused, size }: { color: unknown; focused: boolean; size: number }) => (
      <Ionicons color={color as string} name={focused ? activeIcon : icon} size={size} />
    ),
    title,
  }
}

/** Everyone in the crew shown on Feed and League wears a kit no crewmate shares. */
function ActiveCrewJerseys({ children }: { children: ReactNode }) {
  const { active } = useActiveCrew()
  const crew = useCrew(active?.id)
  return <JerseyProvider wallets={crew.data?.members.map((m) => m.wallet)}>{children}</JerseyProvider>
}

function AppTabs() {
  usePushNotifications()
  return (
    <>
      <PrivacyPrompt />
      <ConfirmHost />
      <ActiveCrewJerseys>
        <Tabs
          screenOptions={{
            headerShown: false,
            sceneStyle: { backgroundColor: BRAND.ground },
            tabBarActiveTintColor: BRAND.accent,
            tabBarHideOnKeyboard: true,
            tabBarInactiveTintColor: BRAND.graphite,
            tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
            tabBarStyle: { backgroundColor: BRAND.ground, borderTopColor: BRAND.rule },
          }}
        >
          <Tabs.Screen name="(feed)" options={tab('Feed', 'pulse-outline', 'pulse')} />
          <Tabs.Screen name="league" options={tab('League', 'trophy-outline', 'trophy')} />
          <Tabs.Screen name="crews" options={tab('Crews', 'people-outline', 'people')} />
          <Tabs.Screen name="me" options={tab('Me', 'person-circle-outline', 'person-circle')} />
        </Tabs>
      </ActiveCrewJerseys>
    </>
  )
}
