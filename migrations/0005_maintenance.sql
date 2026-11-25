CREATE TABLE schedule_closed (
  master_id INTEGER NOT NULL REFERENCES masters(id),
  day TEXT NOT NULL,
  PRIMARY KEY (master_id, day)
);

CREATE TABLE schedule_maintenance (
  master_id INTEGER PRIMARY KEY REFERENCES masters(id),
  through_day TEXT NOT NULL,
  start_minute INTEGER NOT NULL CHECK(start_minute >= 0 AND start_minute % 30 = 0),
  end_minute INTEGER NOT NULL CHECK(end_minute <= 1440 AND end_minute % 30 = 0 AND end_minute > start_minute)
);

CREATE INDEX bookings_maintenance_day ON bookings(day);
