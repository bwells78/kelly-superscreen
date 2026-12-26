// Sending a link (or a verse reference) to the screen from a phone.
// The screen asks for a short code and shows it as a QR code. The phone page posts the link against that code;
// the screen polls for it only while its connect step is open. Codes last 10 minutes and work once.
// A "settings" code instead opens a settings page on the phone, which then holds a session for PHONE_MINUTES.
import { randomInt, randomBytes, createHash } from 'node:crypto';
import { sql } from './db.js';
import { normalizeFeedUrl } from './calendar.js';
import { albumToken } from './photos.js';

export const KINDS = ['calendar', 'photos', 'verse', 'settings'];
export const CODE_MINUTES = 10;
export const PHONE_MINUTES = 30;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L

const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
export const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);

// Checks what a phone (or the on-screen box) sent, and returns it in the form the server stores.
export function checkValue(kind, raw) {
  const v = String(raw || '').trim();
  if (kind === 'verse') {
    if (!v || v.length > 60) throw new Error('Type a reference like Psalm 46:10.');
    return v;
  }
  if (v.length > 600) throw new Error('That link is too long.');
  if (kind === 'photos') {
    if (!albumToken(v)) throw new Error('That isn’t an iCloud shared album link. Use https://www.icloud.com/sharedalbum/… or https://photos.icloud.com/shared/album/…');
    return v;
  }
  let u;
  try { u = new URL(normalizeFeedUrl(v)); } catch { throw new Error('That doesn’t look like a link. It should start with webcal://'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('That doesn’t look like a calendar link.');
  return v;
}

export function deviceName(ua = '') {
  if (/iPhone/.test(ua)) return 'an iPhone';
  if (/iPad/.test(ua)) return 'an iPad';
  if (/Android/.test(ua)) return 'an Android phone';
  return 'a phone';
}

export async function startPairing(kind) {
  if (!KINDS.includes(kind)) throw new Error('bad kind');
  await sql`DELETE FROM frame_pairing WHERE expires < now() - interval '1 day'`;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const rows = await sql`INSERT INTO frame_pairing (code, kind, expires) VALUES (${code}, ${kind}, now() + make_interval(mins => ${CODE_MINUTES}))
                           ON CONFLICT (code) DO NOTHING RETURNING code, expires`;
    if (rows.length) return { code, expires: new Date(rows[0].expires).toISOString() };
  }
  throw new Error('could not make a code');
}

// Used by the phone page: is this code still waiting, and for what?
export async function pairingInfo(code) {
  const rows = await sql`SELECT kind, submitted, expires FROM frame_pairing WHERE code = ${cleanCode(code)}`;
  const r = rows[0];
  if (!r || new Date(r.expires) < new Date()) return { ok: false, reason: 'expired' };
  if (r.submitted) return { ok: false, reason: 'used', kind: r.kind };
  return { ok: true, kind: r.kind };
}

export async function submitPairing(code, raw, ua) {
  const rows = await sql`SELECT kind FROM frame_pairing WHERE code = ${cleanCode(code)} AND kind <> 'settings' AND expires > now() AND submitted IS NULL`;
  if (!rows.length) throw new Error('This code has expired. Ask the screen for a new one.');
  const value = checkValue(rows[0].kind, raw);
  const done = await sql`UPDATE frame_pairing SET value = ${value}, device = ${deviceName(ua)}, submitted = now()
                         WHERE code = ${cleanCode(code)} AND submitted IS NULL RETURNING kind`;
  if (!done.length) throw new Error('This code was already used.');
  return { kind: done[0].kind };
}

// A link typed on the screen goes through the same path, so "Use this calendar" works the same way.
export async function typedPairing(kind, raw) {
  const value = checkValue(kind, raw);
  const { code } = await startPairing(kind);
  await sql`UPDATE frame_pairing SET value = ${value}, device = 'this screen', submitted = now() WHERE code = ${code}`;
  return code;
}

export async function getPairing(code) {
  const rows = await sql`SELECT code, kind, value, device, preview, expires, submitted FROM frame_pairing WHERE code = ${cleanCode(code)}`;
  return rows[0] || null;
}

export const savePreview = (code, preview) => sql`UPDATE frame_pairing SET preview = ${JSON.stringify(preview)} WHERE code = ${code}`;
export const finishPairing = (code) => sql`UPDATE frame_pairing SET expires = now() WHERE code = ${code}`;
// A finished pairing keeps the link it carried only while that link is the one in use (so a "Use this" whose answer
// got lost can be tapped again). Switching or unlinking forgets the others.
export const forgetLinks = (kind, keep = '') => sql`UPDATE frame_pairing SET value = NULL
  WHERE kind = ${kind} AND code <> ${keep} AND expires <= now() AND value IS NOT NULL`;

// ── settings from a phone ────────────────────────────────────────────────────
// Only a hash of the phone's session is stored, so the database never holds a working key.
const sha = (s) => createHash('sha256').update(s).digest('hex');

export async function claimPhone(code, ua) {
  const session = randomBytes(24).toString('base64url');
  const rows = await sql`UPDATE frame_pairing SET value = ${sha(session)}, device = ${deviceName(ua)}, submitted = now(), expires = now() + make_interval(mins => ${PHONE_MINUTES})
                         WHERE code = ${cleanCode(code)} AND kind = 'settings' AND expires > now() AND submitted IS NULL RETURNING expires`;
  if (!rows.length) throw new Error('This code has run out or was already used. Ask the screen for a new one.');
  return { session, expires: new Date(rows[0].expires).toISOString() };
}

// The code behind a phone's session, while it lasts.
export async function phoneSession(session) {
  if (!session || session.length > 64) return null;
  const rows = await sql`SELECT code, expires FROM frame_pairing WHERE kind = 'settings' AND value = ${sha(session)} AND submitted IS NOT NULL AND expires > now()`;
  return rows[0] || null;
}

// Lets the screen, if its sheet is still open, pick up the change straight away.
export const phoneChanged = (code) => sql`UPDATE frame_pairing SET preview = jsonb_build_object('changed', now()) WHERE code = ${code}`;
