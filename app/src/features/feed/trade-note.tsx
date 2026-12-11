import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { useRequiredSession } from '@/features/session/session-provider'
import { BRAND } from '@/features/ui/brand'
import Ionicons from '@/features/ui/ionicons'
import { formatError } from '@/features/wallet/util/format-error'

const MAX_NOTE = 140

/**
 * Why they made the move, in their words, on the ticket. A bot can copy a trade; only a crewmate
 * can tell you why. The trader adds or edits it on their own ticket; everyone else reads it.
 */
export function TradeNote({ item, color }: { item: FeedItem; color: string }) {
  const { token, athlete } = useRequiredSession()
  const queryClient = useQueryClient()
  const yours = item.athlete.wallet === athlete.wallet
  const [draft, setDraft] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (note: string) =>
      apiFetch<{ note: string | null }>(`/notes/${encodeURIComponent(item.id)}`, {
        body: { note },
        method: 'PUT',
        token,
      }),
    onSuccess: async () => {
      setDraft(null)
      await queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  if (draft != null)
    return (
      <View className="mt-3 gap-2">
        <TextInput
          accessibilityLabel="Why you made this move"
          autoFocus
          maxLength={MAX_NOTE}
          multiline
          onChangeText={setDraft}
          placeholder="Why this move? e.g. Team doxxed, LP locked, riding the rotation"
          placeholderTextColor={BRAND.graphite}
          style={{
            backgroundColor: BRAND.ground,
            borderColor: BRAND.rule,
            borderRadius: 10,
            borderWidth: 1,
            color: BRAND.ink,
            minHeight: 64,
            paddingHorizontal: 12,
            paddingVertical: 8,
            textAlignVertical: 'top',
          }}
          value={draft}
        />
        <View className="flex-row items-center gap-4">
          <Text className="flex-1 text-xs" style={{ color: save.error ? BRAND.down : BRAND.graphite }}>
            {save.error
              ? formatError(save.error)
              : `${draft.length}/${MAX_NOTE}, seen by your crews and anyone scouting you`}
          </Text>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setDraft(null)}>
            <Text className="text-sm" style={{ color: BRAND.graphite }}>
              Cancel
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={save.isPending}
            hitSlop={10}
            onPress={() => save.mutate(draft)}
          >
            <Text className="text-sm font-bold" style={{ color: BRAND.accent }}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Text>
          </Pressable>
        </View>
      </View>
    )

  if (item.note)
    return (
      <Pressable
        accessibilityHint={yours ? 'Edits your note' : undefined}
        accessibilityLabel={`Why: ${item.note}`}
        disabled={!yours}
        onPress={() => setDraft(item.note ?? '')}
        style={{ borderLeftColor: color, borderLeftWidth: 3, marginTop: 12, paddingLeft: 10 }}
      >
        <Text className="text-sm italic leading-5" style={{ color: BRAND.ink }}>
          {`“${item.note}”`}
        </Text>
      </Pressable>
    )

  if (!yours) return null
  return (
    <Pressable
      accessibilityHint="Tell your crews why you made this move"
      accessibilityRole="button"
      className="mt-3 flex-row items-center gap-1 self-start"
      hitSlop={8}
      onPress={() => setDraft('')}
    >
      <Ionicons color={BRAND.accent} name="chatbubble-ellipses-outline" size={14} />
      <Text className="text-xs font-bold" style={{ color: BRAND.accent }}>
        Say why
      </Text>
    </Pressable>
  )
}
