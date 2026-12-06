CREATE TRIGGER booking_creation_disabled
BEFORE INSERT ON bookings
BEGIN
  SELECT RAISE(ABORT, 'booking disabled');
END;
