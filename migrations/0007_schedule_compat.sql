CREATE TRIGGER schedule_close_after_delete AFTER DELETE ON schedule BEGIN
  INSERT OR IGNORE INTO schedule_closed(master_id,day) VALUES(OLD.master_id,OLD.day);
END;
CREATE TRIGGER schedule_open_after_insert AFTER INSERT ON schedule BEGIN
  DELETE FROM schedule_closed WHERE master_id=NEW.master_id AND day=NEW.day;
END;
CREATE TRIGGER schedule_open_after_update AFTER UPDATE ON schedule BEGIN
  DELETE FROM schedule_closed WHERE master_id=NEW.master_id AND day=NEW.day;
END;
