import { TabStack } from '@/features/ui/tab-stack'

export default function Layout() {
  return (
    <TabStack
      screens={[
        { name: 'index', title: 'Me' },
        { name: 'athlete/[wallet]', title: '' },
        { name: 'token/[mint]', title: '' },
        { name: 'network', title: 'Network' },
      ]}
    />
  )
}
