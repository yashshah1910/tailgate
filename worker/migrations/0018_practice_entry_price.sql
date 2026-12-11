-- A practice tail's entry: CoinGecko's price when you practised, not the trader's. A copy can only
-- buy at the price of the moment, so a buy already up 25% doesn't hand you their 25% for free.
-- Null for older rows (and when CoinGecko had no price): those fall back to the trader's price.
ALTER TABLE practice_tails ADD COLUMN price_usd REAL;
