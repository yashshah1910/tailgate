import { createMMKV } from 'react-native-mmkv'

const storage = createMMKV({ id: 'tailgate-invite' })
const KEY = 'code'

/** Invite links look like tailgate://crews?code=ABC123 (the crews tab, with the code prefilled). */
export function inviteLink(code: string) {
  return `tailgate://crews?code=${code}`
}

/** The invite code in a link, or null. Codes are 6 letters or digits. */
export function parseInviteCode(url: string | null | undefined) {
  const m = url?.match(/[?&]code=([A-Za-z0-9]{6})\b/)
  return m ? m[1].toUpperCase() : null
}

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
