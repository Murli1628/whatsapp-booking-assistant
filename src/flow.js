import { HOLD_MS, SALON, SERVICES } from './config.js';
import { dayLabel, local, timeLabel } from './time.js';
import { openDays } from './slots.js';
import * as db from './db.js';
import * as stripe from './stripe.js';
import * as wa from './whatsapp.js';
import { describe, free, offerNext, payButtons, sendConfirmation, sweepHolds } from './actions.js';

const PAGE = 9; // WhatsApp lists allow 10 rows; one is kept for "More" / waitlist.
const EXPIRED = 'That hold expired. Send "Hi" to start again.';

const welcome = (env, to) => wa.list(env, to,
  `Welcome to ${SALON}! 💇 (test bot, no real bookings)\nPick a service:`, 'Services',
  Object.entries(SERVICES).map(([id, s]) => [`svc|${id}`, s.name, `$${s.price} · ${s.min} min`]));

// ctx is a service id for a new booking, or "r.<bookingId>" when rescheduling.
async function context(env, from, ctx = '', now) {
  if (!ctx.startsWith('r.')) return Object.hasOwn(SERVICES, ctx) ? { serviceId: ctx } : null;
  const b = await db.getBooking(env.DB, ctx.slice(2));
  if (!b || b.phone !== from || b.status !== 'confirmed' || b.start_ms <= now) return null;
  return { serviceId: b.service_id, booking: b };
}

const showDays = (env, to, ctx, now) => wa.list(env, to, 'Which day?', 'Days',
  openDays(now).map((d) => [`day|${ctx}|${d}|0`, dayLabel(d)]));

async function showSlots(env, to, ctx, c, date, page, now) {
  const slots = await db.available(env.DB, date, c.serviceId, now, c.booking?.id);
  if (!slots.length) {
    if (c.booking) return wa.text(env, to, `No free times on ${dayLabel(date)}. Tap Reschedule again for another day.`);
    return wa.buttons(env, to, `${dayLabel(date)} is full. Join waitlist?`,
      [[`wait|${ctx}|${date}`, 'Join waitlist'], [`svc|${ctx}`, 'Another day']]);
  }
  const rows = slots.slice(page * PAGE, (page + 1) * PAGE).map((s) => [`slot|${ctx}|${s}`, timeLabel(s)]);
  if (slots.length > (page + 1) * PAGE) rows.push([`day|${ctx}|${date}|${page + 1}`, 'More times ➡']);
  else if (!c.booking) rows.push([`wait|${ctx}|${date}`, 'Join waitlist', 'If your time is taken']);
  return wa.list(env, to, `Free times on ${dayLabel(date)}:`, 'Times', rows);
}

async function pickSlot(env, from, name, ctx, c, start, now) {
  const date = local(start).date;
  if (!c.booking) {
    // One unpaid pick per person: picking again drops the previous one.
    const { results } = await env.DB.prepare("SELECT id FROM bookings WHERE phone = ? AND status = 'held' AND waitlist_id IS NULL").bind(from).all();
    for (const { id } of results) await free(env, id, 'cancelled', now);
  }
  if ((await db.available(env.DB, date, c.serviceId, now, c.booking?.id)).includes(start)) {
    if (c.booking) {
      const old = await db.move(env.DB, c.booking.id, start, now);
      if (old) {
        await sendConfirmation(env, c.booking.id, now);
        return offerNext(env, old, now);
      }
    } else {
      const held = await db.hold(env.DB, { phone: from, name, serviceId: c.serviceId, start }, now);
      if (held) return wa.buttons(env, from, `${describe(held)}. Held for 15 minutes.`, payButtons(held));
    }
  }
  if (c.booking) return wa.text(env, from, 'That time is not available. Your booking is unchanged.');
  return wa.buttons(env, from, 'That time was just taken. Join waitlist?',
    [[`wait|${ctx}|${date}`, 'Join waitlist'], [`day|${ctx}|${date}|0`, 'Other times']]);
}

async function payNow(env, from, b, now) {
  if (b.status !== 'held') return wa.text(env, from, b.status === 'confirmed' ? 'Already booked ✅' : EXPIRED);
  let url = b.checkout_url;
  if (!url) {
    const session = await stripe.createCheckout(env, b);
    url = session.url;
    await env.DB.prepare("UPDATE bookings SET pay = 'deposit_pending', stripe_session_id = ?, checkout_url = ?, hold_expires_at = ? WHERE id = ? AND status = 'held'")
      .bind(session.id, url, now + HOLD_MS, b.id).run();
  }
  return wa.text(env, from, `Pay your $10 test deposit within 15 min (card 4242 4242 4242 4242):\n${url}`);
}

export async function handle(env, { from, name, action }, now) {
  await sweepHolds(env, now);
  const [verb, a, b_, c_] = (action ?? '').split('|');

  if (verb === 'svc' && Object.hasOwn(SERVICES, a ?? '')) return showDays(env, from, a, now);

  if (verb === 'day' || verb === 'slot' || verb === 'wait') {
    const c = await context(env, from, a, now);
    if (!c) return welcome(env, from);
    if (verb === 'day' && openDays(now).includes(b_)) return showSlots(env, from, a, c, b_, Number(c_) || 0, now);
    if (verb === 'slot' && Number.isSafeInteger(Number(b_))) return pickSlot(env, from, name, a, c, Number(b_), now);
    if (verb === 'wait' && !c.booking && openDays(now).includes(b_)) {
      const added = await db.joinWaitlist(env.DB, { phone: from, name, serviceId: c.serviceId, date: b_ }, now);
      return wa.text(env, from, added ? `You're on the waitlist for ${dayLabel(b_)}. We'll message you if a spot opens.` : "You're already on that waitlist.");
    }
    return welcome(env, from);
  }

  if (['pay', 'salon', 'no', 'cancel', 'resched'].includes(verb)) {
    const b = await db.getBooking(env.DB, a ?? '');
    if (!b || b.phone !== from) return welcome(env, from);
    if (verb === 'pay') return payNow(env, from, b, now);
    if (verb === 'salon') {
      if (await db.confirm(env.DB, b.id, 'salon', now)) {
        if (b.pay === 'deposit_pending') await stripe.expireCheckout(env, b.stripe_session_id);
        return sendConfirmation(env, b.id, now);
      }
      return wa.text(env, from, b.status === 'confirmed' ? 'Already booked ✅' : EXPIRED);
    }
    if (b.status === 'cancelled' || b.status === 'expired') return wa.text(env, from, 'That booking is no longer active. Send "Hi" to book again.');
    if (verb === 'no') {
      // "No thanks" only drops an unpaid hold, never a confirmed booking.
      if (b.status !== 'held') return wa.text(env, from, 'Already booked ✅');
      await free(env, b.id, 'cancelled', now);
      return wa.text(env, from, 'No problem, released.');
    }
    if (b.start_ms <= now) return wa.text(env, from, 'That appointment has already started.');
    if (verb === 'resched') {
      return b.status === 'confirmed' ? showDays(env, from, `r.${b.id}`, now) : welcome(env, from);
    }
    await free(env, b.id, 'cancelled', now);
    return wa.text(env, from, `Cancelled: ${describe(b)}.${b.pay === 'deposit_paid' ? ' The salon will follow up about your deposit.' : ''}`);
  }

  return welcome(env, from);
}
