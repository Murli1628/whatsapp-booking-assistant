import * as db from './db.js';
import * as stripe from './stripe.js';
import { text } from './whatsapp.js';
import { describe, sendConfirmation } from './actions.js';

// Returns false to ask Stripe to retry.
export async function paymentCompleted(env, session, now) {
  if (session.payment_status !== 'paid') return true;
  let b = await db.getBooking(env.DB, session.metadata?.booking_id ?? '');
  if (!b) return true;

  if (b.paid_session_id !== session.id) {
    let kept = false;
    if (!b.paid_session_id) {
      if (await db.confirm(env.DB, b.id, 'deposit_paid', now)) kept = true;
      else if (b.status === 'confirmed') {
        await env.DB.prepare("UPDATE bookings SET pay = 'deposit_paid' WHERE id = ?").bind(b.id).run();
        kept = true;
      } else if (b.status !== 'cancelled') kept = await db.revive(env.DB, b);
    }
    if (!kept) {
      await stripe.refund(env, session);
      await text(env, b.phone, `Your payment for ${describe(b)} arrived too late or twice, so it was refunded (test). Send "Hi" to rebook.`);
      return true;
    }
    await env.DB.prepare('UPDATE bookings SET paid_session_id = ?, confirm_sent_at = NULL WHERE id = ?').bind(session.id, b.id).run();
    b = await db.getBooking(env.DB, b.id);
  }
  if (b.status !== 'confirmed' || b.confirm_sent_at) return true;
  return sendConfirmation(env, b.id, now);
}
