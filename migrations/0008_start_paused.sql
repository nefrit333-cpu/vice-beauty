INSERT INTO demo_pause(id,paused) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET paused=1;
