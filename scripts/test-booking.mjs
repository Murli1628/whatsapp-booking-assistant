// Walks the whole customer flow offline (fake WhatsApp + Stripe, in-memory DB).
import { world } from '../tests/helpers.js';
import { toMs, when } from '../src/time.js';
import { HOLD_MS } from '../src/config.js';

const w = world();
const [A, B] = ['15550000001', '15550000002'];
const start = toMs('2026-12-23', 12);
let shown = 0;
function print(title) {
  console.log(`\n## ${title}`);
  for (const m of w.sent.slice(shown)) {
    const who = m.to === A ? 'Alex' : m.to === B ? 'Blair' : 'Owner';
    const i = m.interactive;
    const options = i?.action.buttons?.map((b) => b.reply.title) ?? i?.action.sections?.[0].rows.map((r) => r.title);
    console.log(`  → ${who}: ${m.text?.body ?? i?.body.text ?? `[template ${m.template.name}]`}${options ? `  [${options.join(' | ')}]` : ''}`);
  }
  shown = w.sent.length;
}
const latest = async (phone) => (await w.rows(`SELECT * FROM bookings WHERE phone='${phone}' ORDER BY rowid DESC`))[0];
function check(ok, what) {
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`);
  if (!ok) process.exitCode = 1;
}

await w.tap(A); print('Alex says Hi');
await w.tap(A, 'svc|cut'); print('Picks haircut');
await w.tap(A, 'day|cut|2026-12-23|0'); print('Picks day');
await w.tap(A, `slot|cut|${start}`); print(`Picks ${when(start)}`);
const a = await latest(A);
await w.tap(A, `pay|${a.id}`); print('Taps Pay deposit');
await w.tap(B, `slot|cut|${start}`); print('Blair tries the same slot');
check((await w.rows('SELECT * FROM bookings')).length === 1, 'no double booking');
await w.tap(B, 'wait|cut|2026-12-23'); print('Blair joins the waitlist');
await w.stripeEvent(a.id, (await latest(A)).stripe_session_id); print('Stripe webhook: paid');
check((await latest(A)).status === 'confirmed', 'payment confirms booking');
await w.tap(A, `cancel|${a.id}`); print('Alex cancels');
check((await latest(B))?.status === 'held', 'waitlist gets a held offer');
w.now += HOLD_MS + 1; await w.cron(); print('15 minutes pass');
check((await latest(B)).status === 'expired', 'unclaimed offer expires');
