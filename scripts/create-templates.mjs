// Submits the 3 message templates used outside WhatsApp's 24h window. Needs Meta approval.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync('.env', 'utf8'));
const tpl = (name, text, example, buttons = []) => ({
  name, language: 'en_US', category: 'UTILITY',
  components: [
    { type: 'BODY', text, example: { body_text: [example] } },
    ...(buttons.length ? [{ type: 'BUTTONS', buttons: buttons.map((t) => ({ type: 'QUICK_REPLY', text: t })) }] : []),
  ],
});
const sample = 'Haircut on Tue, Dec 22, 12:00 PM';
const templates = [
  tpl('glow_reminder', 'Reminder from Glow Salon (demo): {{1}}. See you soon!', [sample], ['Reschedule', 'Cancel']),
  tpl('glow_waitlist_offer', 'A spot opened up at Glow Salon (demo): {{1}}. Held for you until {{2}} Toronto time.', [sample, '12:15 PM'], ['Pay $10 deposit now', 'Pay at salon', 'No thanks']),
  tpl('glow_daily_summary', 'Glow Salon (demo) daily summary: {{1}}. Have a good day!', ['2 booking(s) today']),
];
for (const t of templates) {
  const res = await fetch(`https://graph.facebook.com/v23.0/${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(t),
  });
  const body = await res.json();
  console.log(t.name, res.ok ? body.status : `failed: ${body.error?.error_user_msg ?? body.error?.message}`);
}
