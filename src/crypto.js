const enc = new TextEncoder();

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyMeta(body, header, secret) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  return safeEqual(header.slice(7), await hmacHex(secret, body));
}

export async function verifyStripe(body, header, secret, now) {
  if (!secret || !header) return false;
  const items = header.split(',').map((p) => p.split('='));
  const t = items.find(([k]) => k === 't')?.[1];
  if (!t || !(Math.abs(now / 1000 - Number(t)) <= 300)) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  return items.some(([k, v]) => k === 'v1' && safeEqual(v ?? '', expected));
}
