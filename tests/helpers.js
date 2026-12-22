// In-memory D1 (real SQLite) plus fake WhatsApp/Stripe, so tests run offline with no secrets.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { hmacHex } from '../src/crypto.js';
import { toMs } from '../src/time.js';

export function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (query, args = []) => ({
    bind: (...a) => stmt(query, a),
    runSync: () => ({ meta: { changes: Number(sql.prepare(query).run(...args).changes) } }),
    async run() { return this.runSync(); },
    async all() { return { results: sql.prepare(query).all(...args) }; },
    async first() { return sql.prepare(query).get(...args) ?? null; },
  });
  return {
    prepare: (query) => stmt(query),
    // Like D1: all statements in one transaction, nothing interleaved.
    async batch(list) {
      sql.exec('BEGIN');
      try {
        const out = list.map((s) => s.runSync());
        sql.exec('COMMIT');
        return out;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export const START = toMs('2026-12-22', 9); // a Tuesday, 9am Toronto

export function world() {
  const w = { now: START, sent: [], stripeCalls: [], failSends: false, n: 0 };
  w.env = {
    DB: fakeD1(),
    clock: () => w.now,
    WHATSAPP_TOKEN: 'fake', WHATSAPP_PHONE_NUMBER_ID: '111', WHATSAPP_APP_SECRET: 'app-secret',
    WHATSAPP_VERIFY_TOKEN: 'verify', STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: 'whsec_fake',
    ADMIN_PASSWORD: 'pw', OWNER_PHONE: '15550009999',
    async fetch(url, init) {
      if (url.startsWith('https://api.stripe.com/')) {
        w.stripeCalls.push(url.split('/v1/')[1]);
        const id = `cs_test_${++w.n}`;
        return Response.json({ id, url: `https://checkout.stripe.test/${id}` });
      }
      if (w.failSends) return new Response('nope', { status: 500 });
      w.sent.push(JSON.parse(init.body));
      return Response.json({});
    },
  };
  w.request = (path, init) => worker.fetch(new Request(`https://demo.test${path}`, init), w.env);
  w.cron = () => worker.scheduled({}, w.env);

  w.tap = async (from, action, { id = `wamid.${++w.n}`, secret = 'app-secret' } = {}) => {
    const message = action
      ? { from, id, type: 'interactive', interactive: { button_reply: { id: action } } }
      : { from, id, type: 'text', text: { body: 'Hi' } };
    const body = JSON.stringify({ entry: [{ changes: [{ value: {
      metadata: { phone_number_id: '111' }, contacts: [{ wa_id: from, profile: { name: `User ${from.slice(-1)}` } }], messages: [message],
    } }] }] });
    return w.request('/whatsapp', { method: 'POST', body, headers: { 'X-Hub-Signature-256': `sha256=${await hmacHex(secret, body)}` } });
  };

  w.stripeEvent = async (bookingId, sessionId, { id = `evt_${++w.n}`, secret = 'whsec_fake', t = Math.floor(w.now / 1000) } = {}) => {
    const body = JSON.stringify({ id, livemode: false, type: 'checkout.session.completed',
      data: { object: { id: sessionId, payment_status: 'paid', payment_intent: 'pi_test', metadata: { booking_id: bookingId } } } });
    return w.request('/stripe', { method: 'POST', body, headers: { 'Stripe-Signature': `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}` } });
  };

  w.rows = async (query) => (await w.env.DB.prepare(query).all()).results;
  w.to = (phone) => w.sent.filter((m) => m.to === phone);
  w.last = (phone) => w.to(phone).at(-1);
  return w;
}
