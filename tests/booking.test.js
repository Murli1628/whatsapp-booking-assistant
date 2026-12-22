import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './helpers.js';
import * as db from '../src/db.js';
import { toMs } from '../src/time.js';
import { HOLD_MS } from '../src/config.js';

const day = '2026-12-23';
const at = (h, m = 0) => toMs(day, h, m);
const A = '15550000001', B = '15550000002', C = '15550000003';
const slot = (h, m = 0, svc = 'cut') => `slot|${svc}|${at(h, m)}`;
const bookingOf = async (w, phone) => (await w.rows(`SELECT * FROM bookings WHERE phone='${phone}' ORDER BY rowid DESC`))[0];
const active = (w) => w.rows("SELECT * FROM bookings WHERE status IN ('held','confirmed')");

async function book(w, phone, h = 12) {
  await w.tap(phone, slot(h));
  const b = await bookingOf(w, phone);
  await w.tap(phone, `salon|${b.id}`);
  return bookingOf(w, phone);
}

test('database refuses overlapping bookings', async () => {
  const w = world();
  const results = await Promise.all([A, B].map((phone) => db.hold(w.env.DB, { phone, serviceId: 'cut', start: at(12) }, w.now)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await db.hold(w.env.DB, { phone: C, serviceId: 'color', start: at(11) }, w.now), null);
  assert.equal((await w.rows('SELECT * FROM bookings')).length, 1);
  assert.equal((await w.rows('SELECT * FROM slot_cells')).length, 3); // failed attempts left nothing
});

test('second customer tapping a taken slot is offered the waitlist', async () => {
  const w = world();
  await book(w, A);
  await w.tap(B, slot(12));
  assert.match(w.last(B).interactive.body.text, /waitlist/i);
  assert.equal((await active(w)).length, 1);
});

test('reschedule onto a taken time changes nothing; free time moves it', async () => {
  const w = world();
  const a = await book(w, A, 12);
  await book(w, B, 14);
  await w.tap(A, `slot|r.${a.id}|${at(14)}`);
  assert.equal((await bookingOf(w, A)).start_ms, at(12));
  await w.tap(A, `slot|r.${a.id}|${at(12, 30)}`); // overlaps only itself
  assert.equal((await bookingOf(w, A)).start_ms, at(12, 30));
  assert.equal((await w.rows(`SELECT * FROM slot_cells WHERE booking_id='${a.id}'`)).length, 3);
});

test('unpaid hold expires after 15 minutes, frees the slot and closes the link', async () => {
  const w = world();
  await w.tap(A, slot(12));
  const a = await bookingOf(w, A);
  await w.tap(A, `pay|${a.id}`);
  assert.match(w.last(A).text.body, /checkout\.stripe\.test/);
  w.now += HOLD_MS - 1;
  await w.cron();
  assert.equal((await bookingOf(w, A)).status, 'held');
  w.now += 1;
  await w.cron();
  assert.equal((await bookingOf(w, A)).status, 'expired');
  assert.ok(w.stripeCalls.some((p) => p.endsWith('/expire')));
  assert.ok((await db.available(w.env.DB, day, 'cut', w.now)).includes(at(12)));
});

test('paid webhook confirms once, even when replayed', async () => {
  const w = world();
  await w.tap(A, slot(12));
  const a = await bookingOf(w, A);
  await w.tap(A, `pay|${a.id}`);
  const session = (await bookingOf(w, A)).stripe_session_id;
  w.sent.length = 0;
  await w.stripeEvent(a.id, session, { id: 'evt_1' });
  await w.stripeEvent(a.id, session, { id: 'evt_1' });
  await w.stripeEvent(a.id, session, { id: 'evt_2' });
  assert.equal((await bookingOf(w, A)).pay, 'deposit_paid');
  assert.equal(w.to(A).length, 1);
  assert.ok(!w.stripeCalls.includes('refunds'));
});

test('failed confirmation send is retried by Stripe', async () => {
  const w = world();
  await w.tap(A, slot(12));
  const a = await bookingOf(w, A);
  await w.tap(A, `pay|${a.id}`);
  w.failSends = true;
  assert.equal((await w.stripeEvent(a.id, 'cs_x', { id: 'evt_1' })).status, 500);
  w.failSends = false;
  w.sent.length = 0;
  assert.equal((await w.stripeEvent(a.id, 'cs_x', { id: 'evt_1' })).status, 200);
  assert.equal(w.to(A).length, 1);
});

test('late payment: kept if the time is still free, refunded if not', async () => {
  for (const taken of [false, true]) {
    const w = world();
    await w.tap(A, slot(12));
    const a = await bookingOf(w, A);
    await w.tap(A, `pay|${a.id}`);
    w.now += HOLD_MS + 1;
    await w.cron();
    if (taken) await book(w, B);
    await w.stripeEvent(a.id, 'cs_late');
    assert.equal((await bookingOf(w, A)).status, taken ? 'expired' : 'confirmed');
    assert.equal(w.stripeCalls.includes('refunds'), taken);
    assert.equal((await active(w)).length, 1);
  }
});

test('waitlist is offered in join order, moving on when a hold lapses or is declined', async () => {
  const w = world();
  const owner = await book(w, '15550000000', 12);
  for (const p of [A, B, C]) await w.tap(p, `wait|cut|${day}`);
  await w.tap(owner.phone, `cancel|${owner.id}`);

  assert.equal((await bookingOf(w, A)).start_ms, at(12));
  assert.equal(await bookingOf(w, B), undefined);
  w.now += HOLD_MS + 1;
  await w.cron();

  const b = await bookingOf(w, B);
  assert.equal(b.status, 'held');
  await w.tap(B, `no|${b.id}`);

  const c = await bookingOf(w, C);
  await w.tap(C, `salon|${c.id}`);
  assert.deepEqual((await w.rows('SELECT status FROM waitlist ORDER BY id')).map((r) => r.status), ['passed', 'passed', 'booked']);
});

test('waitlisted person whose service does not fit is skipped, not dropped', async () => {
  const w = world();
  const take = async (phone, serviceId, start) => {
    const b = await db.hold(w.env.DB, { phone, serviceId, start }, w.now);
    await db.confirm(w.env.DB, b.id, 'salon', w.now);
    return b;
  };
  await take('90', 'cut', at(11));
  const mid = await take('91', 'cut', at(12));
  await take('92', 'cut', at(13));
  await w.tap(A, `wait|color|${day}`); // 90 min cannot fit around 12:00
  await w.tap(B, `wait|cut|${day}`);
  await w.tap('91', `cancel|${mid.id}`);
  assert.equal((await bookingOf(w, B)).start_ms, at(12));
  assert.equal((await w.rows(`SELECT status FROM waitlist WHERE phone='${A}'`))[0].status, 'waiting');
});

test('one customer cannot touch another customer\'s booking', async () => {
  const w = world();
  const a = await book(w, A);
  await w.tap(B, `cancel|${a.id}`);
  await w.tap(B, `slot|r.${a.id}|${at(15)}`);
  const after = await bookingOf(w, A);
  assert.equal(after.status, 'confirmed');
  assert.equal(after.start_ms, at(12));
});
