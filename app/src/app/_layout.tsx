import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import type { ComponentProps } from 'react'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { SessionProvider, useSession } from '@/features/session/session-provider'
import { WelcomeScreen } from '@/features/session/welcome-screen'
import { BRAND } from '@/features/ui/brand'

export default function Layout() {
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
        sceneStyle: { backgroundColor: '#000' },
        tabBarActiveTintColor: BRAND.accent,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: BRAND.muted,
        tabBarStyle: { backgroundColor: '#000', borderTopColor: BRAND.border },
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
