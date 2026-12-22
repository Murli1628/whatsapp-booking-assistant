import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './helpers.js';
import { toMs } from '../src/time.js';

const A = '15550000001';

test('Hi shows the service list', async () => {
  const w = world();
  await w.tap(A);
  assert.equal(w.last(A).interactive.action.sections[0].rows.length, 5);
});

test('bad signatures are rejected with no side effects', async () => {
  const w = world();
  assert.equal((await w.tap(A, null, { secret: 'wrong' })).status, 401);
  assert.equal((await w.stripeEvent('x', 'cs', { secret: 'wrong' })).status, 400);
  assert.equal((await w.stripeEvent('x', 'cs', { t: Math.floor(w.now / 1000) - 3600 })).status, 400);
  assert.equal(w.sent.length, 0);
  assert.equal((await w.rows('SELECT * FROM events')).length, 0);
});

test('duplicate Meta delivery is processed once', async () => {
  const w = world();
  await w.tap(A, null, { id: 'wamid.same' });
  await w.tap(A, null, { id: 'wamid.same' });
  assert.equal(w.sent.length, 1);
});

test('admin page needs the password and escapes names', async () => {
  const w = world();
  await w.env.DB.prepare("INSERT INTO waitlist (phone,name,service_id,date,created_at) VALUES ('1','<script>','cut','2026-12-23',1)").run();
  assert.equal((await w.request('/admin')).status, 401);
  const ok = await w.request('/admin', { headers: { Authorization: `Basic ${btoa('owner:pw')}` } });
  const html = await ok.text();
  assert.equal(ok.status, 200);
  assert.ok(!html.includes('<script>'));
});

test('reminder sent once, 24h before; template outside the 24h window', async () => {
  const w = world();
  const start = toMs('2026-12-24', 12);
  await w.tap(A, `slot|cut|${start}`);
  const [b] = await w.rows('SELECT id FROM bookings');
  await w.tap(A, `salon|${b.id}`);
  w.sent.length = 0;
  w.now = start - 25 * 3600_000;
  await w.cron();
  assert.equal(w.sent.length, 0);
  w.now = start - 23.9 * 3600_000;
  await w.cron();
  await w.cron();
  assert.equal(w.to(A).length, 1);
  assert.equal(w.last(A).template.name, 'glow_reminder');
});

test('owner summary goes once at 8am Toronto', async () => {
  const w = world();
  w.now = toMs('2026-12-23', 7, 59);
  await w.cron();
  assert.equal(w.sent.length, 0);
  w.now = toMs('2026-12-23', 8);
  await w.cron();
  await w.cron();
  assert.equal(w.to('15550009999').length, 1);
});

test('privacy and deletion pages are public', async () => {
  const w = world();
  for (const path of ['/privacy', '/data-deletion']) {
    const res = await w.request(path);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /mailto:/);
  }
});

test('event ids are purged after 30 days', async () => {
  const w = world();
  await w.tap(A);
  w.now += 29 * 86400000;
  await w.cron();
  assert.equal((await w.rows("SELECT * FROM events WHERE id LIKE 'wa:%'")).length, 1);
  w.now += 2 * 86400000;
  await w.cron();
  assert.equal((await w.rows("SELECT * FROM events WHERE id LIKE 'wa:%'")).length, 0);
});

test('admin page lists today first and hides cancelled bookings in a fold', async () => {
  const w = world(); // Tue Dec 22, 9am
  for (const [phone, start] of [['111', toMs('2026-12-23', 10)], ['222', toMs('2026-12-22', 15)], ['333', toMs('2026-12-22', 11)]]) {
    await w.tap(phone, `slot|cut|${start}`);
  }
  const [{ id }] = await w.rows("SELECT id FROM bookings WHERE phone = '333'");
  await w.tap('333', `cancel|${id}`);
  const res = await w.request('/admin', { headers: { Authorization: `Basic ${btoa('o:pw')}` } });
  const html = await res.text();
  const at = (s) => html.indexOf(s);
  assert.ok(at('+222') > at('Today ·') && at('+222') < at('<h2>Upcoming'));
  assert.ok(at('+111') > at('<h2>Upcoming') && at('+111') < at('<h2>Waitlist'));
  assert.ok(at('+333') > at('<details>'));
});
