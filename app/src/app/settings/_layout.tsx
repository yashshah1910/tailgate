import { TabStack } from '@/features/ui/tab-stack'

export default function Layout() {
  return <TabStack screens={[{ name: 'index', title: 'Network' }]} />
}
