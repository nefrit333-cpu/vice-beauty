import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function verifyPause(rows, expectedSql, phase) {
  const normalize = sql => sql.replace(/^CREATE TRIGGER\s+IF NOT EXISTS\s+/i, 'CREATE TRIGGER ').trim().replace(/;$/, '');
  const expected = expectedSql.split(/\r?\n/).filter(line => /^CREATE TRIGGER /i.test(line));
  const actual = new Map(rows.filter(row => row.kind === 'trigger').map(row => [row.name, row.sql]));
  const errors = [];
  const required = ['bookings','occupied','schedule',...(phase === 'full' ? ['schedule_closed','schedule_maintenance'] : [])].flatMap(table => ['insert','update','delete'].map(operation => `pause_${table}_${operation}`));
  if (!['pre','full'].includes(phase)) errors.push('Не указан этап проверки');
  const names = expected.map(sql => sql.match(/^CREATE TRIGGER(?: IF NOT EXISTS)? (\w+)/i)?.[1]);
  if (names.length !== required.length || new Set(names).size !== required.length || required.some(name => !names.includes(name))) errors.push('Неполный или некорректный список ожидаемых триггеров');
  for (const sql of expected) {
    const name = sql.match(/^CREATE TRIGGER(?: IF NOT EXISTS)? (\w+)/i)[1];
    if (!actual.has(name)) errors.push(`Нет триггера ${name}`);
    else if (normalize(actual.get(name)) !== normalize(sql)) errors.push(`Отличается триггер ${name}`);
  }
  const flags = rows.filter(row => row.kind === 'flag');
  if (flags.length !== 1 || String(flags[0].value) !== '1') errors.push('Пауза не включена');
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [phase, input] = process.argv.slice(2);
  if (!['pre', 'full'].includes(phase) || !input) throw new Error('Укажите этап pre или full и файл JSON с результатом проверки D1.');
  const [raw, expected] = await Promise.all([
    readFile(input, 'utf8'),
    readFile(new URL(phase === 'pre' ? './pause-before-0005.sql' : '../migrations/0006_pause.sql', import.meta.url), 'utf8')
  ]);
  const result = JSON.parse(raw);
  const rows = result.flatMap(item => item.results || []);
  const errors = verifyPause(rows, expected, phase);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('Флаг и определения триггеров соответствуют ожидаемым.');
}
