-- A scout is a public wallet a crew watches without an invite: a trader the crew rates. Their trades
-- land in the crew's feed and table like a member's. scouted_by is the athlete who added them; it
-- is null for people who joined with the invite code.
ALTER TABLE crew_members ADD COLUMN scouted_by TEXT;
