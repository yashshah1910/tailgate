-- Tokens Pulse listed as trending, and when: a sheet opened from that list keeps working for a day
-- after the token drops out of the live top 20, instead of 404ing mid-purchase.
CREATE TABLE trending_seen (
  address TEXT PRIMARY KEY,
  seen_at INTEGER NOT NULL
);
