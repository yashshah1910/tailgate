-- A tail's own swap is found by its signature among the tailer's trades (YOUR_TAIL_AT): without
-- this, every lookup scanned the tailer's whole history, several times per tail.
CREATE INDEX trades_wallet_tx ON trades (wallet, tx_hash);

-- The trigger from 0015 forgets only the stored exits a new trade could change; this keeps it to
-- those rows instead of every buy the wallet made in the token.
CREATE INDEX trades_known_exits ON trades (wallet, token_address, exit_at) WHERE side = 'buy' AND exit_known = 1;
