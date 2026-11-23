import concurrent.futures
import datetime
import hashlib
import json
import pathlib
import secrets
import sqlite3
import sys
import time
import urllib.error
import urllib.request

base = 'http://127.0.0.1:8793'
db_path = pathlib.Path(sys.argv[1])
token = secrets.token_hex(32)
with sqlite3.connect(db_path) as db:
    db.execute('INSERT INTO admin_sessions VALUES(?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), '12345', int(time.time())+600))

def request(path, method='GET', data=None, auth=True, origin=base):
    headers = {'Content-Type':'application/json', 'Origin':origin, 'X-Vice-Action':'1'}
    if auth:
        headers['Cookie'] = 'vice_session='+token
    req = urllib.request.Request(base+path, data=json.dumps(data).encode() if data is not None else None, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as response:
            return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b'{}')

day = (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))) + datetime.timedelta(days=7)).date().isoformat()
booking = {'serviceId':1,'masterId':1,'date':day,'time':'12:00','name':'Вымышленная Луна'}
schedule = {'masterId':1,'date':day,'startMinute':600,'endMinute':1200}
for path, method, body in [('/api/admin/bookings','GET',None),('/api/admin/schedule','GET',None),('/api/admin/schedule','PUT',schedule),('/api/admin/schedule','DELETE',schedule),('/api/admin/bookings/00000000-0000-0000-0000-000000000000','DELETE',None),('/api/admin/logout','POST',None)]:
    assert request(path,method,body,False)[0] == 401, (path,method)
assert request('/api/admin/schedule','PUT',schedule,origin='https://evil.example')[0] == 403
assert request('/api/admin/schedule','PUT',schedule)[0] == 200
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    results = list(pool.map(lambda _: request('/api/bookings','POST',booking,False), range(2)))
assert sorted(result[0] for result in results) == [201,409], results
booking_id = next(result[1]['id'] for result in results if result[0] == 201)
assert any(row['id'] == booking_id for row in request('/api/admin/bookings')[1]['bookings'])
assert request('/api/admin/schedule','PUT',{**schedule,'startMinute':900})[0] == 409
assert request('/api/admin/schedule','DELETE',schedule)[0] == 409
assert request('/api/admin/bookings/'+booking_id,'DELETE')[0] == 200
assert '12:00' in request(f'/api/availability?service=1&master=1&date={day}',auth=False)[1]['times']
assert request('/api/admin/schedule','DELETE',schedule)[0] == 200
assert request('/api/admin/logout','POST')[0] == 204
assert request('/api/admin/bookings')[0] == 401
print('PASS: доступ, расписание, конкуренция, отмена, освобождение времени и выход')
