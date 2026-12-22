import { HOLD_MS, SERVICES } from './config.js';
import { local, toMs, addDays } from './time.js';
import { cells, freeSlots, openDays } from './slots.js';

const q = (db, sql, ...args) => db.prepare(sql).bind(...args);
export const getBooking = (db, id) => q(db, 'SELECT * FROM bookings WHERE id = ?', id).first();

export async function busyCells(db, date, now, ignoreBooking = '') {
  // Expired holds don't count, even if the cron has not swept them yet.
  const { results } = await q(db,
    `SELECT c.cell FROM slot_cells c JOIN bookings b ON b.id = c.booking_id
     WHERE c.cell >= ? AND c.cell < ? AND b.id != ? AND NOT (b.status = 'held' AND b.hold_expires_at <= ?)`,
    toMs(date, 0), toMs(addDays(date, 1), 0), ignoreBooking, now).all();
  return new Set(results.map((r) => r.cell));
}

export async function available(db, date, serviceId, now, ignoreBooking) {
  if (!openDays(now).includes(date)) return [];
  return freeSlots(date, serviceId, await busyCells(db, date, now, ignoreBooking), now);
}

const cellInserts = (db, id, start, end) =>
  cells(start, end).map((c) => q(db, 'INSERT INTO slot_cells (cell, booking_id) VALUES (?, ?)', c, id));

const isTaken = (e) => /UNIQUE|constraint/i.test(String(e?.message));

// Atomic: the batch is one transaction, so a clash on any cell rolls back the whole booking.
// Returns null when the time is taken. Sweep expired holds first.
export async function hold(db, { phone, name, serviceId, start, waitlistId = null }, now) {
  const id = crypto.randomUUID();
  const end = start + SERVICES[serviceId].min * 60_000;
  try {
    await db.batch([
      q(db, `INSERT INTO bookings (id, phone, name, service_id, start_ms, end_ms, status, hold_expires_at, waitlist_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'held', ?, ?, ?)`,
      id, phone, name ?? null, serviceId, start, end, now + HOLD_MS, waitlistId, now),
      ...cellInserts(db, id, start, end),
    ]);
  } catch (e) {
    if (isTaken(e)) return null;
    throw e;
  }
  return getBooking(db, id);
}

// held/confirmed -> cancelled or expired, freeing cells. Returns the booking only if this call did it.
export async function release(db, id, to, now) {
  const update = to === 'expired'
    ? q(db, "UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'held' AND hold_expires_at <= ?", id, now)
    : q(db, "UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status IN ('held','confirmed')", id);
  const [upd] = await db.batch([
    update,
    q(db, "DELETE FROM slot_cells WHERE booking_id = ? AND EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status IN ('cancelled','expired'))", id, id),
  ]);
  if (!upd.meta.changes) return null;
  const b = await getBooking(db, id);
  if (b.waitlist_id) {
    await q(db, "UPDATE waitlist SET status = 'passed' WHERE id = ? AND status = 'offered'", b.waitlist_id).run();
  }
  return b;
}

export const markWaitlistBooked = (db, bookingId) =>
  q(db, "UPDATE waitlist SET status = 'booked' WHERE id = (SELECT waitlist_id FROM bookings WHERE id = ?)", bookingId).run();

export async function confirm(db, id, pay, now) {
  const r = await q(db,
    "UPDATE bookings SET status = 'confirmed', pay = ?, hold_expires_at = NULL WHERE id = ? AND status = 'held' AND hold_expires_at > ?",
    pay, id, now).run();
  if (!r.meta.changes) return false;
  await markWaitlistBooked(db, id);
  return true;
}

// A payment that lands after the hold expired: take the time back if nobody else has it.
export async function revive(db, b) {
  try {
    await db.batch([
      q(db, "UPDATE bookings SET status = 'confirmed', pay = 'deposit_paid', hold_expires_at = NULL WHERE id = ? AND status IN ('held','expired')", b.id),
      q(db, 'DELETE FROM slot_cells WHERE booking_id = ?', b.id),
      ...cellInserts(db, b.id, b.start_ms, b.end_ms),
    ]);
  } catch (e) {
    if (isTaken(e)) return false;
    throw e;
  }
  await markWaitlistBooked(db, b.id);
  return true;
}

// Move a confirmed booking. On a clash nothing changes. Returns the old booking, or null.
export async function move(db, id, start, now) {
  const old = await getBooking(db, id);
  if (!old || old.status !== 'confirmed') return null;
  const end = start + (old.end_ms - old.start_ms);
  try {
    await db.batch([
      q(db, 'DELETE FROM slot_cells WHERE booking_id = ?', id),
      q(db, 'UPDATE bookings SET start_ms = ?, end_ms = ?, reminder_sent_at = NULL, created_at = ? WHERE id = ?', start, end, now, id),
      ...cellInserts(db, id, start, end),
    ]);
  } catch (e) {
    if (isTaken(e)) return null;
    throw e;
  }
  return old;
}

export const joinWaitlist = async (db, { phone, name, serviceId, date }, now) =>
  (await q(db, 'INSERT OR IGNORE INTO waitlist (phone, name, service_id, date, created_at) VALUES (?, ?, ?, ?, ?)',
    phone, name ?? null, serviceId, date, now).run()).meta.changes > 0;

// Give a freed interval to the first waiting person (oldest first) whose service fits.
export async function offerFreed(db, freed, now) {
  const date = local(freed.start_ms).date;
  const { results } = await q(db, "SELECT * FROM waitlist WHERE date = ? AND status = 'waiting' ORDER BY id", date).all();
  for (const w of results) {
    const length = SERVICES[w.service_id].min * 60_000;
    const fits = (await available(db, date, w.service_id, now))
      .filter((s) => s < freed.end_ms && s + length > freed.start_ms);
    if (!fits.length) continue;
    const claimed = await q(db, "UPDATE waitlist SET status = 'offered' WHERE id = ? AND status = 'waiting'", w.id).run();
    if (!claimed.meta.changes) continue;
    const start = fits.includes(freed.start_ms) ? freed.start_ms : fits[0];
    const booking = await hold(db, { phone: w.phone, name: w.name, serviceId: w.service_id, start, waitlistId: w.id }, now);
    if (booking) return booking;
    await q(db, "UPDATE waitlist SET status = 'waiting' WHERE id = ?", w.id).run();
  }
  return null;
}

// Claim an id once (webhook idempotency and once-a-day jobs).
export const claim = async (db, id, now) =>
  (await q(db, 'INSERT OR IGNORE INTO events (id, created_at) VALUES (?, ?)', id, now).run()).meta.changes > 0;
export const unclaim = (db, id) => q(db, 'DELETE FROM events WHERE id = ?', id).run();
