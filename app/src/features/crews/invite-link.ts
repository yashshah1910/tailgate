/**
 * The link to share for a crew. Chat apps only make https links tappable, so when the API is
 * served over https the link is its invite page (/i/CODE), which opens the app. Otherwise
 * (local development) it is the app's own tailgate://crews?code=CODE.
 */
export function inviteLink(code: string, apiUrl?: string) {
  return apiUrl?.startsWith('https://') ? `${apiUrl.replace(/\/$/, '')}/i/${code}` : `tailgate://crews?code=${code}`
}

/** The invite code in a link (either form), or null. Codes are 6 letters or digits. */
export function parseInviteCode(url: string | null | undefined) {
  const m = url?.match(/(?:[?&]code=|\/i\/)([A-Za-z0-9]{6})(?![A-Za-z0-9])/)
  return m ? m[1].toUpperCase() : null
}
