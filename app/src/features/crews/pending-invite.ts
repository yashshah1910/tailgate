import { createMMKV } from 'react-native-mmkv'

export { inviteLink, parseInviteCode } from '@/features/crews/invite-link'

const storage = createMMKV({ id: 'tailgate-invite' })
const KEY = 'code'

/** Kept until the crews screen uses it, so an invite opened before signing in is not lost. */
export function savePendingInvite(code: string) {
  storage.set(KEY, code)
}

export function peekPendingInvite() {
  return storage.getString(KEY) ?? null
}

export function takePendingInvite() {
  const code = peekPendingInvite()
  if (code) storage.remove(KEY)
  return code
}
