// Posts from your AI assistant (or anything else with the inbox key): a daily digest and pop-up reminders.
// See docs/ai-inbox.md.
import { sql } from './db.js';

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export async function postNote({ kind, title, text, who, urgent, expires }) {
  if (!['digest', 'reminder'].includes(kind)) throw new Error('kind must be digest or reminder');
  const t = clip(title, 160), body = clip(text, 6000);
  if (!t && !body) throw new Error('empty post');
  // Reminders expire after 3 days unless told otherwise; digests after a day.
  const days = Math.min(30, Math.max(0.25, Number(expires) || (kind === 'digest' ? 1 : 3)));
  // A repeated reminder (same title, still active) refreshes instead of duplicating.
  if (kind === 'reminder' && t) {
    const dup = await sql`SELECT id FROM frame_notes WHERE kind = 'reminder' AND dismissed_at IS NULL AND expires_at > now() AND lower(title) = lower(${t})`;
    if (dup.length) {
      await sql`UPDATE frame_notes SET body = ${body}, urgent = ${!!urgent}, who = ${clip(who, 40)}, expires_at = now() + make_interval(secs => ${days * 86400}) WHERE id = ${dup[0].id}`;
      return dup[0].id;
    }
  }
  const [row] = await sql`INSERT INTO frame_notes (kind, title, body, who, urgent, expires_at)
    VALUES (${kind}, ${t}, ${body}, ${clip(who, 40)}, ${!!urgent}, now() + make_interval(secs => ${days * 86400})) RETURNING id`;
  return row.id;
}

export async function activeNotes() {
  const [digest] = await sql`SELECT id, title, body, created_at FROM frame_notes
    WHERE kind = 'digest' AND dismissed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`;
  const reminders = await sql`SELECT id, title, body, who, urgent, created_at FROM frame_notes
    WHERE kind = 'reminder' AND dismissed_at IS NULL AND expires_at > now() ORDER BY urgent DESC, created_at DESC LIMIT 6`;
  return { digest: digest || null, reminders };
}

export const dismissNote = (id) => sql`UPDATE frame_notes SET dismissed_at = now() WHERE id = ${id}`;
