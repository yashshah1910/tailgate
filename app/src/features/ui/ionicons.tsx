import BaseIonicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps } from 'react'

/**
 * Ionicons, silent for screen readers. Icons here are decorative (the text beside them says
 * the same thing), and TalkBack would otherwise read the private-use glyph as gibberish.
 * Give an icon-only control its own accessibilityLabel on the Pressable around it.
 */
function Ionicons(props: ComponentProps<typeof BaseIonicons>) {
  return <BaseIonicons accessibilityElementsHidden importantForAccessibility="no" {...props} />
}
Ionicons.glyphMap = BaseIonicons.glyphMap

export default Ionicons
