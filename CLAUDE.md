# Glow Salon demo

Concept demo: WhatsApp booking + deposit bot. Fictional salon, sample data, Stripe TEST mode only.

## Commands
- `npm test` – offline tests (needs Node 24 for `node:sqlite`)
- `npm run test:booking` or `/test-booking` – end-to-end walkthrough
- `npm run deploy` – deploy the Worker

## Layout
`src/index.js` routes and webhooks · `flow.js` chat buttons · `db.js` booking/hold/waitlist SQL ·
`payments.js` Stripe completion · `jobs.js` cron (holds, reminders, 8am summary) · `config.js` services and hours

## Invariants
- Double-booking is prevented by the `slot_cells.cell` PRIMARY KEY. Writes that take time go through a `db.batch` in `db.js`.
- Store epoch ms; convert with `time.js`. All user-facing times are America/Toronto.
- Verify Meta and Stripe signatures before parsing. Events are claimed once in `events`.
- Button ids are untrusted: always check the booking's phone matches the sender.
- Business-initiated messages go through `notify()` (template outside the 24h window).

## Rules
- Secrets only in `.env` and Wrangler secrets. Never print or commit them.
- Refuse non-test Stripe keys. No free-text AI in the chat.
