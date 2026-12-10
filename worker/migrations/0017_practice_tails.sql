-- A practice tail: a copy you didn't pay for, scored as if you'd bought at the trader's price.
-- Kept apart from tails, so it never counts as a real one: not in a trade's tail count, not in
-- "Did tailing pay?", and no exit push.
CREATE TABLE practice_tails (
  wallet TEXT NOT NULL,
  trade_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (wallet, trade_id)
);
CREATE INDEX practice_tails_wallet ON practice_tails (wallet, created_at DESC);
