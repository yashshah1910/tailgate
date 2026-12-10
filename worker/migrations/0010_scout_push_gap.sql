-- When this device last got a scout push: at most one every 15 minutes.
ALTER TABLE push_tokens ADD COLUMN scout_pushed_at INTEGER NOT NULL DEFAULT 0;
