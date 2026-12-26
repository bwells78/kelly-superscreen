// Settings changed on the screen live in frame_settings. lib/config.js and the env vars are the defaults,
// so a fresh install works from Vercel's settings and the family's choices survive redeploys.
// The calendar and album links are kept here too, but only their name and last four characters ever leave the server.
import { sql } from './db.js';
import { HOUSEHOLD, TZ, HOME, UNITS, COUNTDOWNS } from './config.js';
import { DEFAULT_TRANSLATION, TRANSLATIONS } from './verses.js';
import { maskLink } from './calendar.js';

export const defaults = () => ({
  // at: when the choice was made (ms). One made during quiet hours holds until the next ones (public/js/look.js).
  appearance: { mode: 'auto', at: 0 },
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
  // The screen sends its own clock (the one quiet hours are judged by); a page that doesn't gets the server's.
  appearance: (v) => {
    const mode = oneOf(v.mode, ['light', 'auto', 'dark']);
    return prune({ mode, at: mode && (num(v.at, 1, Date.now() + 86400000) ?? Date.now()) });
  },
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
  return { set: !!url, from: s?.url ? 'screen' : url ? 'env' : 'none', name: url ? s?.name || '' : '', masked: maskLink(url), code: url ? s?.code || '' : '' };
}

// Only the link in use is kept, and only what was cached for it. A load that started before a switch or an unlink
// may still be running for the old link, so its cache rows are written by cacheForSource: one statement that writes
// only while that link is the one in use, under a lock that switching and unlinking take too. Whichever comes second
// sees the other: a write after the switch finds another link and writes nothing, and a switch after the write
// deletes the row with the rest of the old link's (see forget in api/index.js).
const lock = (kind) => sql`SELECT pg_advisory_xact_lock(hashtext(${`frame_source:${kind}`}))`;
const put = (kind, value) => sql`INSERT INTO frame_settings (key, value) VALUES (${sourceKey(kind)}, ${JSON.stringify(value)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated = now()`;

export const linkedValue = (url, name, code = '') => ({ url, name, code, since: new Date().toISOString() });
// Unlinked: no link at all, and the env var's isn't used either.
export const unlinkedValue = () => ({ off: true, since: new Date().toISOString() });

// after: queries (not yet run) that clear the old link's leftovers, in the same transaction.
export const switchSource = (kind, url, name, code = '', after = []) => sql.transaction([lock(kind), put(kind, linkedValue(url, name, code)), ...after]);
export const unlinkSource = (kind, after = []) => sql.transaction([lock(kind), put(kind, unlinkedValue()), ...after]);

// Writes a cache row for a calendar or album link, if that link is still the one in use (sourceUrl, in SQL).
// Returns whether it wrote.
export async function cacheForSource(kind, url, key, data) {
  const env = process.env[ENV[kind]] || '';
  const [, rows] = await sql.transaction([
    lock(kind),
    sql`INSERT INTO frame_cache (key, data, updated)
        SELECT ${key}, ${JSON.stringify(data)}::jsonb, now()
        WHERE COALESCE((SELECT CASE WHEN COALESCE((value->>'off')::boolean, false) THEN '' ELSE COALESCE(NULLIF(value->>'url', ''), ${env}::text) END
                        FROM frame_settings WHERE key = ${sourceKey(kind)}), ${env}::text) = ${url}::text
        ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated = now()
        RETURNING key`,
  ]);
  return rows.length > 0;
}

export const translationInfo = (t) => TRANSLATIONS[t] || TRANSLATIONS[DEFAULT_TRANSLATION];
