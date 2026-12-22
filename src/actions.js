import { SERVICES } from './config.js';
import { when, timeLabel } from './time.js';
import * as db from './db.js';
import * as stripe from './stripe.js';
import { notify, buttons } from './whatsapp.js';

export const describe = (b) => `${SERVICES[b.service_id].name} on ${when(b.start_ms)}`;
export const manageButtons = (b) => [[`resched|${b.id}`, 'Reschedule'], [`cancel|${b.id}`, 'Cancel']];
export const payButtons = (b) => [
  [`pay|${b.id}`, 'Pay $10 deposit now'], [`salon|${b.id}`, 'Pay at salon'], [`no|${b.id}`, 'No thanks'],
];

export async function offerNext(env, freed, now) {
  const offer = await db.offerFreed(env.DB, freed, now);
  if (!offer) return;
  const until = timeLabel(offer.hold_expires_at);
  await notify(env, offer.phone, now, {
    body: `A spot opened up: ${describe(offer)}. It's yours until ${until}.`,
    btns: payButtons(offer),
    tpl: 'glow_waitlist_offer',
    params: [describe(offer), until],
  });
}

// Free a booking or hold, close its payment link, then pass the time down the waitlist.
export async function free(env, id, to, now) {
  const b = await db.release(env.DB, id, to, now);
  if (!b) return null;
  if (b.pay === 'deposit_pending') await stripe.expireCheckout(env, b.stripe_session_id);
  await offerNext(env, b, now);
  return b;
}

export async function sendConfirmation(env, id, now) {
  const b = await db.getBooking(env.DB, id);
  const paid = b.pay === 'deposit_paid' ? '$10 deposit received (test).' : 'Pay at the salon.';
  const ok = await buttons(env, b.phone, `✅ Booked: ${describe(b)}. ${paid}`, manageButtons(b));
  if (ok) await env.DB.prepare('UPDATE bookings SET confirm_sent_at = ? WHERE id = ?').bind(now, id).run();
  return ok;
}

export async function sweepHolds(env, now) {
  const { results } = await env.DB.prepare("SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at <= ?").bind(now).all();
  for (const { id } of results) await free(env, id, 'expired', now);
}
