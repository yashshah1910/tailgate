-- A first sync of a very busy wallet can stop at its page limit with older trades of the week still
-- unread. backfill_to is how far back it got: later syncs read on back from there, a page at a
-- time, until the week is in (then it's null again).
ALTER TABLE wallet_sync ADD COLUMN backfill_to INTEGER;
