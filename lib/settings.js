// Settings changed on the screen live in frame_settings. lib/config.js and the env vars are the defaults,
// so a fresh install works from Vercel's settings and the family's choices survive redeploys.
// The calendar and album links are kept here too, but only their name and last four characters ever leave the server.
import { sql } from './db.js';
import { HOUSEHOLD, TZ, HOME, UNITS, COUNTDOWNS } from './config.js';
import { DEFAULT_TRANSLATION, TRANSLATIONS } from './verses.js';
import { maskLink } from './calendar.js';

const DAY = 86400000;
export const UNDO_DAYS = 7;

export const defaults = () => ({
  appearance: { mode: 'auto' },
  general: { name: HOUSEHOLD, units: UNITS, clock: '12', weekStart: 0, translation: DEFAULT_TRANSLATION, place: { name: HOME.name, lat: HOME.lat, lon: HOME.lon, tz: TZ } },
  screen: { quietFrom: '21:30', quietTo: '06:00', returnHome: 2, dimPhotos: true },
  slideshow: { interval: 60, order: 'shuffle', favMore: true, showDate: true },
  countdowns: COUNTDOWNS.map(({ label, date }) => ({ label, date })),
});

const time = (v) => (/^\d{2}:\d{2}$/.test(v) ? v : undefined);
const oneOf = (v, list) => (list.includes(v) ? v : undefined);
const text = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
const num = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const prune = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// Only these keys can be written from the screen, and only in these shapes.
const VALIDATE = {
  appearance: (v) => prune({ mode: oneOf(v.mode, ['light', 'auto', 'dark']) }),
  general: (v) => prune({
    name: text(v.name, 40), units: oneOf(v.units, ['fahrenheit', 'celsius']), clock: oneOf(v.clock, ['12', '24']),
    weekStart: oneOf(v.weekStart, [0, 1]), translation: oneOf(v.translation, Object.keys(TRANSLATIONS)),
    place: v.place && num(v.place.lat, -90, 90) !== undefined && num(v.place.lon, -180, 180) !== undefined && text(v.place.name, 80)
      ? { name: text(v.place.name, 80), lat: +v.place.lat, lon: +v.place.lon, tz: text(v.place.tz, 60) || TZ } : undefined,
  }),
  screen: (v) => prune({ quietFrom: time(v.quietFrom), quietTo: time(v.quietTo), returnHome: num(v.returnHome, 1, 60), dimPhotos: bool(v.dimPhotos) }),
  slideshow: (v) => prune({ interval: oneOf(v.interval, [15, 60, 300]), order: oneOf(v.order, ['shuffle', 'newest']), favMore: bool(v.favMore), showDate: bool(v.showDate) }),
  countdowns: (v) => (Array.isArray(v) ? v.slice(0, 30).map((c) => prune({ label: text(c.label, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : undefined })).filter((c) => c.label && c.date) : undefined),
};
export const SCREEN_KEYS = Object.keys(VALIDATE);

// The settings in use: what was saved, over the defaults. Only fields that have a default are kept, so one saved by
// an older version (a theme, say) is left behind.
export function withDefaults(stored) {
  const d = defaults();
  const s = {};
  for (const k of SCREEN_KEYS) {
    s[k] = Array.isArray(d[k]) ? (stored[k] ?? d[k]) : Object.fromEntries(Object.keys(d[k]).map((f) => [f, stored[k]?.[f] ?? d[k][f]]));
  }
  s.general.place = { ...d.general.place, ...(stored.general?.place || {}) };
  return s;
}

export async function loadSettings() {
  const rows = await sql`SELECT key, value FROM frame_settings`;
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { settings: withDefaults(stored), stored };
}

export async function saveSetting(key, value) {
  if (!VALIDATE[key]) throw new Error('unknown setting');
  const clean = VALIDATE[key](value || {});
  if (clean === undefined) throw new Error('bad value');
  if (Array.isArray(clean)) {
    await sql`INSERT INTO frame_settings (key, value) VALUES (${key}, ${JSON.stringify(clean)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated = now()`;
  } else {
    // Merge, so changing one field doesn't reset the others.
    await sql`INSERT INTO frame_settings (key, value) VALUES (${key}, ${JSON.stringify(clean)})
              ON CONFLICT (key) DO UPDATE SET value = frame_settings.value || EXCLUDED.value, updated = now()`;
  }
}

// ── data sources: the calendar link and the album link ─────────────────────────
const ENV = { calendar: 'CALENDAR_URL', photos: 'ALBUM_URL' };
const sourceKey = (kind) => `${kind}_source`;

// The link to use for a source: the one set on the screen, else the env var. Unlinked on the screen means none,
// even when the env var has one.
export function sourceUrl(stored, kind) {
  const s = stored[sourceKey(kind)];
  if (s?.off) return '';
  return s?.url || process.env[ENV[kind]] || '';
}

// What the screen may know about a source. code is the pairing code it was switched with, so a screen whose
// "Use this" answer got lost can tell whether the switch happened.
export function sourceInfo(stored, kind) {
  const s = stored[sourceKey(kind)];
  const url = sourceUrl(stored, kind);
  const prev = s?.previous && Date.parse(s.previous.until) > Date.now() ? { name: s.previous.name || '', until: s.previous.until } : null;
  return { set: !!url, from: s?.url ? 'screen' : url ? 'env' : 'none', name: url ? s?.name || '' : '', masked: maskLink(url), previous: prev, code: url ? s?.code || '' : '' };
}

const keep = (old, name) => (old ? { url: old, name: name || '', until: new Date(Date.now() + UNDO_DAYS * DAY).toISOString() } : null);
const put = (kind, value) => sql`INSERT INTO frame_settings (key, value) VALUES (${sourceKey(kind)}, ${JSON.stringify(value)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated = now()`;

// Switches a source and keeps the old one for UNDO_DAYS.
export async function switchSource(stored, kind, url, name, currentName, code = '') {
  const old = sourceUrl(stored, kind);
  await put(kind, { url, name, code, since: new Date().toISOString(), previous: old !== url ? keep(old, currentName || stored[sourceKey(kind)]?.name) : null });
}

// Stops using a source (the env var's too), and keeps it for UNDO_DAYS so it can be switched back.
export async function unlinkSource(stored, kind, currentName) {
  const old = sourceUrl(stored, kind);
  if (!old) return;
  await put(kind, { off: true, since: new Date().toISOString(), previous: keep(old, currentName || stored[sourceKey(kind)]?.name) });
}

export async function undoSource(stored, kind) {
  const s = stored[sourceKey(kind)];
  if (!s?.previous || Date.parse(s.previous.until) < Date.now()) throw new Error('Nothing to switch back to.');
  await switchSource(stored, kind, s.previous.url, s.previous.name, s.name);
}

export const translationInfo = (t) => TRANSLATIONS[t] || TRANSLATIONS[DEFAULT_TRANSLATION];
