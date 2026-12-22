export const SALON = 'Glow Salon – demo';
export const BANNER = 'Unofficial concept demo by Meet Desai. Portfolio project with sample data.';
export const TZ = 'America/Toronto';
export const HOLD_MS = 15 * 60_000;
export const CELL_MS = 15 * 60_000;
export const SLOT_STEP_MIN = 30;
export const DEPOSIT_CENTS = 1000;
export const CURRENCY = 'cad';

export const SERVICES = {
  cut: { name: 'Haircut', price: 45, min: 45 },
  blow: { name: 'Blowout', price: 35, min: 30 },
  color: { name: 'Colour', price: 110, min: 90 },
  mani: { name: 'Manicure', price: 30, min: 45 },
  facial: { name: 'Facial', price: 70, min: 60 },
};

// Holidays (Toronto dates): no slots, not listed.
export const CLOSED_DATES = ['2026-12-25', '2026-12-26', '2027-01-01'];

// 0 = Sunday. [openHour, closeHour]; missing day = closed.
export const HOURS = {
  2: [10, 19], 3: [10, 19], 4: [10, 19], 5: [10, 19], 6: [9, 17],
};
