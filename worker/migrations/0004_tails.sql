-- A crewmate copied a trade, proved by a confirmed swap that the tailer signed and that moved the
-- trade's token in their wallet. One per tailer and trade.
CREATE TABLE tails (
  tx_signature TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  trade_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX tails_once ON tails(trade_id, wallet);
