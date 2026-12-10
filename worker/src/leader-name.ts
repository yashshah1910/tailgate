import { liveRow } from './live-rows'

/**
 * SQL for whether `viewer` can see `trader`'s trades right now: a live row in a crew the viewer is
 * really in, or the public demo crew. Column references only, no bound values.
 */
export function visibleSql(trader: string, viewer: string) {
  return `(EXISTS (SELECT 1 FROM crew_members vm1 JOIN crew_members vm2 ON vm2.crew_id = vm1.crew_id
      WHERE vm1.wallet = ${trader} AND ${liveRow('vm1')} AND vm2.wallet = ${viewer} AND vm2.scouted_by IS NULL)
    OR EXISTS (SELECT 1 FROM crew_members vd JOIN crews vk ON vk.id = vd.crew_id WHERE vk.is_demo = 1 AND vd.wallet = ${trader}))`
}

/**
 * SQL for the name `viewer` knows `trader` by, the same as the feed and crew pushes show: the .skr
 * name when the trader has a live row (crewmate, or scouted public Seeker) in one of the viewer's
 * crews, else the nickname a live row carries there or in the demo crew.
 */
export function leaderNameSql(trader: string, viewer: string) {
  return `COALESCE(
    (SELECT na.skr_name FROM athletes na WHERE na.wallet = ${trader} AND EXISTS (
       SELECT 1 FROM crew_members nx JOIN crew_members ny ON nx.crew_id = ny.crew_id
       WHERE nx.wallet = ${viewer} AND nx.scouted_by IS NULL AND ny.wallet = ${trader} AND ${liveRow('ny')})),
    (SELECT nl.label FROM crew_members nl WHERE nl.wallet = ${trader} AND nl.label IS NOT NULL AND ${liveRow('nl')}
       AND (nl.crew_id IN (SELECT crew_id FROM crew_members WHERE wallet = ${viewer} AND scouted_by IS NULL)
         OR nl.crew_id IN (SELECT id FROM crews WHERE is_demo = 1)) LIMIT 1))`
}
