-- Sign-in-with-Solana payloads, issued by the server and consumed once.
CREATE TABLE siws_nonces (
  nonce TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- One athlete per wallet. A Seeker Genesis Token mint can back at most one athlete,
-- which is what makes the Seeker League one-device-one-player.
CREATE TABLE athletes (
  wallet TEXT PRIMARY KEY,
  sgt_mint TEXT UNIQUE,
  skr_name TEXT,
  show_amounts INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  wallet TEXT NOT NULL REFERENCES athletes(wallet),
  expires_at INTEGER NOT NULL
);

CREATE TABLE crews (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE crew_members (
  crew_id TEXT NOT NULL REFERENCES crews(id),
  wallet TEXT NOT NULL,
  label TEXT,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (crew_id, wallet)
);
CREATE INDEX crew_members_wallet ON crew_members(wallet);

-- Trades as CoinGecko reports them, normalised to the non-quote token.
CREATE TABLE trades (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  block_ts INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  token_address TEXT NOT NULL,
  quote_address TEXT NOT NULL,
  token_amount REAL NOT NULL,
  price_usd REAL NOT NULL,
  volume_usd REAL NOT NULL,
  pool_dex TEXT,
  is_anomalous INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX trades_wallet_ts ON trades(wallet, block_ts DESC);
CREATE INDEX trades_token_ts ON trades(token_address, block_ts DESC);

CREATE TABLE wallet_sync (
  wallet TEXT PRIMARY KEY,
  synced_at INTEGER NOT NULL
);

CREATE TABLE tokens (
  address TEXT PRIMARY KEY,
  symbol TEXT,
  name TEXT,
  image_url TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE kudos (
  tx_signature TEXT PRIMARY KEY,
  from_wallet TEXT NOT NULL,
  to_wallet TEXT NOT NULL,
  trade_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX kudos_trade ON kudos(trade_id);

CREATE TABLE push_tokens (
  token TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
