import { TZ } from './config.js';

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function local(ms) {
  const p = Object.fromEntries(parts.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

// Toronto wall-clock time -> epoch ms (DST safe for any time that exists).
export function toMs(date, hour, minute = 0) {
  const [y, m, d] = date.split('-').map(Number);
  const wanted = Date.UTC(y, m - 1, d, hour, minute);
  let ms = wanted;
  for (let i = 0; i < 2; i++) {
    const l = local(ms);
    const [ly, lm, ld] = l.date.split('-').map(Number);
    ms += wanted - Date.UTC(ly, lm - 1, ld, l.hour, l.minute);
  }
  return ms;
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

const fmt = (opts) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...opts });
const dayF = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
const timeF = fmt({ hour: 'numeric', minute: '2-digit' });
export const dayLabel = (date) => dayF.format(new Date(toMs(date, 12)));
export const timeLabel = (ms) => timeF.format(new Date(ms));
export const when = (ms) => `${dayF.format(new Date(ms))}, ${timeLabel(ms)}`;
