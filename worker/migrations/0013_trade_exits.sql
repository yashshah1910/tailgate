-- A trader's trades in one token, by side and time: what the exit rule (half sold) sums over.
CREATE INDEX trades_wallet_token_side_ts ON trades (wallet, token_address, side, block_ts);
