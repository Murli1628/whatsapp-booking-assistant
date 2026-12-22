# WhatsApp Booking Assistant

A WhatsApp chat bot that books salon appointments, takes a $10 test deposit through Stripe and shows the owner a bookings page.

> Portfolio project with sample data, not client work. Unofficial concept demo by Meet Desai. The salon ("Glow Salon – demo") is fictional.

**What this is not:** there is no AI in the chat. The conversation is button-driven (tap-to-choose lists and buttons). AI was used only to build the project with Claude Code. It runs in Stripe **test mode** only, for **one chair at one location**.

## The problem

Small salons take bookings by message, and that goes wrong in familiar ways: two clients get the same time, deposits are chased by hand, a cancelled slot is never offered to anyone waiting, and clients forget appointments.

## How it works

```mermaid
flowchart TD
    A[Client messages the salon on WhatsApp] --> B[Pick service, day and time from buttons and lists]
    B --> C{Time still free?}
    C -- no --> W[Offer the waitlist]
    C -- yes --> D[Hold the time for 15 minutes]
    D --> E{Client chooses}
    E -- Pay at salon --> G[Booking confirmed]
    E -- Pay $10 deposit --> F[Stripe test checkout link]
    F -- Stripe webhook: paid --> G
    E -- No thanks / 15 min pass --> R[Time released]
    G --> H[WhatsApp confirmation with Reschedule and Cancel]
    G --> O[Owner page /admin and 8am WhatsApp summary]
    G --> M[Reminder 24h before when booked 24h+ ahead]
    H -- Cancel --> R
    R --> N[Next person on the waitlist is offered the time]
```

- **Services (sample):** Haircut, Blowout, Colour, Manicure, Facial, each with a price and length.
- **Hours (edit in `src/config.js`):** Tue to Fri 10 to 7, Sat 9 to 5, Toronto time. Closed on 25 Dec 2026, 26 Dec 2026 and 1 Jan 2027. Slots start every 30 minutes and the next 7 days are offered.
- **Webhooks:** `/whatsapp` receives WhatsApp Cloud API messages, `/stripe` receives `checkout.session.completed`.
- **Owner view:** `/admin` (password protected) lists today, upcoming, waitlist, and a fold for cancelled and expired bookings. The owner also gets a WhatsApp summary at 8am Toronto time.
- **Public pages:** `/privacy` and `/data-deletion`, with a script to delete one customer's data.
- **Messages outside WhatsApp's 24-hour window** (reminders, waitlist offers, owner summary) use pre-approved message templates, created by `scripts/create-templates.mjs`.

## What makes it reliable

- **No double booking:** each booking occupies 15-minute cells stored with the cell as primary key, and a booking is written in one database transaction, so an overlapping booking is rejected as a whole.
- **Duplicate webhook protection:** every WhatsApp message id and Stripe event id is claimed once before processing. A replayed webhook does nothing. If processing fails, the claim is dropped so the sender's retry works. Ids are purged after 30 days.
- **Signed webhooks only:** Meta and Stripe signatures are checked, with a 5-minute tolerance on Stripe's timestamp, before anything is parsed.
- **Holds expire:** an unpaid time is held for 15 minutes, then released, and the Stripe payment link is closed.
- **Late or repeated payments:** a payment after the hold expired keeps the booking if the time is still free, and is refunded (test) if not. A second payment for the same booking is refunded.
- **Ownership checks:** button ids are untrusted, so every action checks that the booking belongs to the sender's phone number.
- **Stripe test keys only:** the code refuses to run with a non-test Stripe key.
- **Fair waitlist:** per day and service, first come first served, skipping anyone whose service does not fit the freed time.
- **Privacy:** message text is not stored, and the owner page escapes customer names.

## Known limits

- No AI in the chat; the flow is fixed and in English.
- Stripe test mode and the WhatsApp test number only. No live payments or real customers.
- One chair, one location. No multi-staff or multi-business support.
- **Cancelling does not refund a paid deposit automatically.** The customer is told the salon will follow up. Only late or duplicate payments are refunded automatically.
- **No reminder for bookings made less than 24 hours ahead.** The confirmation is the only message.
- The owner page uses one shared password (any username), not accounts.
- Holidays are a fixed list in `src/config.js`.
- The offline tests use fake WhatsApp and Stripe, so real Meta and Stripe behaviour is not covered by them. Templates also need Meta approval before reminders work.

## Results

Sample project: no real traffic, bookings or measured outcomes. The offline suite (`npm test`) has 25 test cases and all pass; `npm run test:booking` replays a full conversation with PASS/FAIL checks.

| Area | Cases checked |
| --- | --- |
| Booking safety | database refuses overlapping bookings; a second client tapping a taken slot is offered the waitlist; one client cannot touch another client's booking |
| Holds and payment | unpaid hold expires after 15 minutes and frees the slot and link; paid webhook confirms once even when replayed; a failed confirmation send is retried by Stripe; late payment is kept if the time is free and refunded if not |
| Changes | reschedule onto a taken time changes nothing, onto a free time moves it |
| Waitlist | offered in join order, moving on when a hold lapses or is declined; a person whose service does not fit is skipped, not dropped |
| Slots and time | slots fit opening hours and service length; booked time is removed including partial overlaps; past times and closed days excluded; holidays not listed; next 7 open days; correct Toronto time on both sides of daylight saving |
| Webhooks and jobs | "Hi" shows the service list; bad signatures are rejected with no side effects; a duplicate Meta delivery is processed once; reminder sent once, 24h before, as a template outside the 24h window; owner summary sent once at 8am; event ids purged after 30 days |
| Owner and public pages | admin needs the password and escapes names; admin lists today first and folds cancelled bookings; privacy and deletion pages are public |

The test files contain made-up values (phone numbers starting `1555000`, `sk_test_fake`, `whsec_fake`). They are placeholders, not credentials.

## Tech

Built with Claude Code on Cloudflare Workers. JavaScript (no framework), Cloudflare D1 (SQLite) for bookings, a cron trigger every minute for hold expiry, reminders and the daily summary, the WhatsApp Cloud API, and Stripe Checkout (test mode). Tests use Node's built-in test runner and `node:sqlite`.

## Run it locally

Needs Node 24. No accounts or keys are needed for the offline tests:

```bash
npm test               # 25 offline tests
npm run test:booking   # full conversation walkthrough with PASS/FAIL checks
```

To deploy your own copy (your own Cloudflare, Meta and Stripe test accounts):

1. Copy `.env.example` to `.env` and fill in the values. Never commit `.env`.
2. `npx wrangler d1 create glow-salon-demo`, then put the printed id in `wrangler.toml` in place of `<YOUR_D1_DATABASE_ID>`.
3. `npx wrangler d1 execute glow-salon-demo --remote --file schema.sql`
4. `npm run deploy`
5. In Stripe (test mode) add a webhook to `https://<your-worker>/stripe` for `checkout.session.completed` and put its secret in `STRIPE_WEBHOOK_SECRET`.
6. Choose any random `WHATSAPP_VERIFY_TOKEN`, then run `node scripts/push-secrets.mjs`.
7. In your Meta app, set the WhatsApp callback to `https://<your-worker>/whatsapp` with the same verify token and subscribe to `messages`.
8. `node scripts/create-templates.mjs`, then wait for Meta's approval.

Test card: `4242 4242 4242 4242` with any future expiry and CVC. Replace `privacy@example.com` in `src/legal.js` with your own contact before publishing the privacy page.
