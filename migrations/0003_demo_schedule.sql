WITH RECURSIVE days(day, n) AS (SELECT date('now','+3 hours'), 0 UNION ALL SELECT date(day,'+1 day'), n+1 FROM days WHERE n < 60)
INSERT INTO schedule(master_id, day, start_minute, end_minute)
SELECT masters.id, days.day, 600, 1200 FROM masters CROSS JOIN days;
