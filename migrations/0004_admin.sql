CREATE TABLE admin_sessions (token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);
CREATE TRIGGER protect_schedule_update BEFORE UPDATE ON schedule BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM bookings WHERE master_id=OLD.master_id AND day=OLD.day AND (NEW.master_id != OLD.master_id OR NEW.day != OLD.day OR start_minute < NEW.start_minute OR start_minute + duration > NEW.end_minute)) THEN RAISE(ABORT, 'schedule has bookings') END;
END;
CREATE TRIGGER protect_schedule_delete BEFORE DELETE ON schedule BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM bookings WHERE master_id=OLD.master_id AND day=OLD.day) THEN RAISE(ABORT, 'schedule has bookings') END;
END;
