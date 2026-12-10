-- Why a trader made a move, in their own words, shown to their crews beside the trade. One per
-- trade, written only by the wallet that traded. Kept apart from trades, which syncs rewrite.
CREATE TABLE trade_notes (
  trade_id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  note TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
