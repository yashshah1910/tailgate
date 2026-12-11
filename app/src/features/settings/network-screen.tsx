import Ionicons from '@/features/ui/ionicons'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card, SectionTitle } from '@/features/ui/components'

/**
 * Which Solana cluster the wallet signs for, and the RPC each one uses.
 * Tailing needs Mainnet; on Devnet kudos send only a memo, for practice.
 */
export function NetworkScreen() {
  const { cluster: active, clusters, setCluster, resetClusters, updateClusterUrl } = useAppCluster()
  const [editing, setEditing] = useState(active.id)
  const selected = clusters.find((c) => c.id === editing) ?? active
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const url = draft[selected.id] ?? selected.url
  // Mainnet is where tailing happens; Devnet is for free practice. Testnet and localhost are dev scaffolding.
  const ordered = (['solana:mainnet', 'solana:devnet'] as const)
    .map((id) => clusters.find((c) => c.id === id))
    .filter((c): c is (typeof clusters)[number] => c != null)

  return (
    <KeyboardAwareScrollView
      bottomOffset={24}
      contentContainerStyle={{ gap: 16, paddingBottom: 40, paddingHorizontal: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
        Tailing a trade needs Mainnet. On Devnet, kudos send a memo without any SKR, so you can practise for free.
      </Text>

      <View style={{ backgroundColor: BRAND.stock, borderRadius: 14, overflow: 'hidden' }}>
        {ordered.map((c, i) => {
          const isActive = c.id === active.id
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: isActive, disabled: !c.isEnabled }}
              className="flex-row items-center gap-3 px-4 py-3"
              key={c.id}
              onPress={() => {
                setEditing(c.id)
                setStatus(null)
                if (c.isEnabled) setCluster(c.id)
              }}
              style={{ borderTopColor: BRAND.rule, borderTopWidth: i === 0 ? 0 : 1, opacity: c.isEnabled ? 1 : 0.5 }}
            >
              <Ionicons
                color={isActive ? BRAND.accent : BRAND.graphite}
                name={isActive ? 'radio-button-on' : 'radio-button-off'}
                size={22}
              />
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-semibold" style={{ color: BRAND.ink }}>
                  {c.label}
                </Text>
                <Text className="text-xs" numberOfLines={1} style={{ color: BRAND.graphite }}>
                  {c.url || 'No RPC URL set'}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </View>

      <SectionTitle>{`${selected.label} RPC`}</SectionTitle>
      <Card className="gap-3">
        <Text className="text-sm leading-5" style={{ color: BRAND.graphite }}>
          {selected.id === 'solana:mainnet'
            ? 'Use your own RPC for faster, more reliable confirmations.'
            : 'Use your own RPC for faster, more reliable confirmations. Leave it empty to turn this cluster off.'}
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl px-4 py-3 text-base"
          keyboardType="url"
          onChangeText={(v) => setDraft((d) => ({ ...d, [selected.id]: v }))}
          placeholder="https://"
          placeholderTextColor={BRAND.graphite}
          style={{ backgroundColor: BRAND.ground, borderColor: BRAND.rule, borderWidth: 1, color: BRAND.ink }}
          value={url}
        />
        {status ? (
          <Text className="text-sm" style={{ color: status.ok ? BRAND.up : BRAND.down }}>
            {status.text}
          </Text>
        ) : null}
        <ActionButton
          disabled={url === selected.url}
          label="Save RPC"
          onPress={() => {
            try {
              updateClusterUrl(selected.id, url)
              setDraft((d) => {
                const next = { ...d }
                delete next[selected.id]
                return next
              })
              setStatus({ ok: true, text: `Saved. ${selected.label} now uses this RPC.` })
            } catch (e) {
              setStatus({ ok: false, text: e instanceof Error ? e.message : 'That URL could not be saved.' })
            }
          }}
        />
        <ActionButton
          label="Reset all clusters"
          onPress={() => {
            resetClusters()
            setDraft({})
            setStatus({ ok: true, text: 'Clusters reset to their defaults.' })
          }}
          variant="ghost"
        />
      </Card>
    </KeyboardAwareScrollView>
  )
}
