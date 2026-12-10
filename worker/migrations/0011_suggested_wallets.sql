-- Wallets suggested as scouts in the last day: their cards stay open to anyone.
CREATE TABLE suggested_wallets (wallet TEXT PRIMARY KEY, seen_at INTEGER NOT NULL);
