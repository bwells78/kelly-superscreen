// Single API function. vercel.json rewrites /api/<path> here as ?path=<path>.
import { timingSafeEqual, createHash } from 'node:crypto';
import { sql, cacheGet, cacheSet, cachedWithMeta, ensureSchema } from '../lib/db.js';
import { loadCalendar, eventsBetween, previewCalendar, todayInTz } from '../lib/calendar.js';
import { loadWeather } from '../lib/weather.js';
import { loadAlbum, previewAlbum, isLegacyAlbum } from '../lib/photos.js';
import { albumKey, listKey, albumRows, albumInfo, albumStep, albumPage, albumUrls, albumRefresh } from '../lib/album.js';
import { saveBirthdays, allBirthdays, deleteBirthday } from '../lib/birthdays.js';
import { buildCountdowns } from '../lib/countdowns.js';
import { listItems, addItem, toggleItem, deleteItem, clearChecked, useTodoist } from '../lib/lists.js';
import { loadSettings, saveSetting, sourceUrl, sourceInfo, switchSource, unlinkSource, cacheForSource } from '../lib/settings.js';
import { loadNote, saveNote } from '../lib/note.js';
import { verseFor, lookupVerse, builtInText, TRANSLATIONS } from '../lib/verses.js';
import { startPairing, pairingInfo, submitPairing, typedPairing, getPairing, savePreview, finishPairing, forgetLinks, cleanCode, KINDS, claimPhone, phoneSession, phoneChanged } from '../lib/pairing.js';
import { holidayOn } from '../public/js/holidays.js';
import { PEOPLE, USUALS } from '../lib/config.js';

const MIN = 60000;
const DAY = 86400000;
// Checking a link sent from a phone gets most of the function's 60 seconds: a big legacy album's first
// webstream can take iCloud about 50. What's left is for saving what it found.
const CHECK_BUDGET = 54000;
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function authorized(request) {
  const header = request.headers.get('authorization') || '';
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ''));
  return [process.env.FRAME_TOKEN, process.env.CRON_SECRET].filter(Boolean).some((secret) => {
    const expected = Buffer.from(secret);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const settle = async (p, fallback = null) => { try { return await p; } catch (err) { console.error(err.message); return fallback; } };
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// ── data loaders, cached in frame_cache ──────────────────────────────────────
const calKey = (url) => `cal:${hash(url)}`;
const EMPTY = { data: null, ok: false, updated: null };
// frame_cache, as lib/album.js uses it for one album. head() is an album's row without any photos (rows written
// before the photos were kept in parts held them all). Its rows are written only while it is the album in use.
const albumStore = (link) => ({
  head: async (key) => (await sql`SELECT data - 'photos' AS data FROM frame_cache WHERE key = ${key}`)[0]?.data ?? null,
  get: async (key) => (await sql`SELECT data FROM frame_cache WHERE key = ${key}`)[0]?.data ?? null,
  many: (keys) => sql`SELECT key, data FROM frame_cache WHERE key = ANY(${keys})`,
  // A few photos out of an album's list, picked out by the database: { host, items } (the whole list is half a megabyte).
  items: async (key, ids) => (await sql`
    SELECT data->>'host' AS host,
           COALESCE((SELECT jsonb_agg(i) FROM jsonb_array_elements(data->'items') AS i WHERE i->>'g' = ANY(${ids})), '[]'::jsonb) AS items
    FROM frame_cache WHERE key = ${key}`)[0] ?? null,
  set: (key, data) => cacheForSource('photos', link, key, data),
  drop: (prefix, keep) => sql`DELETE FROM frame_cache WHERE key LIKE ${`${prefix}%`} AND key NOT LIKE ${`${keep}%`}`,
});
// The state never waits longer than this for the calendar; after that it goes out with the copy cached before.
const STATE_WAIT = 8000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function calendarData(stored) {
  const url = sourceUrl(stored, 'calendar');
  if (!url) return EMPTY;
  const load = cachedWithMeta(calKey(url), 10 * MIN, () => loadCalendar(url), (key, data) => cacheForSource('calendar', url, key, data));
  const job = settle(load, { ...EMPTY, error: 'Couldn’t reach the calendar.' });
  const done = await Promise.race([job, sleep(STATE_WAIT).then(() => null)]);
  if (done) return done;
  const hit = await settle(cacheGet(calKey(url)));
  return hit ? { data: hit.data, updated: hit.updated, ok: true, loading: true } : { ...EMPTY, loading: true };
}

// The link check keeps a legacy album's list of photos, so "Use this album" doesn't wait for iCloud to list a big
// album a second time.
async function checkAlbum(url, deadline) {
  const saved = await cacheGet(listKey(url));
  return loadAlbum(url, { preview: true, deadline, list: saved?.data, onList: (list) => cacheSet(listKey(url), list) });
}

// The state only reads what is known about the album (lib/album.js): iCloud can take minutes over a big one, so
// its photos are loaded by calls of their own (album/load), which the screen makes when this says the album is due,
// and fetched by the screen with photos?gen=… when the generation in use changes. Their image addresses are short
// lived, and the screen asks for those it needs with photos/urls.
async function albumData(stored) {
  const url = sourceUrl(stored, 'photos');
  if (!url) return { ...EMPTY, gen: '', count: 0 };
  return albumInfo(await settle(albumStore(url).head(albumKey(url))), isLegacyAlbum(url));
}

// What a switch or an unlink clears, in its own transaction: everything cached for any other calendar or album than
// the one now in use (link; none after an unlink), and the links in finished pairings but the one just used (code).
function forget(kind, link = '', code = '') {
  if (kind === 'calendar') return [forgetLinks(kind, code), sql`DELETE FROM frame_cache WHERE key LIKE 'cal:%' AND key <> ${link ? calKey(link) : ''}::text`];
  const { keys, prefix } = link ? albumRows(link) : { keys: [], prefix: '' };
  return [forgetLinks(kind, code), sql`DELETE FROM frame_cache WHERE (key LIKE 'album:%' OR key LIKE 'albumlist:%' OR key LIKE 'albumpart:%')
    AND NOT (key = ANY(${keys}::text[]) OR (${prefix}::text <> '' AND key LIKE ${`${prefix}%`}))`];
}

function weatherData(settings) {
  const { lat, lon, tz } = settings.general.place;
  const units = settings.general.units;
  const dayLabel = (d) => holidayOn(d) || new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return settle(cachedWithMeta(`wx:${lat},${lon},${units}`, 15 * MIN, () => loadWeather({ lat, lon, tz, units, dayLabel })), EMPTY);
}

const customVerses = () => sql`SELECT id, ref, text, translation, who, show, to_char(show_date, 'YYYY-MM-DD') AS show_date, label
                               FROM frame_verses ORDER BY id`;
const flagRows = () => sql`SELECT kind, key FROM frame_flags WHERE kind IN ('photo', 'hidden')`;

function sources(stored, cal, album) {
  const c = sourceInfo(stored, 'calendar');
  const p = sourceInfo(stored, 'photos');
  return {
    calendar: { ...c, name: c.name || cal.data?.name || '', ok: cal.ok, checked: cal.updated, error: cal.ok ? '' : cal.error || '', loading: !!cal.loading },
    photos: { ...p, name: p.name || album.name || '', ok: album.ok, checked: album.updated, error: album.ok ? '' : album.error || '', count: album.count, gen: album.gen, progress: album.progress || null, loading: !!album.loading, due: !!album.due },
  };
}

async function state() {
  const { settings, stored } = await loadSettings();
  const tz = settings.general.place.tz;
  const today = todayInTz(tz);
  const [cal, album, weather, note, flags, custom, birthdays] = await Promise.all([
    calendarData(stored), albumData(stored), weatherData(settings),
    settle(loadNote(), { blocks: [], updated: null }), settle(flagRows(), []), settle(customVerses(), []), settle(allBirthdays(), []),
  ]);
  const verse = verseFor(today, settings.general.translation, custom, stored.verse_pin);
  return {
    version: VERSION, today, tz,
    people: PEOPLE,
    settings, sources: sources(stored, cal, album),
    translations: Object.entries(TRANSLATIONS).map(([id, t]) => ({ id, ...t })),
    events: cal.data ? eventsBetween(cal.data.events, addDays(today, -1), addDays(today, 15)) : [],
    weather: weather.data ? { ...weather.data, checked: weather.updated } : null,
    note,
    countdowns: buildCountdowns(today, { birthdays, countdowns: settings.countdowns }),
    birthdays: birthdays.map(({ name, month, day, year }) => ({ name, month, day, year })),
    flags: { fav: flags.filter((f) => f.kind === 'photo').map((f) => f.key), hidden: flags.filter((f) => f.kind === 'hidden').map((f) => f.key) },
    verse: { ...verse, fav: !!(await settle(sql`SELECT 1 FROM frame_flags WHERE kind = 'verse' AND key = ${verse.ref}`, [])).length },
  };
}

async function versesPage(from) {
  const { settings, stored } = await loadSettings();
  const today = todayInTz(settings.general.place.tz);
  const start = isYmd(from) && from <= today ? (from < addDays(today, -400) ? addDays(today, -400) : from) : addDays(today, -30);
  const [custom, favRows] = await Promise.all([customVerses(), sql`SELECT key, data FROM frame_flags WHERE kind = 'verse' ORDER BY created DESC`]);
  const t = settings.general.translation;
  const days = [];
  for (let d = today; d >= start; d = addDays(d, -1)) days.push(verseFor(d, t, custom, stored.verse_pin));
  const favs = new Set(favRows.map((r) => r.key));
  return {
    today, translation: TRANSLATIONS[t].abbr, pin: stored.verse_pin || null,
    days: days.map((v) => ({ ...v, fav: favs.has(v.ref) })),
    favorites: favRows.map((r) => ({ ref: r.key, text: builtInText(r.key, t) || r.data?.text || '', date: r.data?.date || '', kind: r.data?.kind || 'daily', fav: true })),
    ours: custom.map(({ id, ref, text, translation, who, show, show_date, label }) => ({ id, ref, text, translation, who, show, date: show_date, label })),
  };
}

// The phone (or the on-screen box) sent something: check it once and keep what it found.
// If iCloud was only slow, nothing is kept, so the screen can ask again (iCloud is usually quick the second time).
async function checkPairing(row, settings, deadline) {
  if (row.preview) return row.preview;
  let preview;
  try {
    if (row.kind === 'calendar') {
      const cal = await loadCalendar(row.value);
      await cacheSet(calKey(row.value), cal);
      preview = { ok: true, ...previewCalendar(cal) };
    } else if (row.kind === 'photos') {
      preview = { ok: true, ...previewAlbum(await checkAlbum(row.value, deadline)) };
    } else {
      preview = { ok: true, ...(await lookupVerse(row.value, settings.general.translation)), translation: TRANSLATIONS[settings.general.translation].abbr };
    }
  } catch (err) {
    if (err.slow) return { ok: false, slow: true, error: err.message };
    preview = { ok: false, error: err.message };
  }
  await savePreview(row.code, preview);
  return preview;
}

// The screen asks every few seconds, so this answers at once: "checking" once a link has arrived.
// The check itself runs in pair/check, which the screen calls once it sees "checking".
async function pairStatus(code, { check = false, deadline } = {}) {
  const row = await getPairing(code);
  if (!row) return { status: 'expired' };
  if (!row.submitted) return { status: new Date(row.expires) < new Date() ? 'expired' : 'waiting', expires: row.expires };
  const sent = { kind: row.kind, device: row.device, submitted: row.submitted };
  if (row.kind === 'settings') return { status: new Date(row.expires) < new Date() ? 'ended' : 'claimed', ...sent, changed: row.preview?.changed || '' };
  if (!row.preview && !check) return { status: 'checking', ...sent };
  const { settings } = row.preview ? {} : await loadSettings();
  const preview = row.preview || await checkPairing(row, settings, deadline);
  return { status: preview.ok ? 'found' : preview.slow ? 'slow' : 'error', ...sent, preview };
}

async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

async function geocode(query) {
  const q = String(query || '').trim().slice(0, 80);
  if (q.length < 2) return { places: [] };
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
  const j = res.ok ? await res.json() : {};
  return { places: (j.results || []).map((r) => ({ name: [r.name, r.admin1 || r.country].filter(Boolean).join(', '), country: r.country_code, lat: r.latitude, lon: r.longitude, tz: r.timezone })) };
}

// ── settings from a phone ────────────────────────────────────────────────────
// The phone page sees and changes only these settings, plus birthdays. Never the links, events or photos.
const PHONE_KEYS = ['general', 'screen', 'countdowns'];

async function phoneData(expires) {
  const { settings } = await loadSettings();
  const birthdays = await settle(allBirthdays(), []);
  return {
    today: todayInTz(settings.general.place.tz), expires,
    settings: { appearance: settings.appearance, general: settings.general, screen: settings.screen, countdowns: settings.countdowns },
    birthdays: birthdays.map(({ name, month, day, year }) => ({ name, month, day, year })),
    translations: Object.entries(TRANSLATIONS).map(([id, t]) => ({ id, ...t })),
  };
}

async function phoneRoute(path, request, url, POST) {
  await ensureSchema();
  if (path === 'phone/claim' && POST) {
    const { code } = await body(request);
    try {
      const { session, expires } = await claimPhone(code, request.headers.get('user-agent') || '');
      return json({ session, ...(await phoneData(expires)) });
    } catch (err) { return json({ error: err.message }, 400); }
  }
  const row = await phoneSession(request.headers.get('x-phone-session'));
  if (!row) return json({ error: 'This page has timed out. Scan the code on the screen again.' }, 401);
  const expires = new Date(row.expires).toISOString();
  if (path === 'phone/state' && !POST) return json(await phoneData(expires));
  if (path === 'phone/geocode' && !POST) return json(await geocode(url.searchParams.get('q')));
  if (path === 'phone/settings' && POST) {
    const { key, value } = await body(request);
    if (!PHONE_KEYS.includes(key)) return json({ error: 'bad setting' }, 400);
    await saveSetting(key, value);
    await phoneChanged(row.code);
    return json(await phoneData(expires));
  }
  if (path === 'phone/birthdays' && POST) {
    const b = await body(request);
    if (b.delete) await deleteBirthday(String(b.delete));
    if (Array.isArray(b.birthdays)) await saveBirthdays(b.birthdays);
    await phoneChanged(row.code);
    return json(await phoneData(expires));
  }
  if (path === 'phone/done' && POST) {
    await finishPairing(row.code);
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(request) {
    const started = Date.now();
    const url = new URL(request.url);
    const path = url.searchParams.get('path') || '';
    const POST = request.method === 'POST';
    if (path === 'version') return json({ version: VERSION });

    // The phone page: no key, only a short-lived code. It can send one value and learn nothing back.
    if (path === 'pair/info' || path === 'pair/submit') {
      try {
        await ensureSchema();
        if (path === 'pair/info') return json(await pairingInfo(url.searchParams.get('c')));
        if (!POST) return json({ error: 'not found' }, 404);
        const b = await body(request);
        return json(await submitPairing(b.code, b.value, request.headers.get('user-agent') || ''));
      } catch (err) { return json({ error: err.message }, 400); }
    }
    // The phone settings page: a session from a claimed code instead of the screen's key.
    if (path.startsWith('phone/')) {
      try { return await phoneRoute(path, request, url, POST); } catch (err) { console.error(err); return json({ error: err.message }, 400); }
    }

    if (!authorized(request)) return json({ error: 'unauthorized' }, 401);

    try {
      // List calls go straight to Todoist; skipping the schema check keeps them off the database.
      if (!(path.startsWith('items') && useTodoist())) await ensureSchema();
      if (path === 'state' && !POST) return json(await state());

      // ── shopping and to-do (the phone lists page) ──
      if (path === 'items' && !POST) return json({ items: await listItems() });
      // The phone lists page asks once when it opens; after that it refreshes with items alone.
      if (path === 'lists' && !POST) {
        const [{ settings }, items] = await Promise.all([loadSettings(), listItems()]);
        return json({ items, usuals: USUALS, name: settings.general.name });
      }
      if (path === 'items' && POST) {
        const { list, text } = await body(request);
        const clean = String(text || '').trim().slice(0, 120);
        if (!['shopping', 'todo'].includes(list) || !clean) return json({ error: 'bad item' }, 400);
        await addItem(list, clean); // no-op if it's already on the list
        return json({ items: await listItems() });
      }
      if (path === 'items/toggle' && POST) {
        await toggleItem(String((await body(request)).id));
        return json({ items: await listItems() });
      }
      if (path === 'items/clear' && POST) {
        const { list } = await body(request);
        if (!['shopping', 'todo'].includes(list)) return json({ error: 'bad list' }, 400);
        await clearChecked(list);
        return json({ items: await listItems() });
      }
      if (path === 'items/delete' && POST) {
        await deleteItem(String((await body(request)).id));
        return json({ items: await listItems() });
      }

      // ── the household note ──
      if (path === 'note' && POST) return json({ note: await saveNote((await body(request)).note) });

      // ── calendar ──
      if (path === 'calendar' && !POST) {
        const from = url.searchParams.get('from'), to = url.searchParams.get('to');
        if (!isYmd(from) || !isYmd(to) || from > to) return json({ error: 'bad range' }, 400);
        const { stored } = await loadSettings();
        const cal = await calendarData(stored);
        return json({ events: cal.data ? eventsBetween(cal.data.events, from, to) : [] });
      }

      // ── settings ──
      if (path === 'settings' && POST) {
        const { key, value } = await body(request);
        await saveSetting(String(key), value);
        return json(await state());
      }
      if (path === 'geocode' && !POST) return json(await geocode(url.searchParams.get('q')));

      // ── sending a link from a phone, checking it and switching ──
      if (path === 'pair/start' && POST) {
        const { kind } = await body(request);
        const { code, expires } = await startPairing(kind);
        return json({ code, expires, url: `${url.origin}/${kind === 'settings' ? 'phone' : 'pair'}?c=${code}` });
      }
      if (path === 'pair/status' && !POST) return json(await pairStatus(url.searchParams.get('c')));
      if (path === 'pair/check' && POST) return json(await pairStatus((await body(request)).code, { check: true, deadline: started + CHECK_BUDGET }));
      if (path === 'pair/typed' && POST) {
        const { kind, value } = await body(request);
        if (!KINDS.includes(kind) || kind === 'settings') return json({ error: 'bad kind' }, 400);
        try {
          const code = await typedPairing(kind, value);
          return json({ code, ...(await pairStatus(code)) });
        } catch (err) { return json({ status: 'error', preview: { ok: false, error: err.message } }); }
      }
      if (path === 'source/use' && POST) {
        const row = await getPairing(cleanCode((await body(request)).code));
        if (!row?.submitted || !row.preview?.ok || !['calendar', 'photos'].includes(row.kind)) return json({ error: 'Send the link again.' }, 400);
        const { stored } = await loadSettings();
        // Tapped again after it worked (or after its answer got lost): nothing more to do.
        if (sourceInfo(stored, row.kind).code === row.code) return json(await state());
        if (!row.value) return json({ error: 'Send the link again.' }, 400);
        await switchSource(row.kind, row.value, row.preview.name, row.code, forget(row.kind, row.value, row.code));
        await finishPairing(row.code);
        return json(await state());
      }
      // The screen loads the album's photos with this when the state says they're due, in the background, and
      // calls again for as long as the answer says there is more (see lib/album.js).
      if (path === 'album/load' && POST) {
        const { retry } = await body(request);
        const { stored } = await loadSettings();
        const u = sourceUrl(stored, 'photos');
        if (!u) return json({ changed: false });
        return json(await albumStep(u, albumStore(u), { started, retry: !!retry }));
      }
      // The photos in use, a few parts at a time. The screen asks when the state names a generation it doesn't have.
      if (path === 'photos' && !POST) {
        const { stored } = await loadSettings();
        const u = sourceUrl(stored, 'photos');
        if (!u) return json({ stale: true, gen: '' });
        return json(await albumPage(u, albumStore(u), url.searchParams.get('gen') || '', url.searchParams.get('from')));
      }
      // Image addresses for the photos the screen is about to show. iCloud's stop working after 20 minutes, so the
      // screen asks for a few at a time, when it needs them (the address book in public/js/photo-list.js).
      if (path === 'photos/urls' && POST) {
        const { ids } = await body(request);
        const { stored } = await loadSettings();
        const u = sourceUrl(stored, 'photos');
        if (!u) return json({ urls: {}, ttl: 0 });
        try {
          return json(await albumUrls(u, albumStore(u), ids));
        } catch (err) {
          console.error(`album addresses: ${err.message}`);
          return json({ error: err.message }, 502);
        }
      }
      if (path === 'source/unlink' && POST) {
        const { kind } = await body(request);
        if (!['calendar', 'photos'].includes(kind)) return json({ error: 'bad kind' }, 400);
        const { stored } = await loadSettings();
        if (sourceUrl(stored, kind)) await unlinkSource(kind, forget(kind));
        return json(await state());
      }

      // ── verses ──
      if (path === 'verses' && !POST) return json(await versesPage(url.searchParams.get('from')));
      if (path === 'verses/lookup' && POST) {
        const { settings } = await loadSettings();
        try {
          const found = await lookupVerse((await body(request)).ref, settings.general.translation);
          return json({ ...found, translation: TRANSLATIONS[settings.general.translation].abbr });
        } catch (err) { return json({ error: err.message }, 400); }
      }
      if (path === 'verses/fav' && POST) {
        const { ref, on, text, date, kind } = await body(request);
        if (!ref) return json({ error: 'missing ref' }, 400);
        if (on) await sql`INSERT INTO frame_flags (kind, key, data) VALUES ('verse', ${String(ref).slice(0, 60)}, ${JSON.stringify({ text: String(text || '').slice(0, 800), date, kind })}) ON CONFLICT DO NOTHING`;
        else await sql`DELETE FROM frame_flags WHERE kind = 'verse' AND key = ${ref}`;
        return json(await versesPage());
      }
      if (path === 'verses/pin' && POST) {
        const { ref, text, who, translation, on } = await body(request);
        const { settings } = await loadSettings();
        const today = todayInTz(settings.general.place.tz);
        const value = on ? { ref: String(ref).slice(0, 60), text: String(text || '').slice(0, 800), who: String(who || '').slice(0, 40), translation: String(translation || '').slice(0, 10), from: today, until: addDays(today, 6) } : null;
        if (value) await sql`INSERT INTO frame_settings (key, value) VALUES ('verse_pin', ${JSON.stringify(value)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated = now()`;
        else await sql`DELETE FROM frame_settings WHERE key = 'verse_pin'`;
        return json(await versesPage());
      }
      if (path === 'verses/add' && POST) {
        const b = await body(request);
        const ref = String(b.ref || '').trim().slice(0, 60), text = String(b.text || '').trim().slice(0, 800);
        const show = ['mix', 'date', 'today'].includes(b.show) ? b.show : 'mix';
        if (!ref || !text) return json({ error: 'Look up a verse first.' }, 400);
        if (show !== 'mix' && !isYmd(b.date)) return json({ error: 'Pick a date.' }, 400);
        await sql`INSERT INTO frame_verses (ref, text, translation, who, show, show_date, label)
                  VALUES (${ref}, ${text}, ${String(b.translation || '').slice(0, 10)}, ${String(b.who || '').slice(0, 40)}, ${show}, ${show === 'mix' ? null : b.date}, ${String(b.label || '').slice(0, 60) || null})`;
        return json(await versesPage());
      }
      if (path === 'verses/delete' && POST) {
        await sql`DELETE FROM frame_verses WHERE id = ${Number((await body(request)).id)}`;
        return json(await versesPage());
      }

      // ── photos ──
      if (path === 'photos/flag' && POST) {
        const { id, kind, on } = await body(request);
        if (!['photo', 'hidden'].includes(kind) || !id) return json({ error: 'bad flag' }, 400);
        if (on) await sql`INSERT INTO frame_flags (kind, key) VALUES (${kind}, ${String(id).slice(0, 80)}) ON CONFLICT DO NOTHING`;
        else await sql`DELETE FROM frame_flags WHERE kind = ${kind} AND key = ${String(id)}`;
        const rows = await flagRows();
        return json({ fav: rows.filter((f) => f.kind === 'photo').map((f) => f.key), hidden: rows.filter((f) => f.kind === 'hidden').map((f) => f.key) });
      }

      // ── birthdays ──
      if (path === 'birthdays' && !POST) return json({ birthdays: await allBirthdays() });
      if (path === 'birthdays' && POST) {
        const b = await body(request);
        if (b.delete) await deleteBirthday(String(b.delete));
        if (Array.isArray(b.birthdays)) await saveBirthdays(b.birthdays);
        return json(await state());
      }

      if (path === 'refresh' && POST) {
        const { settings, stored } = await loadSettings();
        const { lat, lon } = settings.general.place;
        const keys = [`wx:${lat},${lon},${settings.general.units}`];
        const cal = sourceUrl(stored, 'calendar');
        const album = sourceUrl(stored, 'photos');
        if (cal) keys.push(calKey(cal));
        await sql`DELETE FROM frame_cache WHERE key = ANY(${keys})`;
        // The album keeps its photos until album/load has new ones: it's only marked as due.
        if (album) await albumRefresh(album, albumStore(album));
        return json(await state());
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: err.message }, 500);
    }
  },
};
