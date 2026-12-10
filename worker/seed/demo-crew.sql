-- A read-only demo crew of active public Solana wallets, so judges and new users see real,
-- live trades before their friends join. Wallets are labelled as demo wallets everywhere in the app.
-- Apply with: npx wrangler d1 execute tailgate --remote --file seed/demo-crew.sql
INSERT OR IGNORE INTO crews (id, name, invite_code, created_by, is_demo, created_at)
VALUES ('demo', 'Open Market', 'DEMO00', 'tailgate', 1, unixepoch() * 1000);

INSERT OR IGNORE INTO crew_members (crew_id, wallet, label, joined_at) VALUES
  ('demo', 'C7jCtYQvFqUVv7SsgRbAUht36dyjzCycRK5RT9dZvBBM', 'The Closer', unixepoch() * 1000),
  ('demo', '4UfuApziVPhzsSfFB3PC8NJsHcnqKJ6ymc1gaVxM8E9S', 'Sixth Man', unixepoch() * 1000),
  ('demo', 'FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc', 'Night Shift', unixepoch() * 1000),
  ('demo', 'FcELSqYLPzKymJxdTJvPM91pZ2o1H4rQV14hYdhCNxeo', 'Fast Break', unixepoch() * 1000),
  ('demo', '2hTjMzPitYFUcnJLheY62JMrPUVQqvJKgDk47VQ1oJSz', 'Overtime', unixepoch() * 1000),
  ('demo', '92HedMSGyfSjxMitZw4K5KDwHTadPbpTjVzjyEFfxLj3', 'Long Shot', unixepoch() * 1000);

-- Nicknames, not identities: these are public wallets of strangers. Rename existing rows too.
UPDATE crew_members SET label = 'The Closer' WHERE crew_id = 'demo' AND wallet = 'C7jCtYQvFqUVv7SsgRbAUht36dyjzCycRK5RT9dZvBBM';
UPDATE crew_members SET label = 'Sixth Man' WHERE crew_id = 'demo' AND wallet = '4UfuApziVPhzsSfFB3PC8NJsHcnqKJ6ymc1gaVxM8E9S';
UPDATE crew_members SET label = 'Night Shift' WHERE crew_id = 'demo' AND wallet = 'FUjVQNbNQ88GLm7LXq6aJXtJr2McjgN8JWdobzK77Swc';
UPDATE crew_members SET label = 'Fast Break' WHERE crew_id = 'demo' AND wallet = 'FcELSqYLPzKymJxdTJvPM91pZ2o1H4rQV14hYdhCNxeo';
UPDATE crew_members SET label = 'Overtime' WHERE crew_id = 'demo' AND wallet = '2hTjMzPitYFUcnJLheY62JMrPUVQqvJKgDk47VQ1oJSz';
UPDATE crew_members SET label = 'Long Shot' WHERE crew_id = 'demo' AND wallet = '92HedMSGyfSjxMitZw4K5KDwHTadPbpTjVzjyEFfxLj3';
