const GRAPH = 'https://graph.facebook.com/v23.0';
const WINDOW_MS = 23.5 * 3600_000;

async function post(env, to, payload) {
  const res = await env.fetch(`${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
  });
  if (!res.ok) console.log('WhatsApp send failed', res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

export const text = (env, to, body) => post(env, to, { type: 'text', text: { body, preview_url: true } });

export const buttons = (env, to, body, list) => post(env, to, {
  type: 'interactive',
  interactive: {
    type: 'button', body: { text: body },
    action: { buttons: list.map(([id, title]) => ({ type: 'reply', reply: { id, title } })) },
  },
});

export const list = (env, to, body, label, rows) => post(env, to, {
  type: 'interactive',
  interactive: {
    type: 'list', body: { text: body },
    action: { button: label, sections: [{ rows: rows.map(([id, title, description]) => ({ id, title, ...(description && { description }) })) }] },
  },
});

const template = (env, to, name, params, payloads) => post(env, to, {
  type: 'template',
  template: {
    name, language: { code: 'en_US' },
    components: [
      { type: 'body', parameters: params.map((t) => ({ type: 'text', text: String(t).slice(0, 900) })) },
      ...payloads.map((payload, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] })),
    ],
  },
});

// Meta only allows free-form messages within 24h of the customer's last message;
// outside that window an approved template is required.
export async function notify(env, to, now, { body, btns, tpl, params }) {
  const row = await env.DB.prepare('SELECT last_inbound_ms FROM contacts WHERE phone = ?').bind(to).first();
  if (row && now - row.last_inbound_ms < WINDOW_MS) {
    return btns ? buttons(env, to, body, btns) : text(env, to, body);
  }
  return template(env, to, tpl, params, (btns ?? []).map(([id]) => id));
}
