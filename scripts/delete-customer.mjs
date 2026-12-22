// Handles a data deletion request: node scripts/delete-customer.mjs <phone digits> [--local]
import { spawnSync } from 'node:child_process';

const [phone, flag] = process.argv.slice(2);
if (!/^\d{8,15}$/.test(phone ?? '')) {
  console.error('Usage: node scripts/delete-customer.mjs <phone with country code, digits only>');
  process.exit(1);
}
const sql = [
  `DELETE FROM slot_cells WHERE booking_id IN (SELECT id FROM bookings WHERE phone = '${phone}')`,
  `DELETE FROM bookings WHERE phone = '${phone}'`,
  `DELETE FROM waitlist WHERE phone = '${phone}'`,
  `DELETE FROM contacts WHERE phone = '${phone}'`,
].join('; ');
const r = spawnSync(`npx wrangler d1 execute glow-salon-demo ${flag === '--local' ? '--local' : '--remote'} -y --command "${sql}"`, { shell: true, stdio: 'inherit' });
process.exit(r.status ?? 1);
