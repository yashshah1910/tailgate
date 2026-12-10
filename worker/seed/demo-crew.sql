-- A read-only demo crew of active public Solana wallets, so judges and new users see real,
-- live trades before their friends join. Wallets are labelled as demo wallets everywhere in the app.
-- Apply with: npx wrangler d1 execute tailgate --remote --file seed/demo-crew.sql
INSERT OR IGNORE INTO crews (id, name, invite_code, created_by, is_demo, created_at)
VALUES ('demo', 'Open Market', 'DEMO00', 'tailgate', 1, unixepoch() * 1000);

INSERT OR IGNORE INTO crew_members (crew_id, wallet, label, joined_at) VALUES
  ('demo', 'C7jCtYQvFqUVv7SsgRbAUht36dyjzCycRK5RT9dZvBBM', 'Demo trader A', unixepoch() * 1000),
  ('demo', '4UfuApziVPhzsSfFB3PC8NJsHcnqKJ6ymc1gaVxM8E9S', 'Demo trader B', unixepoch() * 1000),
  ('demo', 'FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc', 'Demo trader C', unixepoch() * 1000),
  ('demo', 'FcELSqYLPzKymJxdTJvPM91pZ2o1H4rQV14hYdhCNxeo', 'Demo trader D', unixepoch() * 1000),
  ('demo', '2hTjMzPitYFUcnJLheY62JMrPUVQqvJKgDk47VQ1oJSz', 'Demo trader E', unixepoch() * 1000),
  ('demo', '92HedMSGyfSjxMitZw4K5KDwHTadPbpTjVzjyEFfxLj3', 'Demo trader F', unixepoch() * 1000);
