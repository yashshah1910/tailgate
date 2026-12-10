import { useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'

import { markPrivacyAsked, privacyAsked, usePrivacy } from '@/features/athlete/use-privacy'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Display } from '@/features/ui/components'
import Ionicons from '@/features/ui/ionicons'

/**
 * Asked once per wallet, right after the first sign-in: how much your crews and the Seeker League
 * see. Nothing is shared by surprise; both choices can be changed later in Me.
 */
export function PrivacyPrompt() {
  const { athlete } = useRequiredSession()
  const privacy = usePrivacy()
  const [open, setOpen] = useState(() => !privacyAsked(athlete.wallet))
  const [amounts, setAmounts] = useState<boolean | null>(null)
  const [league, setLeague] = useState<boolean | null>(null)
  if (!open || !privacy.loaded) return null

  const inLeague = league ?? privacy.inSeekerLeague
  // Nothing is picked for you. Closing the sheet without choosing keeps amounts private.
  const finish = () => {
    const showAmounts = amounts ?? false
    const patch = {
      ...(showAmounts !== privacy.showAmounts ? { showAmounts } : {}),
      ...(privacy.verified && inLeague !== privacy.inSeekerLeague ? { inSeekerLeague: inLeague } : {}),
    }
    const close = () => {
      markPrivacyAsked(athlete.wallet)
      setOpen(false)
    }
    // Only counted as answered once the server has it: a failed save keeps the sheet up.
    if (Object.keys(patch).length) privacy.update.mutate(patch, { onSuccess: close })
    else close()
  }

  return (
    <Modal animationType="slide" onRequestClose={finish} statusBarTranslucent transparent visible>
      <View style={{ backgroundColor: 'rgba(21, 23, 29, 0.55)', flex: 1, justifyContent: 'flex-end' }}>
        <View
          style={{
            backgroundColor: BRAND.ground,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            gap: 14,
            paddingBottom: 28,
            paddingHorizontal: 18,
            paddingTop: 22,
          }}
        >
          <Display size={36} weight="black">
            How public are you?
          </Display>
          <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            Your crews always see what you trade: that&apos;s the point. You choose whether they see how much.
          </Text>
          <Choice
            body="Crewmates see dollar amounts and your % moves."
            icon="cash-outline"
            onPress={() => setAmounts(true)}
            selected={amounts === true}
            title="Show my amounts"
          />
          <Choice
            body="Crewmates see what you traded and your % only. Your wallet is still public on chain."
            icon="eye-off-outline"
            onPress={() => setAmounts(false)}
            selected={amounts === false}
            title="Percentages only"
          />
          {privacy.verified ? (
            <Choice
              body={
                inLeague
                  ? 'Any Seeker owner can see your rank and % returns, and crews can follow your trades in %. Tap to keep to your crews.'
                  : 'Only your crews see you. Tap to join the Seeker League.'
              }
              icon="trophy-outline"
              onPress={() => setLeague(!inLeague)}
              selected={inLeague}
              title="Compete in the Seeker League"
              toggle
            />
          ) : null}
          {privacy.update.isError ? (
            <Text accessibilityLiveRegion="assertive" className="text-sm" style={{ color: BRAND.down }}>
              Couldn&apos;t save that. Check your connection and tap Done again.
            </Text>
          ) : null}
          <ActionButton
            disabled={amounts == null}
            label={amounts == null ? 'Pick how public to be' : 'Done'}
            loading={privacy.update.isPending}
            onPress={finish}
            size="lg"
          />
          <Text className="text-center text-xs" style={{ color: BRAND.graphite }}>
            Going back keeps your amounts private. Change these any time in Me, Settings.
          </Text>
        </View>
      </View>
    </Modal>
  )
}

function Choice({
  icon,
  title,
  body,
  selected,
  onPress,
  toggle,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  body: string
  selected: boolean
  onPress: () => void
  /** A switch-like choice rather than one of a pair. */
  toggle?: boolean
}) {
  return (
    <Pressable
      accessibilityRole={toggle ? 'switch' : 'radio'}
      accessibilityState={toggle ? { checked: selected } : { selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: BRAND.stock,
        borderColor: selected ? BRAND.accent : 'transparent',
        borderRadius: 14,
        borderWidth: 2,
        flexDirection: 'row',
        gap: 12,
        opacity: pressed ? 0.8 : 1,
        padding: 14,
      })}
    >
      <Ionicons color={selected ? BRAND.accent : BRAND.graphite} name={icon} size={22} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text className="font-semibold" style={{ color: BRAND.ink }}>
          {title}
        </Text>
        <Text className="text-xs leading-4" style={{ color: BRAND.graphite }}>
          {body}
        </Text>
      </View>
      <Ionicons
        color={selected ? BRAND.accent : BRAND.rule}
        name={toggle ? (selected ? 'checkbox' : 'square-outline') : selected ? 'radio-button-on' : 'radio-button-off'}
        size={22}
      />
    </Pressable>
  )
}
