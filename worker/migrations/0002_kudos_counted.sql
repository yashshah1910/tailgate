-- Only mainnet kudos that moved SKR to the trader count, once per giver and trade.
-- Devnet practice kudos are kept but never counted.
ALTER TABLE kudos ADD COLUMN counted INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX kudos_once ON kudos(from_wallet, trade_id) WHERE counted = 1;
CREATE INDEX kudos_from ON kudos(from_wallet, trade_id);
