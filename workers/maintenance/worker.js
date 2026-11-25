export function moscowDay(timestamp) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(timestamp));
}

export async function maintain(db, timestamp) {
  const day = moscowDay(timestamp);
  return db.batch([
    db.prepare(`DELETE FROM bookings WHERE id IN (SELECT id FROM bookings WHERE day <= date(?, '-30 days') ORDER BY day, id LIMIT 200)`).bind(day),
    db.prepare(`WITH RECURSIVE days(master_id, day, end_day, start_minute, end_minute) AS (
      SELECT master_id, date(through_day, '+1 day'), date(?, '+60 days'), start_minute, end_minute
      FROM schedule_maintenance WHERE through_day < date(?, '+60 days')
      UNION ALL SELECT master_id, date(day, '+1 day'), end_day, start_minute, end_minute FROM days WHERE day < end_day
    ) INSERT OR IGNORE INTO schedule(master_id, day, start_minute, end_minute)
      SELECT master_id, day, start_minute, end_minute FROM days
      WHERE NOT EXISTS (SELECT 1 FROM schedule_closed c WHERE c.master_id=days.master_id AND c.day=days.day)`).bind(day, day),
    db.prepare(`UPDATE schedule_maintenance SET through_day=date(?, '+60 days') WHERE through_day < date(?, '+60 days')`).bind(day, day)
  ]);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(maintain(env.DB, event.scheduledTime));
  }
};
