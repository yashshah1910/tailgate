-- When the tailer was told the trader sold: one exit alert per tail, however many chunks they sell in.
ALTER TABLE tails ADD COLUMN exit_alerted_at INTEGER;
-- A tailer's own tails, newest first (the report, counts, and exit alerts read by wallet).
CREATE INDEX tails_wallet ON tails (wallet, created_at DESC);
CREATE INDEX push_tokens_wallet ON push_tokens (wallet);
