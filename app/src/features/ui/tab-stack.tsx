import { Stack } from 'expo-router/stack'
import type { ComponentProps } from 'react'

import { BRAND, FONT } from '@/features/ui/brand'

type Screen = { name: string; title: string }

/** A night-navy stack navigator with large left-aligned titles, used inside each tab. */
export function TabStack({ screens }: { screens: Screen[] }) {
  const options: ComponentProps<typeof Stack>['screenOptions'] = {
    contentStyle: { backgroundColor: BRAND.ground },
    gestureEnabled: true,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: BRAND.ground },
    headerTintColor: BRAND.ink,
    headerTitleAlign: 'left',
    headerTitleStyle: { color: BRAND.ink, fontFamily: FONT.display, fontSize: 30 },
  }
  return (
    <Stack screenOptions={options}>
      {screens.map((s) => (
        <Stack.Screen key={s.name} name={s.name} options={{ title: s.title }} />
      ))}
    </Stack>
  )
}
