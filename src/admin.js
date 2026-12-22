import { SALON, SERVICES, BANNER } from './config.js';
import { addDays, dayLabel, local, timeLabel, toMs } from './time.js';
import { safeEqual, hmacHex } from './crypto.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const badge = (tone, label) => `<span class="badge ${tone}">${label}</span>`;

const STATUS = {
  confirmed: ['green', 'Confirmed'], held: ['amber', 'On hold'],
  cancelled: ['red', 'Cancelled'], expired: ['grey', 'Expired'],
};
const WAIT = { waiting: ['amber', 'Waiting'], offered: ['blue', 'Offer sent'], booked: ['green', 'Booked'], passed: ['grey', 'Passed'] };
const PAY = { deposit_paid: ['green', 'Deposit paid'], deposit_pending: ['amber', 'Awaiting deposit'], salon: ['blue', 'Pay at salon'] };

const card = (when, w, badges) => `<li><div class="when">${when}</div>
<div class="who"><strong>${esc(w.name || 'Guest')}</strong><span>${esc(SERVICES[w.service_id]?.name)} · +${esc(w.phone)}</span></div>
<div class="badges">${badges}</div></li>`;

function booking(b, withDay) {
  const live = b.status === 'confirmed' || b.status === 'held';
  const pay = PAY[b.pay] && (live || b.pay === 'deposit_paid') ? badge(...PAY[b.pay]) : '';
  const day = withDay ? `<small>${dayLabel(local(b.start_ms).date)}</small>` : '';
  return card(`${day}${timeLabel(b.start_ms)}`, b, badge(...STATUS[b.status]) + pay);
}

const list = (items, empty) => (items.length ? `<ul>${items.join('')}</ul>` : `<p class="empty">${empty}</p>`);

const CSS = `
*{box-sizing:border-box}body{margin:0;background:#f7f5f6;color:#1f1a1d;font:15px/1.4 system-ui,sans-serif}
header{background:#4a1f3d;color:#fff;padding:20px 16px}header div,main{max-width:760px;margin:0 auto}
h1{margin:0;font-size:24px}header p{margin:4px 0 0;opacity:.8;font-size:13px}
main{padding:16px}h2{font-size:16px;margin:24px 0 8px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.stats div{background:#fff;border:1px solid #e8e2e6;border-radius:10px;padding:10px 12px;font-size:12px;color:#6d646a}
.stats b{display:block;font-size:24px;color:#1f1a1d}
ul{list-style:none;margin:0;padding:0;background:#fff;border:1px solid #e8e2e6;border-radius:10px}
li{display:grid;grid-template-columns:96px 1fr auto;gap:12px;align-items:center;padding:12px}li+li{border-top:1px solid #eee8ec}
.when{font-weight:600}.when small{display:block;font-weight:400;color:#6d646a}
.who{min-width:0;overflow-wrap:anywhere}.who span{display:block;color:#6d646a;font-size:13px}
.badges{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}
.badge{border-radius:99px;padding:2px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.green{background:#dcf3e3;color:#14602f}.amber{background:#fdefc8;color:#7a4f00}.blue{background:#dfeafd;color:#1d4796}
.red{background:#fbe0e0;color:#96201f}.grey{background:#ebe9ea;color:#55505a}
.empty{margin:0;padding:16px;background:#fff;border:1px dashed #d8d0d5;border-radius:10px;color:#6d646a}
summary{cursor:pointer;margin:24px 0 8px;color:#6d646a}
@media(max-width:520px){li{grid-template-columns:92px 1fr}.badges{grid-column:2;justify-content:flex-start}}`;

export function renderAdmin(bookings, waiting, now) {
  const today = local(now).date;
  const tomorrow = toMs(addDays(today, 1), 0);
  const live = bookings.filter((b) => b.status === 'confirmed' || b.status === 'held');
  const todays = live.filter((b) => b.start_ms < tomorrow);
  const upcoming = live.filter((b) => b.start_ms >= tomorrow);
  const closed = bookings.filter((b) => !live.includes(b));
  const stat = (n, label) => `<div><b>${n}</b>${label}</div>`;

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${SALON}</title>
<style>${CSS}</style>
<div style="background:#fff7e6;color:#7a4b00;font-size:13px;padding:8px 16px;text-align:center">${BANNER}</div>
<header><div><h1>${SALON}</h1><p>Concept demo, fictional salon, test payments only · Toronto time</p></div></header>
<main>
<div class="stats">${stat(todays.length, 'Today')}${stat(upcoming.length, 'Upcoming')}${stat(waiting.filter((w) => w.status === 'waiting').length, 'Waiting')}</div>
<h2>Today · ${dayLabel(today)}</h2>${list(todays.map((b) => booking(b)), 'No bookings today.')}
<h2>Upcoming</h2>${list(upcoming.map((b) => booking(b, true)), 'Nothing booked yet.')}
<h2>Waitlist</h2>${list(waiting.map((w) => card(dayLabel(w.date), w, badge(...WAIT[w.status]))), 'No one is waiting.')}
${closed.length ? `<details><summary>Cancelled and expired (${closed.length})</summary>${list(closed.map((b) => booking(b, true)))}</details>` : ''}
</main>`;
}

async function authorised(request, password) {
  const [scheme, value] = (request.headers.get('Authorization') ?? '').split(' ');
  if (!password || scheme !== 'Basic' || !value) return false;
  let decoded;
  try { decoded = atob(value); } catch { return false; }
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return safeEqual(await hmacHex('cmp', given), await hmacHex('cmp', password));
}

export async function admin(request, env, now) {
  if (!(await authorised(request, env.ADMIN_PASSWORD))) {
    return new Response('Password required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Glow demo"' } });
  }
  const today = local(now).date;
  const bookings = (await env.DB.prepare('SELECT * FROM bookings WHERE start_ms >= ? ORDER BY start_ms LIMIT 200').bind(toMs(today, 0)).all()).results;
  const waiting = (await env.DB.prepare('SELECT * FROM waitlist WHERE date >= ? ORDER BY date, id LIMIT 200').bind(today).all()).results;
  return new Response(renderAdmin(bookings, waiting, now), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
