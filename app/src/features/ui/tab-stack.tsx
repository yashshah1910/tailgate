import { Stack } from 'expo-router/stack'
import type { ComponentProps } from 'react'

type Screen = { name: string; title: string }

/** A dark stack navigator with large left-aligned titles, used inside each tab. */
export function TabStack({ screens }: { screens: Screen[] }) {
  const options: ComponentProps<typeof Stack>['screenOptions'] = {
    contentStyle: { backgroundColor: '#000' },
    gestureEnabled: true,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: '#000' },
    headerTintColor: '#fff',
    headerTitleAlign: 'left',
    headerTitleStyle: { color: '#fff', fontWeight: '800' },
  }
  return (
    <Stack screenOptions={options}>
      {screens.map((s) => (
        <Stack.Screen key={s.name} name={s.name} options={{ title: s.title }} />
      ))}
    </Stack>
  )
}
