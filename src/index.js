import { verifyMeta, verifyStripe, safeEqual } from './crypto.js';
import { claim, unclaim } from './db.js';
import { handle } from './flow.js';
import { paymentCompleted } from './payments.js';
import { runCron } from './jobs.js';
import { admin } from './admin.js';
import { privacy, dataDeletion } from './legal.js';
import { BANNER } from './config.js';

const withFetch = (env, extra) => ({ ...env, fetch: env.fetch ?? ((...a) => fetch(...a)), ...extra });

// Process an event once. On failure the claim is dropped so the sender's retry works.
async function once(env, id, now, work) {
  if (!(await claim(env.DB, id, now))) return true;
  try {
    const ok = (await work()) !== false;
    if (!ok) await unclaim(env.DB, id);
    return ok;
  } catch (e) {
    await unclaim(env.DB, id);
    throw e;
  }
}

async function whatsappWebhook(request, env, now) {
  const raw = await request.text();
  if (!(await verifyMeta(raw, request.headers.get('X-Hub-Signature-256'), env.WHATSAPP_APP_SECRET))) {
    console.log('wa webhook: BAD SIGNATURE (check WHATSAPP_APP_SECRET)');
    return new Response('bad signature', { status: 401 });
  }
  for (const entry of JSON.parse(raw).entry ?? []) {
    for (const { field, value } of entry.changes ?? []) {
      // Diagnostics only: no message text or phone numbers.
      console.log('wa webhook:', JSON.stringify({
        waba: entry.id, field, phoneNumberId: value?.metadata?.phone_number_id,
        ours: value?.metadata?.phone_number_id === env.WHATSAPP_PHONE_NUMBER_ID,
        messages: (value?.messages ?? []).map((m) => m.type),
        statuses: (value?.statuses ?? []).map((s) => ({ status: s.status, errors: s.errors?.map((e) => `${e.code} ${e.title}`) })),
      }));
      if (value?.metadata?.phone_number_id !== env.WHATSAPP_PHONE_NUMBER_ID) continue;
      for (const m of value.messages ?? []) {
        const action = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? m.button?.payload;
        const name = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
        await once(env, `wa:${m.id}`, now, async () => {
          await env.DB.prepare('INSERT INTO contacts (phone, last_inbound_ms) VALUES (?, ?) ON CONFLICT(phone) DO UPDATE SET last_inbound_ms = excluded.last_inbound_ms')
            .bind(m.from, now).run();
          await handle(env, { from: m.from, name, action }, now);
        });
      }
    }
  }
  return new Response('ok');
}

async function stripeWebhook(request, env, now) {
  const raw = await request.text();
  if (!(await verifyStripe(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET, now))) {
    return new Response('bad signature', { status: 400 });
  }
  const event = JSON.parse(raw);
  if (event.livemode || event.type !== 'checkout.session.completed') return new Response('ignored');
  const ok = await once(env, `stripe:${event.id}`, now, () => paymentCompleted(env, event.data.object, now));
  return new Response(ok ? 'ok' : 'retry', { status: ok ? 200 : 500 });
}

export default {
  async fetch(request, rawEnv) {
    const url = new URL(request.url);
    const env = withFetch(rawEnv, { BASE_URL: url.origin });
    const now = rawEnv.clock?.() ?? Date.now();
    if (url.pathname === '/whatsapp') {
      if (request.method === 'POST') return whatsappWebhook(request, env, now);
      const p = url.searchParams;
      const ok = p.get('hub.mode') === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN
        && safeEqual(p.get('hub.verify_token') ?? '', env.WHATSAPP_VERIFY_TOKEN);
      return ok ? new Response(p.get('hub.challenge')) : new Response('forbidden', { status: 403 });
    }
    if (url.pathname === '/stripe' && request.method === 'POST') return stripeWebhook(request, env, now);
    if (url.pathname === '/admin') return admin(request, env, now);
    if (url.pathname === '/privacy') return privacy();
    if (url.pathname === '/data-deletion') return dataDeletion();
    if (url.pathname === '/paid') {
      const msg = url.searchParams.has('cancelled') ? 'Payment not completed. Return to WhatsApp.' : 'Thanks! Return to WhatsApp for your confirmation. (Test payment)';
      return new Response(msg + '\n\n' + BANNER);
    }
    return new Response('Glow Salon – concept demo\n' + BANNER);
  },
  async scheduled(event, rawEnv) {
    await runCron(withFetch(rawEnv), rawEnv.clock?.() ?? Date.now());
  },
};
