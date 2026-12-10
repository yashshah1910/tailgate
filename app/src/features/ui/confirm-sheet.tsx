import { useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'

import { BRAND } from '@/features/ui/brand'
import { ActionButton, Display } from '@/features/ui/components'
import Ionicons from '@/features/ui/ionicons'

export interface ConfirmRequest {
  title: string
  body?: string
  /** Flagged points to weigh, each shown as its own stamped line. */
  flags?: { title: string; body: string }[]
  confirm: string
  cancel?: string
  /** The confirm button in the loss colour: leaving, removing, going ahead past flags. */
  danger?: boolean
  /**
   * For going ahead past warnings: backing out is the big button, and going ahead is the quieter
   * one under it, so the risky choice is never the easiest tap.
   */
  safeFirst?: boolean
  onConfirm: () => void
}

const hosts = new Set<(r: ConfirmRequest) => void>()

/**
 * Asks before something that can't be taken back, in Tailgate's own sheet rather than a stock
 * Android dialog. Needs a ConfirmHost mounted near the root.
 */
export function confirmAction(request: ConfirmRequest) {
  hosts.forEach((show) => show(request))
}

/** Mounted once, near the root: shows whatever confirmAction asks. */
export function ConfirmHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  useEffect(() => {
    hosts.add(setRequest)
    return () => {
      hosts.delete(setRequest)
    }
  }, [])
  if (!request) return null
  const close = () => setRequest(null)
  const go = () => {
    setRequest(null)
    request.onConfirm()
  }

  return (
    <Modal animationType="slide" onRequestClose={close} statusBarTranslucent transparent visible>
      <View style={{ backgroundColor: 'rgba(21, 23, 29, 0.55)', flex: 1, justifyContent: 'flex-end' }}>
        {/* Tap outside to close. Hidden from screen readers: the sheet's own button does the same. */}
        <Pressable importantForAccessibility="no-hide-descendants" onPress={close} style={{ flex: 1 }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: BRAND.ground,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            gap: 14,
            maxHeight: '85%',
            paddingBottom: 28,
            paddingHorizontal: 18,
            paddingTop: 22,
          }}
        >
          <View accessibilityRole="header">
            <Display size={32} weight="black">
              {request.title}
            </Display>
          </View>
          <ScrollView contentContainerStyle={{ gap: 10 }} style={{ flexGrow: 0 }}>
            {request.body ? (
              <Text className="text-base leading-6" style={{ color: BRAND.graphite }}>
                {request.body}
              </Text>
            ) : null}
            {request.flags?.map((f) => (
              <View
                key={f.title}
                style={{
                  backgroundColor: BRAND.stock,
                  borderLeftColor: BRAND.warn,
                  borderLeftWidth: 4,
                  borderRadius: 12,
                  gap: 4,
                  padding: 14,
                }}
              >
                <View className="flex-row items-center gap-2">
                  <Ionicons color={BRAND.warn} name="flag" size={14} />
                  <Text className="flex-1 text-sm font-bold" style={{ color: BRAND.ink }}>
                    {f.title}
                  </Text>
                </View>
                <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
                  {f.body}
                </Text>
              </View>
            ))}
          </ScrollView>
          {request.safeFirst ? (
            <>
              <ActionButton label={request.cancel ?? 'Cancel'} onPress={close} size="lg" />
              <ActionButton danger={request.danger} label={request.confirm} onPress={go} variant="ghost" />
            </>
          ) : (
            <>
              <ActionButton danger={request.danger} label={request.confirm} onPress={go} size="lg" />
              <ActionButton label={request.cancel ?? 'Cancel'} onPress={close} variant="secondary" />
            </>
          )}
        </View>
      </View>
    </Modal>
  )
}
