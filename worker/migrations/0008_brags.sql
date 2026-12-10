-- "Share my week": a snapshot of one athlete's own standing that they chose to share, shown on
-- their crew's invite page and its link preview. Only the athlete can make one of themselves, so
-- nobody can craft a link that shows someone else's week.
CREATE TABLE brags (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL,
  wallet TEXT NOT NULL,
  name TEXT NOT NULL,
  roi_pct REAL NOT NULL,
  rank INTEGER,
  of_n INTEGER NOT NULL,
  best_symbol TEXT,
  best_pct REAL,
  week_start INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
