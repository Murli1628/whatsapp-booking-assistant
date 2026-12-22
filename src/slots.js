import { CELL_MS, CLOSED_DATES, HOURS, SERVICES, SLOT_STEP_MIN } from './config.js';
import { addDays, local, toMs, weekday } from './time.js';

export function cells(start, end) {
  const out = [];
  for (let c = start; c < end; c += CELL_MS) out.push(c);
  return out;
}

export function openDays(now) {
  const today = local(now).date;
  return Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter((d) => HOURS[weekday(d)] && !CLOSED_DATES.includes(d));
}

// Pure slot logic: opening hours minus busy cells minus the past.
export function freeSlots(date, serviceId, busy, now) {
  const hours = HOURS[weekday(date)];
  if (!hours || CLOSED_DATES.includes(date)) return [];
  const length = SERVICES[serviceId].min * 60_000;
  const close = toMs(date, hours[1]);
  const out = [];
  for (let s = toMs(date, hours[0]); s + length <= close; s += SLOT_STEP_MIN * 60_000) {
    if (s > now && !cells(s, s + length).some((c) => busy.has(c))) out.push(s);
  }
  return out;
}
