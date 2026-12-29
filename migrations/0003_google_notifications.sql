-- Outbox entries are written in the same transaction as confirmed/cancelled bookings.
CREATE TABLE IF NOT EXISTS google_notification_outbox (
 id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id TEXT NOT NULL REFERENCES appointments(id),
 event TEXT NOT NULL CHECK(event IN ('confirmed','cancelled')),
 recipient TEXT NOT NULL CHECK(recipient IN ('owner','client')),
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, delivered TEXT,
 UNIQUE(appointment_id,event,recipient)
);
CREATE INDEX IF NOT EXISTS google_outbox_pending ON google_notification_outbox(delivered,id);
CREATE TRIGGER IF NOT EXISTS google_booking_insert AFTER INSERT ON appointments
WHEN NEW.kind='booking' AND NEW.status='confirmed' AND NEW.source IN ('web','phone')
BEGIN
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) VALUES(NEW.id,'confirmed','owner');
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) SELECT NEW.id,'confirmed','client' WHERE NEW.email!='';
END;
CREATE TRIGGER IF NOT EXISTS google_booking_confirm AFTER UPDATE OF status ON appointments
WHEN NEW.kind='booking' AND OLD.status='pending' AND NEW.status='confirmed' AND NEW.source IN ('web','phone')
BEGIN
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) VALUES(NEW.id,'confirmed','owner');
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) SELECT NEW.id,'confirmed','client' WHERE NEW.email!='';
END;
CREATE TRIGGER IF NOT EXISTS google_booking_cancel AFTER UPDATE OF status ON appointments
WHEN NEW.kind='booking' AND OLD.status='confirmed' AND NEW.status='cancelled'
BEGIN
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) VALUES(NEW.id,'cancelled','owner');
 INSERT OR IGNORE INTO google_notification_outbox(appointment_id,event,recipient) SELECT NEW.id,'cancelled','client' WHERE NEW.email!='';
END;
