-- Each buy's exit (the sell that took the trader out of it, by the half-sold rule), worked out once
-- and kept, so the feed doesn't re-read a trader's history on every page. exit_known = 0 means
-- not worked out, or out of date: a new trade in that token clears it (the trigger below).
ALTER TABLE trades ADD COLUMN exit_known INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trades ADD COLUMN exit_id TEXT;
ALTER TABLE trades ADD COLUMN exit_at INTEGER;
ALTER TABLE trades ADD COLUMN exit_price REAL;

-- Any new trade (a sync, a backfill, a seed) unsettles the stored exits of buys in the same token
-- that weren't already out before it.
CREATE TRIGGER trades_forget_exits AFTER INSERT ON trades
BEGIN
  UPDATE trades SET exit_known = 0
  WHERE wallet = NEW.wallet AND token_address = NEW.token_address AND side = 'buy' AND exit_known = 1
    AND (exit_at IS NULL OR exit_at >= NEW.block_ts);
END;
