import '../global.css'

import {
  BigShouldersDisplay_600SemiBold,
  BigShouldersDisplay_800ExtraBold,
  BigShouldersDisplay_900Black,
  useFonts,
} from '@expo-google-fonts/big-shoulders-display'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import * as SplashScreen from 'expo-splash-screen'
import { type ComponentProps, useEffect } from 'react'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { SessionProvider, useSession } from '@/features/session/session-provider'
import { WelcomeScreen } from '@/features/session/welcome-screen'
import { BRAND } from '@/features/ui/brand'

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

function AppTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: BRAND.night },
        tabBarActiveTintColor: BRAND.accent,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: BRAND.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: { backgroundColor: BRAND.night, borderTopColor: BRAND.border },
      }}
    >
      <Tabs.Screen name="(feed)" options={tab('Feed', 'pulse-outline', 'pulse')} />
      <Tabs.Screen name="league" options={tab('League', 'trophy-outline', 'trophy')} />
      <Tabs.Screen name="crews" options={tab('Crews', 'people-outline', 'people')} />
      <Tabs.Screen name="me" options={tab('Me', 'person-circle-outline', 'person-circle')} />
      <Tabs.Screen name="settings" options={{ href: null, title: 'Settings' }} />
    </Tabs>
  )
}
