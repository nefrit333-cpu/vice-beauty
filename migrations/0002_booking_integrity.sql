CREATE TRIGGER validate_booking BEFORE INSERT ON bookings BEGIN
  SELECT CASE WHEN NEW.start_minute % 30 != 0 OR NEW.duration != (SELECT duration FROM services WHERE id = NEW.service_id)
    OR NOT EXISTS (SELECT 1 FROM master_services WHERE master_id = NEW.master_id AND service_id = NEW.service_id)
    OR NOT EXISTS (SELECT 1 FROM schedule WHERE master_id = NEW.master_id AND day = NEW.day AND NEW.start_minute >= start_minute AND NEW.start_minute + NEW.duration <= end_minute)
    THEN RAISE(ABORT, 'invalid booking') END;
END;
CREATE TRIGGER reserve_booking AFTER INSERT ON bookings BEGIN
  INSERT INTO occupied(master_id,day,minute,booking_id)
    WITH RECURSIVE slots(minute) AS (SELECT NEW.start_minute UNION ALL SELECT minute + 30 FROM slots WHERE minute + 30 < NEW.start_minute + NEW.duration)
    SELECT NEW.master_id, NEW.day, minute, NEW.id FROM slots;
END;
