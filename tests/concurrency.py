import concurrent.futures
import pathlib
import sqlite3
import tempfile
import threading

root = pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    db = pathlib.Path(tmp) / 'test.sqlite'
    con = sqlite3.connect(db)
    for migration in sorted((root / 'migrations').glob('*.sql')):
        con.executescript(migration.read_text(encoding='utf-8'))
    assert con.execute('SELECT paused FROM demo_pause WHERE id=1').fetchone()[0] == 1
    assert con.execute("SELECT count(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'pause_%'").fetchone()[0] == 15
    con.execute('UPDATE demo_pause SET paused=0 WHERE id=1')
    con.execute("INSERT INTO schedule VALUES (1,'2030-01-01',600,1200)")
    con.commit()
    con.close()
    barrier = threading.Barrier(2)
    def book(item):
        connection = sqlite3.connect(db, timeout=10)
        connection.execute('PRAGMA foreign_keys = ON')
        barrier.wait()
        try:
            connection.execute('INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES (?,1,1,\'2030-01-01\',?,90,\'Вымышленное имя\')', item)
            connection.commit()
            return True
        except sqlite3.IntegrityError:
            connection.rollback()
            return False
        finally:
            connection.close()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(book, [('one', 600), ('two', 630)]))
    con = sqlite3.connect(db)
    assert sum(results) == 1, results
    assert con.execute('SELECT count(*) FROM bookings').fetchone()[0] == 1
    assert con.execute('SELECT count(*) FROM occupied').fetchone()[0] == 3
    con.close()
    print('PASS: одна запись сохранена, пересечение отклонено без частичных данных')
