/**
 * A crew row whose trades count. Real members' always do. A scout's count only while its wallet is
 * not a private Tailgate athlete (signed in, and not a Seeker on the public board). Such a row is
 * "quiet": it sits in the roster under its nickname like any scout that hasn't traded, but its
 * trades never reach the feed, table, pushes or card. Nothing about the row itself changes, so the
 * roster can't be used to find out who uses Tailgate. (A watcher who checks the wallet on chain
 * can still see it trading while it shows nothing here; that is the one signal left.)
 */
export function liveRow(m: string) {
  return `(${m}.scouted_by IS NULL OR NOT EXISTS (SELECT 1 FROM athletes px WHERE px.wallet = ${m}.wallet
    AND (px.sgt_mint IS NULL OR px.in_seeker_league = 0)))`
}
