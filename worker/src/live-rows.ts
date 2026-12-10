/**
 * A crew row that counts. Real members always do. A scout row counts only while its wallet is not
 * a private Tailgate athlete (signed in, and not a Seeker on the public board): such a row is kept
 * but dormant, never shown, synced or pushed. Adding a scout can then answer the same way for every
 * wallet, so the scout form can't be used to find out who uses Tailgate.
 */
export function liveRow(m: string) {
  return `(${m}.scouted_by IS NULL OR NOT EXISTS (SELECT 1 FROM athletes px WHERE px.wallet = ${m}.wallet
    AND (px.sgt_mint IS NULL OR px.in_seeker_league = 0)))`
}
