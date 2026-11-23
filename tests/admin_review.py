import concurrent.futures
import datetime
import hashlib
import json
import pathlib
import secrets
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request

base = 'http://127.0.0.1:8794'
db_path = pathlib.Path(sys.argv[1])
token = secrets.token_hex(32)
with sqlite3.connect(db_path) as db:
    db.execute('INSERT INTO admin_sessions VALUES(?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), '12345', int(time.time())+600))

def request(path, method='GET', data=None, auth=True, origin=base):
    headers = {'Content-Type':'application/json', 'Origin':origin, 'X-Vice-Action':'1'}
    if auth: headers['Cookie'] = 'vice_session='+token
    req = urllib.request.Request(base+path, data=json.dumps(data).encode() if data is not None else None, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as response: return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error: return error.code, json.loads(error.read() or b'{}')

day = (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))) + datetime.timedelta(days=10)).date().isoformat()
schedule = {'masterId':1,'date':day,'startMinute':600,'endMinute':1200}
for path, method, data in [('/api/admin/me','GET',None),('/api/admin/bookings','GET',None),('/api/admin/schedule','GET',None),('/api/admin/schedule','PUT',schedule),('/api/admin/schedule','DELETE',schedule),('/api/admin/bookings/00000000-0000-0000-0000-000000000000','DELETE',None),('/api/admin/logout','POST',None)]:
    assert request(path,method,data,False)[0] == 401, (path,method)
assert request('/api/admin/schedule','PUT',schedule,origin='https://evil.example')[0] == 403
assert request('/api/admin/schedule','PUT',schedule)[0] == 200
booking = {'serviceId':1,'masterId':1,'date':day,'time':'12:00','name':'Вымышленная Луна'}
status, created = request('/api/bookings','POST',booking,False)
assert status == 201, (status,created)
booking_id = created['id']
assert any(x['id'] == booking_id for x in request(f'/api/admin/bookings?date={day}&master=1')[1]['bookings'])
assert not any(x['id'] == booking_id for x in request(f'/api/admin/bookings?date={day}&master=2')[1]['bookings'])
assert request('/api/admin/bookings?date=2026-99-99')[0] == 400
assert request('/api/admin/schedule','PUT',{**schedule,'endMinute':1440})[0] == 200
assert any(x['master_id'] == 1 and x['day'] == day and x['end_minute'] == 1440 for x in request('/api/admin/schedule')[1]['schedule'])
assert request('/api/admin/schedule','PUT',{**schedule,'startMinute':900})[0] == 409
assert request('/api/admin/schedule','DELETE',schedule)[0] == 409
assert request('/api/admin/bookings/'+booking_id,'DELETE')[0] == 200
assert '12:00' in request(f'/api/availability?service=1&master=1&date={day}',auth=False)[1]['times']
assert request('/api/admin/schedule','PUT',schedule)[0] == 200
barrier = threading.Barrier(2)
def create():
    barrier.wait(); return request('/api/bookings','POST',booking,False)
def change():
    barrier.wait(); return request('/api/admin/schedule','PUT',{**schedule,'startMinute':900})
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    a, b = pool.submit(create), pool.submit(change)
    client, admin = a.result(), b.result()
assert (client[0] == 201 and admin[0] == 409) or (client[0] in (400,409) and admin[0] == 200), (client,admin)
with sqlite3.connect(db_path) as db:
    count = db.execute('SELECT COUNT(*) FROM bookings b JOIN schedule s ON s.master_id=b.master_id AND s.day=b.day WHERE b.day=? AND (b.start_minute<s.start_minute OR b.start_minute+b.duration>s.end_minute)',(day,)).fetchone()[0]
    assert count == 0
other = secrets.token_hex(32)
expired = secrets.token_hex(32)
with sqlite3.connect(db_path) as db:
    db.execute('INSERT INTO admin_sessions VALUES(?,?,?)', (hashlib.sha256(other.encode()).hexdigest(), '12345', int(time.time())+600))
    db.execute('INSERT INTO admin_sessions VALUES(?,?,?)', (hashlib.sha256(expired.encode()).hexdigest(), '12345', int(time.time())-1))
assert request('/api/admin/logout','POST')[0] == 204
with sqlite3.connect(db_path) as db:
    assert db.execute('SELECT COUNT(*) FROM admin_sessions WHERE token_hash=?',(hashlib.sha256(expired.encode()).hexdigest(),)).fetchone()[0] == 0
    assert db.execute('SELECT COUNT(*) FROM admin_sessions WHERE token_hash=?',(hashlib.sha256(other.encode()).hexdigest(),)).fetchone()[0] == 1
assert request('/api/admin/bookings')[0] == 401
print('PASS: authorization, filters, conflict, cancellation, availability, concurrent schedule change')
