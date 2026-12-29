CREATE TABLE IF NOT EXISTS appointments (
 id TEXT PRIMARY KEY, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('booking','block')),
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','cancelled','blocked')),
 source TEXT NOT NULL CHECK(source IN ('web','phone','admin')),
 name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
 service TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(start>=0 AND end<=1440 AND start<end)
);
CREATE INDEX IF NOT EXISTS appointments_day_idx ON appointments(day,status,start,end);
CREATE TRIGGER IF NOT EXISTS appointments_no_overlap_insert BEFORE INSERT ON appointments
WHEN NEW.status!='cancelled' AND EXISTS (SELECT 1 FROM appointments WHERE day=NEW.day AND status!='cancelled' AND start<NEW.end AND end>NEW.start)
BEGIN SELECT RAISE(ABORT,'SLOT_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS appointments_no_overlap_update BEFORE UPDATE ON appointments
WHEN NEW.status!='cancelled' AND EXISTS (SELECT 1 FROM appointments WHERE id!=NEW.id AND day=NEW.day AND status!='cancelled' AND start<NEW.end AND end>NEW.start)
BEGIN SELECT RAISE(ABORT,'SLOT_CONFLICT'); END;
