import { SALON, BANNER } from './config.js';

export const CONTACT = 'privacy@example.com';
const mail = `<a href="mailto:${CONTACT}?subject=Glow%20Salon%20demo%20data%20deletion">${CONTACT}</a>`;

const page = (title, body) => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} – ${SALON}</title>
<style>body{font:16px/1.5 system-ui;max-width:40rem;margin:2rem auto;padding:0 1rem}.banner{background:#fff7e6;border:1px solid #f3d9a4;color:#7a4b00;font-size:13px;padding:8px 12px;border-radius:8px}</style>
<div class="banner">${BANNER}</div>
<h1>${title}</h1><p><strong>${SALON} is a concept demo of a fictional salon. No real appointments, test payments only.</strong></p>
${body}<p>Contact: ${mail}<br>Last updated: December 18, 2026</p>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export const privacy = () => page('Privacy policy', `
<h2>What the bot stores</h2>
<ul>
<li>Your WhatsApp phone number and profile name.</li>
<li>Your bookings and waitlist entries: service, date and time, status, and how you chose to pay.</li>
<li>For deposits: Stripe test checkout references and link. Card details are entered on Stripe and never reach this bot.</li>
<li>The time of your last message, and message IDs (deleted after 30 days) so nothing is processed twice.</li>
</ul>
<p>The text of your messages is not saved.</p>
<h2>How it is used</h2>
<p>Only to run the demo: book, confirm, remind, offer waitlist spots, and show bookings to the demo's operator (a password-protected page and a daily WhatsApp summary). Data is not sold or used for advertising.</p>
<h2>Services involved</h2>
<p>WhatsApp (Meta) carries the messages, Cloudflare hosts the bot and database, and Stripe (test mode) handles the deposit page. Each has its own privacy policy.</p>
<h2>Retention and deletion</h2>
<p>Bookings and contact details are kept until you ask for deletion or the demo is shut down. See <a href="/data-deletion">how to delete your data</a>.</p>`);

export const dataDeletion = () => page('Data deletion', `
<ol>
<li>Email ${mail} with the subject "Glow Salon demo data deletion".</li>
<li>Include the WhatsApp number you used, with country code. You may be asked to confirm that it is yours.</li>
<li>Within 30 days your name, number, bookings and waitlist entries are deleted, and you get a reply confirming it.</li>
</ol>
<p>Message IDs are removed automatically after 30 days. Records held by Meta or Stripe are covered by their own policies.</p>
<p><a href="/privacy">Privacy policy</a></p>`);
