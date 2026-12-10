-- Verified athletes can leave the public Seeker League (and Pulse) and stay private to their crews.
ALTER TABLE athletes ADD COLUMN in_seeker_league INTEGER NOT NULL DEFAULT 1;
