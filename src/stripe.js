import { CURRENCY, DEPOSIT_CENTS, SALON, SERVICES } from './config.js';
import { when } from './time.js';

async function call(env, path, params, idempotencyKey) {
  if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? '')) throw new Error('Refusing to run without a Stripe TEST key');
  const res = await env.fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
    },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) throw new Error(`Stripe ${path} failed: ${res.status}`);
  return res.json();
}

export const createCheckout = (env, b) => call(env, 'checkout/sessions', {
  mode: 'payment',
  'payment_method_types[0]': 'card',
  'line_items[0][quantity]': '1',
  'line_items[0][price_data][currency]': CURRENCY,
  'line_items[0][price_data][unit_amount]': String(DEPOSIT_CENTS),
  'line_items[0][price_data][product_data][name]': `${SALON} deposit: ${SERVICES[b.service_id].name}, ${when(b.start_ms)}`,
  'metadata[booking_id]': b.id,
  success_url: `${env.BASE_URL}/paid`,
  cancel_url: `${env.BASE_URL}/paid?cancelled=1`,
});

// Stripe's own minimum expiry is 30 min, so close the link ourselves when a 15-min hold ends.
export async function expireCheckout(env, sessionId) {
  if (!sessionId) return;
  try { await call(env, `checkout/sessions/${sessionId}/expire`, {}); } catch (e) { console.log(e.message); }
}

export const refund = (env, session) =>
  call(env, 'refunds', { payment_intent: session.payment_intent }, `refund-${session.id}`);
