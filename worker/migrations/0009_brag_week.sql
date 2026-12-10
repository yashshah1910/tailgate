-- One Share my week link per athlete, crew and week: sharing again updates it.
DELETE FROM brags WHERE rowid NOT IN (SELECT MAX(rowid) FROM brags GROUP BY crew_id, wallet, week_start);
CREATE UNIQUE INDEX brags_week ON brags (crew_id, wallet, week_start);
