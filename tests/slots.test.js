import test from 'node:test';
import assert from 'node:assert/strict';
import { freeSlots, openDays, cells } from '../src/slots.js';
import { toMs, local } from '../src/time.js';

const day = '2026-12-22';

test('slots fit opening hours and service length', () => {
  const s = freeSlots(day, 'color', new Set(), 0);
  assert.equal(s[0], toMs(day, 10));
  assert.equal(s.at(-1), toMs(day, 17, 30)); // 90 min must end by 19:00
});

test('booked time is removed, including partial overlaps', () => {
  const busy = new Set(cells(toMs(day, 12), toMs(day, 12, 45)));
  const s = freeSlots(day, 'facial', busy, 0);
  for (const [h, m] of [[11, 30], [12, 0], [12, 30]]) assert.ok(!s.includes(toMs(day, h, m)));
  assert.ok(s.includes(toMs(day, 11)));
  assert.ok(s.includes(toMs(day, 13)));
});

test('past times and closed days are excluded', () => {
  assert.equal(freeSlots(day, 'cut', new Set(), toMs(day, 15))[0], toMs(day, 15, 30));
  assert.deepEqual(freeSlots('2026-12-20', 'cut', new Set(), 0), []); // Sunday
});

test('holidays have no slots and are not listed', () => {
  for (const d of ['2026-12-25', '2026-12-26', '2027-01-01']) assert.deepEqual(freeSlots(d, 'cut', new Set(), 0), []);
  assert.ok(!openDays(toMs('2026-12-29', 9)).includes('2027-01-01'));
});

test('next 7 days, open days only, Toronto dates', () => {
  // 02:00 UTC on the 23rd is still the 22nd in Toronto
  const days = openDays(Date.parse('2026-12-23T02:00:00Z'));
  assert.equal(days[0], '2026-12-22');
  assert.deepEqual(days, ['2026-12-22', '2026-12-23', '2026-12-24']); // 25, 26 holidays; 27, 28 closed
});

test('Toronto time is right on both sides of DST', () => {
  assert.equal(new Date(toMs('2026-12-22', 10)).toISOString(), '2026-12-22T15:00:00.000Z');
  assert.equal(new Date(toMs('2027-07-06', 10)).toISOString(), '2027-07-06T14:00:00.000Z');
  assert.equal(local(toMs('2027-03-14', 9)).hour, 9);
});
