import { SERVICES } from './config.js';
import { addDays, local, timeLabel, toMs } from './time.js';
import * as db from './db.js';
import { notify } from './whatsapp.js';
import { describe, manageButtons, sweepHolds } from './actions.js';

export async function reminders(env, now) {
  // Bookings made less than 24h ahead get no reminder: the confirmation is enough.
  const { results } = await env.DB.prepare(
    `SELECT * FROM bookings WHERE status = 'confirmed' AND reminder_sent_at IS NULL
     AND start_ms > ? AND start_ms <= ? AND created_at <= start_ms - 86400000`).bind(now, now + 86400000).all();
  for (const b of results) {
    const got = await env.DB.prepare('UPDATE bookings SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL').bind(now, b.id).run();
    if (!got.meta.changes) continue;
    const ok = await notify(env, b.phone, now, {
      body: `Reminder: ${describe(b)}.`, btns: manageButtons(b), tpl: 'glow_reminder', params: [describe(b)],
    });
    if (!ok) await env.DB.prepare('UPDATE bookings SET reminder_sent_at = NULL WHERE id = ?').bind(b.id).run();
  }
}

export async function dailySummary(env, now) {
  const { date, hour } = local(now);
  if (hour !== 8 || !env.OWNER_PHONE) return;
  const key = `summary:${date}`;
  if (!(await db.claim(env.DB, key, now))) return;
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE status = 'confirmed' AND start_ms >= ? AND start_ms < ? ORDER BY start_ms")
    .bind(toMs(date, 0), toMs(addDays(date, 1), 0)).all();
  const lines = results.map((b) => `${timeLabel(b.start_ms)} ${SERVICES[b.service_id].name} – ${b.name || b.phone}${b.pay === 'deposit_paid' ? ' (deposit paid)' : ''}`);
  const head = `${results.length} booking(s) today`;
  const ok = await notify(env, env.OWNER_PHONE.replace(/\D/g, ''), now, {
    body: [`${head}:`, ...lines].join('\n'), tpl: 'glow_daily_summary',
    params: [[head, ...lines].join(' | ')],
  });
  if (!ok) await db.unclaim(env.DB, key);
}

export async function runCron(env, now) {
  await sweepHolds(env, now);
  await reminders(env, now);
  await dailySummary(env, now);
  // Message/event IDs are only needed while Meta or Stripe might redeliver.
  await env.DB.prepare('DELETE FROM events WHERE created_at < ?').bind(now - 30 * 86400000).run();
}
