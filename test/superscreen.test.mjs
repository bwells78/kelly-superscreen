// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFeed, normalizeFeedUrl, maskLink, eventsBetween, previewCalendar } from '../lib/calendar.js';
import { verseFor, builtInText, normalizeRef, TRANSLATIONS, DEFAULT_TRANSLATION } from '../lib/verses.js';
import { nextOccurrence, birthdayLabel, buildCountdowns } from '../lib/countdowns.js';
import { holidayOn, upcomingHolidays } from '../public/js/holidays.js';
import { checkValue, deviceName, cleanCode, KINDS } from '../lib/pairing.js';
import { albumToken, isCloudKitAlbumToken, isLegacyAlbumToken, usesLegacySharedStreams, loadAlbum, legacyList, legacyPhotos, relistAlbum, sameList, isLegacyAlbum, ICLOUD_BUDGET, URL_BATCH, THUMB_SIDE, LIST_FORMAT } from '../lib/photos.js';
import { albumStep, albumInfo, albumPage, albumUrls, albumRefresh, albumKey, listKey, PART, PAGE, MAX_FAILS, URLS_MAX } from '../lib/album.js';
import { photoList } from '../public/js/photo-list.js';
import { tintOf, accentFor, toRgb, mix, contrast } from '../public/js/accent.js';
import { cleanNote, sameNote, noteText, noteHtml, readNote } from '../public/js/note.js';
import { quietStart, lookAt, nextChange, nextMode, lookLine } from '../public/js/look.js';
import { keyFrom } from '../public/shared.js';
import { withDefaults, sourceUrl, sourceInfo, linkedValue, unlinkedValue } from '../lib/settings.js';
import { SCHEMA } from '../lib/db.js';

const NOW = Date.parse('2026-12-23T20:00:00Z');
const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', 'X-WR-CALNAME:Kelly Family',
  'BEGIN:VEVENT', 'UID:a1', 'DTSTAMP:20261201T000000Z', 'DTSTART:20261224T160000Z', 'DTEND:20261224T170000Z',
  'SUMMARY:Publix pickup', 'DESCRIPTION:Door code 4411', 'LOCATION:2 Main St', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a2', 'DTSTAMP:20261201T000000Z', 'DTSTART;VALUE=DATE:20261221', 'DTEND;VALUE=DATE:20270105', 'SUMMARY:Winter break', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a3', 'DTSTAMP:20261201T000000Z', 'DTSTART:20261227T150000Z', 'DTEND:20261227T160000Z', 'RRULE:FREQ=WEEKLY;COUNT=3', 'SUMMARY:Church', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a4', 'DTSTAMP:20261201T000000Z', 'DTSTART:20261228T150000Z', 'DTEND:20261228T160000Z', 'SUMMARY:Declined: Budget review', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('a calendar feed keeps titles and times, and nothing else', () => {
  const cal = parseFeed(ICS, NOW);
  assert.equal(cal.name, 'Kelly Family');
  for (const e of cal.events) assert.deepEqual(Object.keys(e).sort(), ['allDay', 'end', 'id', 'start', 'title']);
  assert.ok(!JSON.stringify(cal).includes('Door code'), 'event notes must never reach the screen');
  assert.ok(!JSON.stringify(cal).includes('Main St'), 'locations must never reach the screen');
});

test('repeating events expand, declined ones are dropped', () => {
  const titles = parseFeed(ICS, NOW).events.map((e) => e.title);
  assert.equal(titles.filter((t) => t === 'Church').length, 3);
  assert.ok(!titles.some((t) => /Declined/.test(t)));
});

test('an event with no title, or only spaces for one, is called Busy', () => {
  const event = (uid, summary) => ['BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20261201T000000Z', 'DTSTART:20261224T160000Z', 'DTEND:20261224T170000Z', ...summary, 'END:VEVENT'];
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...event('b1', []), ...event('b2', ['SUMMARY:   ']), ...event('b3', ['SUMMARY:']), 'END:VCALENDAR'].join('\r\n');
  assert.deepEqual(parseFeed(ics, NOW).events.map((e) => e.title), ['Busy', 'Busy', 'Busy']);
});

test('all-day end dates are exclusive', () => {
  const { events } = parseFeed(ICS, NOW);
  const brk = events.find((e) => e.title === 'Winter break');
  assert.deepEqual([brk.allDay, brk.start, brk.end], [true, '2026-12-21', '2027-01-05']);
  assert.ok(eventsBetween(events, '2027-01-04', '2027-01-04').includes(brk));
  assert.ok(!eventsBetween(events, '2027-01-05', '2027-01-05').includes(brk));
});

test('webcal links are fetched over https, and only their last four characters are shown', () => {
  assert.equal(normalizeFeedUrl(' webcal://p55-caldav.icloud.com/published/2/abc '), 'https://p55-caldav.icloud.com/published/2/abc');
  assert.equal(maskLink('webcal://p55-caldav.icloud.com/published/2/abcd7Qk2'), 'link ending 7Qk2');
  assert.equal(maskLink(''), '');
});

test('the calendar preview shows the name, a count and the next three timed events', () => {
  const pv = previewCalendar(parseFeed(ICS, NOW), NOW);
  assert.equal(pv.name, 'Kelly Family');
  assert.deepEqual(pv.next.map((e) => e.title), ['Publix pickup', 'Church', 'Church']);
  assert.ok(pv.count >= 4);
});

test('shared album links parse legacy and CloudKit forms', () => {
  assert.equal(albumToken('https://www.icloud.com/sharedalbum/#B0aGWZuqDGmHnU'), 'B0aGWZuqDGmHnU');
  assert.equal(albumToken('https://www.icloud.com/sharedalbum/de-de/#B0aGWZuqDGmHnU'), 'B0aGWZuqDGmHnU');
  assert.equal(albumToken('https://www.icloud.com/sharedalbum/#08cAbCdEfGhIjKlMnOp-QrS_t'), '08cAbCdEfGhIjKlMnOp-QrS_t');
  assert.equal(albumToken('https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t'), '08cAbCdEfGhIjKlMnOp-QrS_t');
  assert.equal(albumToken('https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t/'), '08cAbCdEfGhIjKlMnOp-QrS_t');
  assert.equal(albumToken('https://example.com/album'), null);
  assert.ok(isCloudKitAlbumToken('08cAbCdEfGhIjKlMnOp-QrS_t'));
  assert.ok(!isCloudKitAlbumToken('B0aGWZuqDGmHnU'));
  assert.ok(!isCloudKitAlbumToken('08cAbCdEfGhIjKlMnOp-QrS_txxx'));
  assert.ok(isLegacyAlbumToken('B0aGWZuqDGmHnU'));
  assert.ok(!isLegacyAlbumToken('08cAbCdEfGhIjKlMnOp-QrS_t'));
  assert.ok(!isLegacyAlbumToken('Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1Ll2Mm3Nn4Oo5Pp6Qq7Rr8Ss9Tt0Uu1Vv2Ww3'));
  assert.equal(albumToken('https://share.icloud.com/photos/08cAbCdEfGhIjKlMnOp-QrS_t'), '08cAbCdEfGhIjKlMnOp-QrS_t');
  const longTok = 'Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1Ll2Mm3Nn4Oo5Pp6Qq7Rr8Ss9Tt0Uu1Vv2Ww3';
  assert.ok(usesLegacySharedStreams(`https://www.icloud.com/sharedalbum/#${longTok}`, longTok));
  assert.ok(!usesLegacySharedStreams('https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t', '08cAbCdEfGhIjKlMnOp-QrS_t'));
});

// A pretend iCloud sharedstreams server for a big legacy album (made-up token, no real album).
const FAKE_ALBUM = 'https://www.icloud.com/sharedalbum/#B0zFAKEALBUM01';
function fakeStream(n, { name = 'Big album' } = {}) {
  const photos = Array.from({ length: n }, (_, i) => ({
    photoGuid: `g${i}`, dateCreated: new Date(Date.UTC(2020, 0, 1) + i * 3600000).toISOString(), contributorFirstName: 'Ann',
    derivatives: { 342: { checksum: `t${i}`, width: '342', height: '256' }, 2048: { checksum: `f${i}`, width: '2048', height: '1536' } },
  }));
  photos.push({ photoGuid: 'vid', mediaAssetType: 'video', derivatives: { 1: { checksum: 'v', width: '640', height: '360' } } });
  return { streamName: name, streamCtag: 'c1', photos };
}
// hang: true (every call), or 'webstream' or 'webasseturls' (only those) never answers. refuse(req) can answer a
// request for image addresses with an HTTP status instead. The addresses it gives last 20 minutes, as iCloud's do.
function fakeICloud({ photos = 1200, hang = false, refuse = null, ttl = 20 * 60000 } = {}) {
  const calls = [];
  const fetch = async (url, { body, signal }) => {
    const path = url.split('/').pop();
    const req = JSON.parse(body);
    calls.push({ path, req });
    if (hang === true || hang === path) {
      // AbortSignal.timeout doesn't keep Node running by itself; a request in flight would.
      const alive = setTimeout(() => {}, 60000);
      return new Promise((_, reject) => signal.addEventListener('abort', () => { clearTimeout(alive); reject(signal.reason); }));
    }
    const reply = (data) => new Response(JSON.stringify(data), { status: 200 });
    if (path === 'webstream') return reply(fakeStream(photos));
    const status = refuse?.(req);
    if (status) return new Response('{}', { status });
    const items = {};
    for (const g of req.photoGuids) {
      const i = g.slice(1);
      if (!(Number(i) < photos)) continue; // not in the album
      for (const c of [`t${i}`, `f${i}`]) items[c] = { url_location: 'cvws.icloud-content.com', url_path: `/${c}.jpg`, url_expiry: new Date(Date.now() + ttl).toISOString() };
    }
    return reply({ items, locations: { 'cvws.icloud-content.com': { scheme: 'https', hosts: ['cvws.icloud-content.com'] } } });
  };
  return { calls, fetch };
}
async function withFetch(fake, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test('a big legacy album: the check keeps its list, so using it only asks for image addresses', async () => {
  const icloud = fakeICloud({ photos: 1200 });
  const kept = [];
  const preview = await withFetch(icloud, () => loadAlbum(FAKE_ALBUM, { preview: true, onList: (l) => kept.push(l) }));
  assert.equal(preview.count, 1200);
  assert.equal(preview.photos.length, 3);
  assert.equal(preview.photos[0].id, 'g1199', 'newest first');
  assert.deepEqual(icloud.calls.map((c) => c.path), ['webstream', 'webasseturls']);
  assert.equal(icloud.calls[1].req.photoGuids.length, 3);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].items.length, 1200, 'videos are left out');

  // With the list kept, nothing lists the album a second time: only image addresses are asked for, in small requests.
  const use = fakeICloud({ photos: 1200 });
  const album = await withFetch(use, () => loadAlbum(FAKE_ALBUM, { list: kept[0], onList: () => assert.fail('list unchanged') }));
  assert.equal(use.calls.length, 1200 / URL_BATCH);
  assert.ok(use.calls.every((c) => c.path === 'webasseturls' && c.req.photoGuids.length <= URL_BATCH));
  assert.equal(album.photos.length, 1200);
  assert.equal(album.name, 'Big album');
  assert.deepEqual(Object.keys(album.photos[0]).sort(), ['by', 'd', 'h', 'id', 't', 'u', 'w']);
  assert.equal(album.photos[0].u, 'https://cvws.icloud-content.com/f1199.jpg');
  assert.equal(album.photos[0].t, 'https://cvws.icloud-content.com/t1199.jpg');
});

test('a legacy album is listed again only when the screen asks, whole, and an empty answer keeps the photos', async () => {
  const old = { ...legacyList(fakeStream(5), 'p99-sharedstreams.icloud.com'), at: Date.now() - 3600000 };
  // A refresh never lists the album: it only asks for addresses, or says the photos are still loading.
  const none = fakeICloud();
  await assert.rejects(withFetch(none, () => loadAlbum(FAKE_ALBUM, {})), (err) => err.slow === true);
  assert.equal(none.calls.length, 0);
  const refresh = fakeICloud({ photos: 5 });
  assert.equal((await withFetch(refresh, () => loadAlbum(FAKE_ALBUM, { list: old }))).photos.length, 5);
  assert.deepEqual(refresh.calls.map((c) => c.path), ['webasseturls']);

  assert.ok(isLegacyAlbum(FAKE_ALBUM));
  assert.ok(!isLegacyAlbum('https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t'));
  const changed = fakeICloud({ photos: 8 });
  const list = await withFetch(changed, () => relistAlbum(FAKE_ALBUM, old));
  assert.equal(list.items.length, 8);
  assert.ok(!sameList(list, old));
  assert.ok(sameList(list, { ...list, at: 0 }));
  // Sending the last streamCtag makes iCloud answer later whole-list requests with no photos, so it never is.
  assert.equal(changed.calls[0].req.streamCtag, null);

  const empty = fakeICloud({ photos: 0 });
  assert.equal(await withFetch(empty, () => relistAlbum(FAKE_ALBUM, old)), old);
});

// iCloud makes each photo a thumbnail 342 pixels on its longer side and a full-size picture about 2048. Chosen by
// width, a portrait photo's thumbnail (257 wide) was passed over, and half of a real album's "thumbnails" were the
// 1-2 MB full-size pictures.
test('a thumbnail is chosen by its shorter side, so every shape gets one that is small and still sharp', () => {
  const stream = (shapes) => ({ streamName: 'Shapes', photos: shapes.map(([tw, th, fw, fh], i) => ({
    photoGuid: `g${i}`, dateCreated: new Date(Date.UTC(2020, 0, 1) + i * 3600000).toISOString(),
    derivatives: { a: { checksum: `t${i}`, width: String(tw), height: String(th) }, b: { checksum: `f${i}`, width: String(fw), height: String(fh) } },
  })) });
  const shapes = {
    landscape: [342, 256, 2048, 1536], portrait: [257, 342, 1537, 2049], square: [342, 342, 2048, 2048],
    phone: [192, 342, 1152, 2048], wide: [342, 128, 2048, 768], panorama: [342, 86, 4096, 1024], tiny: [100, 75, 100, 75],
  };
  const items = Object.fromEntries(Object.keys(shapes).map((name, i) => [name, legacyList(stream(Object.values(shapes)), 'h').items.find((p) => p.g === `g${i}`)]));
  for (const name of ['landscape', 'portrait', 'square', 'phone', 'wide']) assert.equal(items[name].t[0], 't', `${name}: the thumbnail`);
  // Too thin for the thumbnail to fill a 152×128 tile without being enlarged: the full-size picture, as before.
  assert.equal(items.panorama.t, items.panorama.f);
  assert.equal(items.tiny.t, items.tiny.f, 'one picture: that one');
  // Whatever is picked fills the biggest boxes a thumbnail is drawn in (Settings' tiles, 152×128, and the library's,
  // 134×134, cropped to fill) without being enlarged more than a little.
  assert.equal(THUMB_SIDE, 128);
  for (const [name, [tw, th, fw, fh]] of Object.entries(shapes)) {
    const [w, h] = items[name].t[0] === 't' ? [tw, th] : [fw, fh];
    for (const [bw, bh] of [[152, 128], [134, 134]]) if (name !== 'tiny') assert.ok(Math.max(bw / w, bh / h) <= 1.05, `${name}: sharp in ${bw}×${bh}`);
  }
  assert.equal(items.portrait.w, 1537, 'the size is still the full-size picture’s');
});

test('a list saved by the old thumbnail choice is rebuilt once, beside the photos in use, and never again', async () => {
  const N = 1400;
  const HOUR = 3600000;
  const store = memoryStore();
  const key = albumKey(FAKE_ALBUM);
  // What the old choice saved: no format number, and (here, for every photo) the full-size picture as the thumbnail.
  const fresh = legacyList(fakeStream(N), 'p99-sharedstreams.icloud.com');
  const { v, ...unversioned } = fresh;
  assert.equal(v, LIST_FORMAT);
  const old = { ...unversioned, at: Date.now() - 2 * HOUR, items: fresh.items.map((p) => ({ ...p, t: p.f })) };
  assert.ok(!sameList(fresh, old) && !sameList(fresh, { ...old, items: fresh.items }), 'the thumbnails or the format alone count');
  await store.set(listKey(FAKE_ALBUM), old);
  await loadUntilDone(FAKE_ALBUM, store, fakeICloud({ photos: N, hang: 'webstream' }));
  const gen1 = albumInfo(await store.head(key), true).gen;
  assert.equal((await allPhotos(FAKE_ALBUM, store, gen1))[0].t, 'https://cvws.icloud-content.com/f1399.jpg');
  const age = async (ms) => { const m = await store.get(key); m.list.at -= ms; m.list.tried -= ms; await store.set(key, m); };

  // iCloud answers with no photos: the saved list is kept, nothing is rebuilt, and it isn't asked again until due.
  await age(HOUR);
  const empty = fakeICloud({ photos: 0 });
  assert.deepEqual(await loadUntilDone(FAKE_ALBUM, store, empty), [{ changed: false }]);
  assert.deepEqual(await loadUntilDone(FAKE_ALBUM, store, empty), [{ changed: false }]);
  assert.equal(empty.calls.length, 1);
  assert.equal(albumInfo(await store.head(key), true).due, false);

  // At the next look the list counts as changed. The rebuild is cut off after each part (each call started 40 s
  // ago, past its soft limit); every part is asked for once, and the photos in use stay until it is whole.
  await age(HOUR);
  const icloud = fakeICloud({ photos: N });
  assert.deepEqual(await withFetch(icloud, () => albumStep(FAKE_ALBUM, store)), { more: true });
  const steps = [];
  for (let i = 0; i < 10; i++) {
    const r = await withFetch(icloud, () => albumStep(FAKE_ALBUM, store, { started: Date.now() - 40000 }));
    steps.push(r);
    if (!r.more) break;
    const mid = albumInfo(await store.head(key), true);
    assert.deepEqual([mid.ok, mid.gen, mid.count, mid.due], [true, gen1, N, true], 'the photos in use stay');
    assert.equal((await allPhotos(FAKE_ALBUM, store, gen1)).length, N);
  }
  assert.deepEqual(steps.map((s) => s.done ?? s.count), [PART, 2 * PART, N]);
  assert.deepEqual(steps.pop(), { changed: true, count: N });
  assert.equal(icloud.calls.filter((c) => c.path === 'webstream').length, 1);
  assert.equal(icloud.calls.filter((c) => c.path === 'webasseturls').reduce((n, c) => n + c.req.photoGuids.length, 0), N, 'no part asked for twice');
  const gen2 = albumInfo(await store.head(key), true).gen;
  assert.notEqual(gen2, gen1);
  assert.equal((await allPhotos(FAKE_ALBUM, store, gen2))[0].t, 'https://cvws.icloud-content.com/t1399.jpg');
  assert.equal((await store.get(listKey(FAKE_ALBUM))).v, LIST_FORMAT);

  // Looked at again later, the same album is the same list: nothing is rebuilt.
  await age(HOUR);
  const again = fakeICloud({ photos: N });
  assert.deepEqual(await loadUntilDone(FAKE_ALBUM, store, again), [{ changed: false }]);
  assert.deepEqual(again.calls.map((c) => c.path), ['webstream']);
  assert.equal(albumInfo(await store.head(key), true).gen, gen2);
});

test('checking an album gives up before the function’s time limit, with an error worth retrying', async () => {
  const slow = fakeICloud({ hang: true });
  const started = Date.now();
  await assert.rejects(withFetch(slow, () => loadAlbum(FAKE_ALBUM, { preview: true, deadline: Date.now() + 1500 })), (err) => err.slow === true && /slow/.test(err.message));
  assert.ok(Date.now() - started < 3000);
  assert.ok(ICLOUD_BUDGET < 60000);
  const photos = legacyPhotos(legacyList(fakeStream(2), 'h').items, {}).photos;
  assert.equal(photos.length, 0, 'a photo without an address is left out');
});

// The accent is read from the photo's pixels, which takes a fetch() of the thumbnail from iCloud's image host and
// an image made from the answer (a blob: address). The page's Content-Security-Policy decides whether either may
// happen at all: while they were missing from it, the accent stayed orange on every photo in production, and only
// there (backdrop.js then falls back to a picture it can draw but not read).
test('the page may read a photo’s colours: the Content-Security-Policy allows the fetch and the blob', () => {
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const directive = (name) => csp.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name);
  const connect = directive('connect-src');
  assert.ok(connect, 'connect-src is set');
  assert.ok(connect.includes("'self'"));
  assert.ok(connect.includes('https://*.icloud-content.com'), 'iCloud’s image host may be fetched from');
  assert.ok(!connect.includes('*') && !connect.includes('https:'), 'and nothing wider than that');
  assert.ok(directive('img-src').includes('blob:'), 'the fetched thumbnail may be made into an image');
});

// frame_cache in memory, as lib/album.js uses it.
function memoryStore() {
  const rows = new Map();
  const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
  return {
    rows,
    head: async (key) => { const v = copy(rows.get(key)); if (v) delete v.photos; return v; },
    get: async (key) => copy(rows.get(key)),
    many: async (keys) => keys.filter((k) => rows.has(k)).map((key) => ({ key, data: copy(rows.get(key)) })),
    items: async (key, ids) => { const l = rows.get(key); return l ? copy({ host: l.host, items: l.items.filter((p) => ids.includes(p.g)) }) : null; },
    set: async (key, data) => { rows.set(key, copy(data)); },
    drop: async (prefix, keep) => { for (const k of [...rows.keys()]) if (k.startsWith(prefix) && !k.startsWith(keep)) rows.delete(k); },
  };
}
// Calls album/load the way the screen does: again and again while the answer says there's more.
// ago: how long before each call its request started (to stand at the edge of a time limit).
async function loadUntilDone(url, store, icloud, { limit = 40, ago = 0, retry = false } = {}) {
  const answers = [];
  for (let i = 0; i < limit; i++) {
    const r = await withFetch(icloud, () => albumStep(url, store, { started: Date.now() - ago, retry }));
    answers.push(r);
    if (!r.more) break;
  }
  return answers;
}
async function allPhotos(url, store, gen) {
  const out = [];
  for (let from = 0; from != null;) {
    const page = await albumPage(url, store, gen, from);
    assert.ok(!page.stale);
    out.push(...page.photos);
    from = page.next;
  }
  return out;
}

test('a 3,736-photo album loads in steps that each keep what they got, and the state never carries its photos', async () => {
  const N = 3736;
  const store = memoryStore();
  const icloud = fakeICloud({ photos: N });
  // Linked before lists were kept: the first step lists the album, the next ones fetch addresses.
  assert.deepEqual(albumInfo(await store.head(albumKey(FAKE_ALBUM)), true), { name: '', gen: '', count: 0, updated: null, ok: false, loading: true, error: '', progress: null, due: true });
  const first = await withFetch(icloud, () => albumStep(FAKE_ALBUM, store));
  assert.deepEqual(first, { more: true, done: 0, total: N });
  assert.equal((await store.get(listKey(FAKE_ALBUM))).items.length, N);

  const answers = await loadUntilDone(FAKE_ALBUM, store, icloud);
  assert.deepEqual(answers.pop(), { changed: true, count: N });
  assert.equal(icloud.calls.filter((c) => c.path === 'webstream').length, 1, 'listed once');
  const asked = icloud.calls.filter((c) => c.path === 'webasseturls');
  assert.ok(asked.every((c) => c.req.photoGuids.length <= URL_BATCH), 'small requests');
  assert.equal(asked.reduce((n, c) => n + c.req.photoGuids.length, 0), N, 'every photo asked for exactly once');

  const info = albumInfo(await store.head(albumKey(FAKE_ALBUM)), true);
  assert.deepEqual([info.ok, info.loading, info.count, info.due, info.error, info.progress], [true, false, N, false, '', null]);
  assert.ok(JSON.stringify(info).length < 400, 'what the state carries about the album is small');

  // The screen fetches the photos a few parts at a time; no answer is anywhere near 4.5 MB.
  const page = await albumPage(FAKE_ALBUM, store, info.gen, 0);
  assert.equal(page.photos.length, PART * PAGE);
  assert.equal(page.next, PAGE);
  const photos = await allPhotos(FAKE_ALBUM, store, info.gen);
  assert.equal(photos.length, N);
  assert.equal(new Set(photos.map((p) => p.id)).size, N);
  assert.equal(photos[0].id, `g${N - 1}`, 'newest first');
  assert.equal(photos[N - 1].u, 'https://cvws.icloud-content.com/f0.jpg');
  assert.deepEqual(await albumPage(FAKE_ALBUM, store, 'older', 0), { stale: true, gen: info.gen });

  // Nothing is due, so another call asks iCloud for nothing.
  const before = icloud.calls.length;
  assert.deepEqual(await withFetch(icloud, () => albumStep(FAKE_ALBUM, store)), { changed: false });
  assert.equal(icloud.calls.length, before);
});

test('a step that runs out of time keeps its progress, and the next one carries on from there', async () => {
  const N = 2300;
  const store = memoryStore();
  await store.set(listKey(FAKE_ALBUM), legacyList(fakeStream(N), 'p99-sharedstreams.icloud.com'));
  const icloud = fakeICloud({ photos: N });
  // A request that started 12 s ago is past the first load's soft limit (11 s): it still does one part.
  const one = await withFetch(icloud, () => albumStep(FAKE_ALBUM, store, { started: Date.now() - 12000 }));
  assert.deepEqual(one, { more: true, done: PART, total: N });
  const mid = albumInfo(await store.head(albumKey(FAKE_ALBUM)), true);
  assert.deepEqual([mid.loading, mid.ok, mid.count, mid.gen], [true, false, 0, '']);
  assert.deepEqual(mid.progress, { done: PART, total: N });
  const two = await withFetch(icloud, () => albumStep(FAKE_ALBUM, store, { started: Date.now() - 12000 }));
  assert.deepEqual(two, { more: true, done: 2 * PART, total: N });
  const rest = await loadUntilDone(FAKE_ALBUM, store, icloud);
  assert.deepEqual(rest.pop(), { changed: true, count: N });
  assert.equal(icloud.calls.filter((c) => c.path === 'webstream').length, 0, 'the list the check kept is used');
  assert.equal(icloud.calls.reduce((n, c) => n + c.req.photoGuids.length, 0), N, 'no part is asked for twice');
});

test('an album that can’t load says so instead of loading for ever, and picks up again when iCloud answers', async () => {
  const N = 700;
  const store = memoryStore();
  await store.set(listKey(FAKE_ALBUM), legacyList(fakeStream(N), 'p99-sharedstreams.icloud.com'));
  // iCloud never answers. Each step gives up inside its time and asks for smaller requests next time.
  const down = fakeICloud({ hang: true });
  const started = Date.now();
  const tries = await loadUntilDone(FAKE_ALBUM, store, down, { ago: 44500 });
  assert.ok(Date.now() - started < 8000, 'no step waits past the hard limit');
  assert.equal(tries.length, MAX_FAILS);
  assert.deepEqual(tries.map((t) => t.more), [true, true, false]);
  assert.equal(tries[2].failed, true);
  const sizes = down.calls.map((c) => c.req.photoGuids.length);
  assert.ok(sizes[sizes.length - 1] < sizes[0], 'later tries ask for fewer photos at a time');
  const info = albumInfo(await store.head(albumKey(FAKE_ALBUM)), true);
  assert.deepEqual([info.loading, info.ok, info.due], [false, false, true]);
  assert.match(info.error, /iCloud took too long/);

  // The screen tries again later (or someone taps Try again): iCloud answers, and the error goes.
  const up = fakeICloud({ photos: N });
  const again = await loadUntilDone(FAKE_ALBUM, store, up, { retry: true });
  assert.deepEqual(again.pop(), { changed: true, count: N });
  const ok = albumInfo(await store.head(albumKey(FAKE_ALBUM)), true);
  assert.deepEqual([ok.ok, ok.error, ok.count], [true, '', N]);

  // An album that was made private: a real error is shown at once, not after three tries.
  const gone = memoryStore();
  await gone.set(listKey(FAKE_ALBUM), legacyList(fakeStream(5), 'p99-sharedstreams.icloud.com'));
  const priv = await loadUntilDone(FAKE_ALBUM, gone, fakeICloud({ refuse: () => 404 }));
  assert.equal(priv.length, 1);
  assert.equal(priv[0].failed, true);
  assert.match(albumInfo(await gone.head(albumKey(FAKE_ALBUM)), true).error, /isn’t shared publicly/);

  // iCloud refusing big requests: the same part is asked for again in smaller ones, and the album loads.
  const picky = memoryStore();
  await picky.set(listKey(FAKE_ALBUM), legacyList(fakeStream(300), 'p99-sharedstreams.icloud.com'));
  const small = fakeICloud({ photos: 300, refuse: (req) => (req.photoGuids.length > 50 ? 413 : 0) });
  const got = await loadUntilDone(FAKE_ALBUM, picky, small);
  assert.deepEqual(got.pop(), { changed: true, count: 300 });
});

test('a refresh builds beside the photos in use and swaps when complete; a slow list never holds photos up', async () => {
  const store = memoryStore();
  const HOUR = 3600000;
  const old = { ...legacyList(fakeStream(600), 'p99-sharedstreams.icloud.com'), at: Date.now() - 2 * HOUR };
  await store.set(listKey(FAKE_ALBUM), old);
  // The list is two hours old and iCloud won't list the album, but the addresses still come: photos first.
  const noList = fakeICloud({ photos: 600, hang: 'webstream' });
  const loaded = await loadUntilDone(FAKE_ALBUM, store, noList);
  assert.deepEqual(loaded[0], { changed: true, count: 600 });
  assert.ok(noList.calls.every((c) => c.path === 'webasseturls'));
  const gen1 = albumInfo(await store.head(albumKey(FAKE_ALBUM)), true).gen;

  // Later the list is due. iCloud is slow twice: the photos in use stay, nothing is reported, and it isn't asked
  // again until the list is next due.
  const key = albumKey(FAKE_ALBUM);
  const age = async (ms) => { const m = await store.get(key); m.list.at -= ms; m.list.tried -= ms; await store.set(key, m); };
  await age(HOUR);
  assert.equal(albumInfo(await store.head(key), true).due, true);
  const slowList = fakeICloud({ hang: 'webstream' });
  const slow = await loadUntilDone(FAKE_ALBUM, store, slowList, { ago: 51500 });
  assert.deepEqual(slow, [{ more: true }, { changed: false }]);
  const after = albumInfo(await store.head(key), true);
  assert.deepEqual([after.ok, after.error, after.due, after.gen], [true, '', false, gen1]);

  // The list changed (two new photos): a new generation is built, and the old one is served until it is whole.
  await age(HOUR);
  const grown = fakeICloud({ photos: 602 });
  assert.deepEqual(await withFetch(grown, () => albumStep(FAKE_ALBUM, store)), { more: true });
  assert.equal(albumInfo(await store.head(key), true).gen, gen1);
  assert.equal((await allPhotos(FAKE_ALBUM, store, gen1)).length, 600);
  const rebuilt = await loadUntilDone(FAKE_ALBUM, store, grown);
  assert.deepEqual(rebuilt.pop(), { changed: true, count: 602 });
  const gen2 = albumInfo(await store.head(key), true).gen;
  assert.notEqual(gen2, gen1);
  assert.equal((await allPhotos(FAKE_ALBUM, store, gen2)).length, 602);
  assert.equal((await albumPage(FAKE_ALBUM, store, gen1, 0)).stale, true);
  assert.equal([...store.rows.keys()].filter((k) => k.startsWith('albumpart:')).length, 2, 'the old parts are gone');

  // "Refresh" marks the photos due. A second caller waits for the first.
  await albumRefresh(FAKE_ALBUM, store);
  assert.equal(albumInfo(await store.head(key), true).due, true);
  await store.set(key, { ...(await store.get(key)), lease: Date.now() + 30000 });
  assert.deepEqual(await withFetch(grown, () => albumStep(FAKE_ALBUM, store)), { more: true, busy: true });
});

// iCloud's image addresses stop working 20 minutes after they are asked for. While the album was loaded again to
// get new ones (it takes a minute of iCloud for 3,736 photos, and the screen only asked every 15 minutes, hourly at
// night), the addresses the screen held were dead most of the time: Settings said Connected and every picture was
// blank. Now the album is loaded once, and the screen asks for the addresses of the photos it is about to show.
test('image addresses last 20 minutes: the album isn’t loaded again for them, and the screen asks for the few it needs', async () => {
  const N = 1200;
  const MINUTE = 60000;
  const store = memoryStore();
  const key = albumKey(FAKE_ALBUM);
  await store.set(listKey(FAKE_ALBUM), legacyList(fakeStream(N), 'p99-sharedstreams.icloud.com'));
  await loadUntilDone(FAKE_ALBUM, store, fakeICloud({ photos: N }));
  const { gen } = albumInfo(await store.head(key), true);

  // Just loaded: the photos go out with their first addresses, and how long those have left.
  const fresh = await albumPage(FAKE_ALBUM, store, gen, 0);
  assert.ok(fresh.ttl > 19 * MINUTE && fresh.ttl <= 20 * MINUTE);
  assert.equal(fresh.photos[0].u, 'https://cvws.icloud-content.com/f1199.jpg');

  // Half an hour later the addresses are dead. The album is not due (it was, and loading it again took a minute
  // that left the screen blank), and the photos go out without addresses: a sixth of the size.
  const later = async (ms) => { const m = await store.get(key); m.live.at -= ms; m.live.expires -= ms; m.list.at -= ms; m.list.tried -= ms; await store.set(key, m); };
  await later(30 * MINUTE);
  assert.equal(albumInfo(await store.head(key), true).due, false);
  const idle = fakeICloud({ photos: N });
  assert.deepEqual(await withFetch(idle, () => albumStep(FAKE_ALBUM, store)), { changed: false });
  assert.equal(idle.calls.length, 0);
  const aged = await albumPage(FAKE_ALBUM, store, gen, 0);
  assert.equal(aged.ttl, undefined);
  assert.equal(aged.photos.length, N);
  assert.deepEqual(Object.keys(aged.photos[0]).sort(), ['by', 'd', 'h', 'id', 'w']);
  assert.ok(JSON.stringify(aged).length < JSON.stringify(fresh).length / 2);
  // An album with no list to look photos up in (CloudKit) can only be loaded again whole, so it still is.
  const m = await store.get(key);
  assert.equal(albumInfo({ ...m, live: { ...m.live, expires: Date.now() + 10 * MINUTE } }, false).due, true);
  assert.equal(albumInfo({ ...m, live: { ...m.live, expires: Date.now() + 90 * MINUTE } }, false).due, false);

  // The screen asks for the photos it is about to show: one small request to iCloud, new addresses, and their life.
  const icloud = fakeICloud({ photos: N });
  const got = await withFetch(icloud, () => albumUrls(FAKE_ALBUM, store, ['g7', 'g8', 'g7', 'gone', 5]));
  assert.deepEqual(got.urls, {
    g7: { t: 'https://cvws.icloud-content.com/t7.jpg', u: 'https://cvws.icloud-content.com/f7.jpg' },
    g8: { t: 'https://cvws.icloud-content.com/t8.jpg', u: 'https://cvws.icloud-content.com/f8.jpg' },
  });
  assert.ok(got.ttl > 19 * MINUTE && got.ttl <= 20 * MINUTE);
  assert.deepEqual(icloud.calls.map((c) => [c.path, c.req.photoGuids]), [['webasseturls', ['g8', 'g7']]], 'photos not in the album are never sent to iCloud');
  // However many are asked for, one call reaches iCloud for a bounded number, in small requests side by side.
  const many = fakeICloud({ photos: N });
  const lots = await withFetch(many, () => albumUrls(FAKE_ALBUM, store, Array.from({ length: 500 }, (_, i) => `g${i}`)));
  assert.equal(Object.keys(lots.urls).length, URLS_MAX);
  assert.ok(many.calls.every((c) => c.path === 'webasseturls' && c.req.photoGuids.length <= 40));
  // Nothing to look up, or iCloud down: an empty answer, or an error the screen can try again after.
  const quiet = fakeICloud();
  assert.deepEqual(await withFetch(quiet, () => albumUrls(FAKE_ALBUM, store, [])), { urls: {}, ttl: 0 });
  assert.deepEqual(await withFetch(quiet, () => albumUrls(FAKE_ALBUM, memoryStore(), ['g1'])), { urls: {}, ttl: 0 });
  assert.deepEqual(await withFetch(quiet, () => albumUrls('https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t', store, ['g1'])), { urls: {}, ttl: 0 });
  assert.equal(quiet.calls.length, 0);
  await assert.rejects(withFetch(fakeICloud({ hang: true }), () => albumUrls(FAKE_ALBUM, store, ['g1'], { deadline: Date.now() + 300 })));

  // Settings' "Checked" is when iCloud last answered about the album: its list read again, not only its first load.
  const mm = await store.get(key);
  mm.list.at = mm.live.at + 20 * MINUTE;
  assert.equal(albumInfo(mm, true).updated.getTime(), mm.list.at);
});

// The screen's side of that: the address book in public/js/photo-list.js.
test('the screen’s address book: photos carry no address, dead ones are never used, and asking is batched', async () => {
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const MINUTE = 60000;
    const calls = [];
    const pages = { gen1: { gen: 'gen1', next: null, ttl: 20 * MINUTE, photos: [1, 2, 3, 4, 5].map((i) => ({ id: `g${i}`, w: 4, h: 3, d: null, by: '', t: `t${i}?first`, u: `u${i}?first` })) } };
    let answer = (ids) => ({ urls: Object.fromEntries(ids.map((id) => [id, { t: `${id}-t?${calls.length}`, u: `${id}-u?${calls.length}` }])), ttl: 20 * MINUTE });
    const album = photoList(async (path, opts) => {
      calls.push({ path, ids: opts?.body?.ids });
      if (path.startsWith('photos?')) return pages.gen1;
      return answer(opts.body.ids);
    });
    assert.equal(await album.sync({ set: true, gen: 'gen1' }), 'new');
    // The list has no addresses in it; the ones a new album came with are in the book, for as long as they last.
    assert.deepEqual(Object.keys(album.photos()[0]).sort(), ['by', 'd', 'h', 'id', 'w']);
    assert.equal(album.src('g1', 'u'), 'u1?first');
    assert.equal(album.src('g1', 't'), 't1?first');
    assert.match(album.img(album.photos()[0], 't', 'class="x"'), /^<img class="x" data-pid="g1" data-size="t" src="t1\?first" alt="">$/);
    assert.equal(await album.need(['g1', 'g2']), false, 'nothing to ask for');
    assert.equal(calls.filter((c) => c.path === 'photos/urls').length, 0);

    // 19½ minutes on they are as good as dead: never handed out, and a picture is written without one.
    clock += 19.5 * MINUTE;
    assert.equal(album.src('g1', 'u'), '');
    assert.match(album.img(album.photos()[0]), /^<img data-pid="g1" data-size="t" alt="">$/);
    // Asking: one call for what is missing; the same photos asked for again meanwhile wait for that call.
    const [a, b] = await Promise.all([album.need(['g1', 'g2', 'g2']), album.need(['g2', 'g3'])]);
    assert.deepEqual([a, b], [true, true]);
    assert.deepEqual(calls.filter((c) => c.path === 'photos/urls').map((c) => c.ids), [['g1', 'g2'], ['g3']]);
    assert.equal(album.src('g2', 'u'), 'g2-u?2');
    // "ahead": Home asks for addresses that will still work when each photo's turn comes.
    clock += 5 * MINUTE;
    assert.equal(await album.need(['g1'], { ahead: 10 * MINUTE }), false);
    assert.equal(await album.need(['g1'], { ahead: 17 * MINUTE }), true);
    assert.equal(album.src('g1', 'u'), 'g1-u?4');

    // The server has no address for a photo: it isn't asked for again for half a minute, however often it's drawn.
    answer = () => ({ urls: {}, ttl: 0 });
    assert.equal(await album.need(['g5']), false);
    assert.equal(await album.need(['g5']), false);
    assert.equal(calls.filter((c) => c.ids?.includes('g5')).length, 1);
    clock += 31000;
    await album.need(['g5']);
    assert.equal(calls.filter((c) => c.ids?.includes('g5')).length, 2);
    // A picture that failed to load: its address is dropped, and may be asked for again at once.
    album.drop('g1');
    assert.equal(album.src('g1', 'u'), '');
    answer = (ids) => ({ urls: Object.fromEntries(ids.map((id) => [id, { t: 'new-t', u: 'new-u' }])) });
    assert.equal(await album.need(['g1']), true);
    assert.equal(album.src('g1', 't'), 'new-t');
    // A call that fails is no address, not an error for whoever is drawing.
    const down = photoList(async () => { throw new Error('offline'); });
    assert.equal(await down.need(['g1']), false);
  } finally {
    Date.now = realNow;
  }
});

test('pairing only accepts the right kind of link', () => {
  assert.ok(KINDS.includes('settings'));
  assert.throws(() => checkValue('calendar', 'hello'), /webcal/);
  assert.equal(checkValue('calendar', 'webcal://p55-caldav.icloud.com/published/2/x'), 'webcal://p55-caldav.icloud.com/published/2/x');
  assert.throws(() => checkValue('photos', 'https://example.com/album'), /shared album/);
  assert.equal(checkValue('photos', 'https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t'), 'https://photos.icloud.com/shared/album/08cAbCdEfGhIjKlMnOp-QrS_t');
  assert.equal(albumToken('https://www.icloud.com/sharedalbum/#B0aGWZuqDGmHnU'), 'B0aGWZuqDGmHnU');
  assert.throws(() => checkValue('verse', ''), /reference/);
  assert.equal(cleanCode('4f7k 2q'), '4F7K2Q');
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'an iPhone');
});

test('the verse of the day follows the translation setting', () => {
  assert.equal(DEFAULT_TRANSLATION, 'kjv');
  assert.deepEqual(Object.keys(TRANSLATIONS), ['kjv', 'web', 'asv']);
  const kjv = verseFor('2026-12-23', 'kjv');
  const web = verseFor('2026-12-23', 'web');
  assert.equal(kjv.ref, web.ref);
  assert.notEqual(kjv.text, web.text);
  assert.equal(kjv.translation, 'KJV');
  assert.equal(builtInText(kjv.ref, 'asv').length > 0, true);
  assert.equal(verseFor('2026-12-23', 'nope').translation, 'KJV');
});

test('a family verse keeps its own wording and wins on its date', () => {
  const ours = { id: 1, ref: 'Psalm 118:24', text: 'This is the day which the Lord hath made.', translation: 'KJV', who: 'Ava', show: 'date', show_date: '2015-04-09' };
  const v = verseFor('2027-04-09', 'web', [ours]);
  assert.deepEqual([v.kind, v.text, v.who], ['ours', ours.text, 'Ava']);
  const pin = { ref: kjvRef(), from: '2026-12-21', until: '2026-12-27' };
  assert.equal(verseFor('2026-12-25', 'kjv', [], pin).ref, pin.ref);
  assert.notEqual(verseFor('2026-12-28', 'kjv', [], pin).pinned, true);
  assert.equal(normalizeRef('psalm 46 . 10'), 'psalm 46:10');
});
const kjvRef = () => verseFor('2026-01-01', 'kjv').ref;

test('birthdays: Feb 29 falls on Feb 28 in other years, ages are counted', () => {
  assert.deepEqual(nextOccurrence({ month: 2, day: 29 }, '2026-12-23'), { date: '2027-02-28', year: 2027 });
  assert.deepEqual(nextOccurrence({ month: 12, day: 23 }, '2026-12-23'), { date: '2026-12-23', year: 2026 });
  assert.equal(birthdayLabel({ name: 'Mimi', turns: 70 }), 'Mimi turns 70');
  assert.equal(birthdayLabel({ name: 'James', turns: null }), 'James’ birthday');
});

test('Coming up mixes holidays, birthdays and countdowns, soonest first', () => {
  const list = buildCountdowns('2026-12-23', { birthdays: [{ name: 'Mimi', month: 12, day: 31, year: 1956 }], countdowns: [{ label: 'School starts', date: '2027-01-05' }, { label: 'Past', date: '2026-01-01' }] });
  assert.deepEqual(list.slice(0, 4).map((c) => c.label), ['Christmas', 'Mimi turns 70', 'New Year’s', 'School starts']);
  assert.ok(!list.some((c) => c.label === 'Past'));
  assert.equal(list[0].in, 2);
});

test('holidays are worked out locally', () => {
  assert.equal(holidayOn('2026-11-26'), 'Thanksgiving');
  assert.equal(holidayOn('2027-01-18'), 'Martin Luther King Jr. Day');
  assert.equal(holidayOn('2027-01-18', 12), 'MLK Day');
  assert.equal(holidayOn('2027-03-28'), 'Easter');
  assert.equal(holidayOn('2026-12-22'), null);
  assert.ok(upcomingHolidays('2026-12-23', 30).every((h) => h.major));
});

// The screen takes its accent from the photo on Home. These are the darkest panel and inset a light page can
// have behind that accent (a black photo) and the lightest a dark page can have (a white photo), worked out from
// the backdrop's numbers in backdrop.js and the page's in system.css.
const BEHIND = { light: { panel: [214, 215, 216], well: [205, 206, 207] }, dark: { panel: [52, 55, 59], well: [66, 69, 73] } };
const pixels = (...colours) => Uint8ClampedArray.from(colours.flatMap(([rgb, count]) => Array.from({ length: count }, () => [...rgb, 255]).flat()));
const hueOf = (tint) => Math.round((tint.h * 180 / Math.PI + 360) % 360);

test('the accent is readable whatever the photo', () => {
  for (const mode of ['light', 'dark']) {
    for (let d = 0; d < 360; d += 3) for (const c of [0, 0.05, 0.09, 0.3]) for (const lean of [-1, 1]) {
      const a = accentFor({ h: d * Math.PI / 180, c, lean }, mode);
      const at = `${mode}, hue ${d}, vividness ${c}, lean ${lean}`;
      assert.ok(contrast(toRgb(a.text), BEHIND[mode].panel) >= 4.5, `accent text on a panel: ${at}`);
      assert.ok(contrast(toRgb(a.text), BEHIND[mode].well) >= 4.5, `accent text on an inset: ${at}`);
      assert.ok(contrast(toRgb(a.on), toRgb(a.accent)) >= 4.5, `label on a filled accent button: ${at}`);
      assert.ok(contrast(toRgb(a.on), toRgb(a.text)) >= 4.5, `label on the rail's current button: ${at}`);
      assert.ok(contrast(toRgb(a.accent), BEHIND[mode].panel) >= 3, `accent lines and marks on a panel: ${at}`);
    }
    const plain = accentFor(null, mode);
    assert.ok(contrast(toRgb(plain.text), BEHIND[mode].well) >= 4.5, `${mode}: a photo with no colour still gets a readable accent`);
  }
});

test('the accent stays readable all the way through a change of photo', () => {
  for (const mode of ['light', 'dark']) {
    for (let from = 0; from < 360; from += 12) for (let to = from; to < 360; to += 12) {
      const a = accentFor({ h: from * Math.PI / 180, c: 0.3, lean: 0 }, mode).text, b = accentFor({ h: to * Math.PI / 180, c: 0.3, lean: 0 }, mode).text;
      for (let t = 0; t <= 1; t += 0.1) assert.ok(contrast(toRgb(mix(a, b, t)), BEHIND[mode].well) >= 4.5, `${mode}: hue ${from} to ${to}, ${Math.round(t * 100)}% of the way`);
    }
  }
});

test('the accent follows the most vivid colour in a photo, not the most common one', () => {
  assert.equal(tintOf(pixels([[128, 128, 128], 400])), null, 'a grey photo has no colour to follow');
  assert.equal(tintOf(pixels([[0, 0, 0], 200], [[255, 255, 255], 200])), null, 'nor does black and white');
  const red = hueOf(tintOf(pixels([[200, 30, 30], 400])));
  const blue = hueOf(tintOf(pixels([[30, 60, 200], 400])));
  assert.equal(hueOf(tintOf(pixels([[120, 120, 120], 340], [[200, 30, 30], 60]))), red, 'a red coat in a grey street gives red');
  assert.equal(hueOf(tintOf(pixels([[150, 160, 175], 300], [[30, 60, 200], 100]))), blue, 'a pale grey-blue sky does not outvote a strong blue');
  assert.ok(tintOf(pixels([[40, 150, 60], 300], [[200, 170, 40], 100])).lean > 0, 'mostly green with some yellow leans green');
  assert.ok(tintOf(pixels([[40, 150, 60], 100], [[220, 150, 40], 300])).lean < 0, 'mostly warm with some green leans warm');
});

// ── the household note ──────────────────────────────────────────────────
test('a note keeps text, bold, italic, underline, bullets and alignment, and nothing else', () => {
  const dirty = {
    blocks: [
      { list: true, align: 'justify', color: 'red', html: '<img src=x onerror=alert(1)>', runs: [{ t: 'Milk', b: true, href: 'javascript:alert(1)' }, { t: ' and eggs', b: 1 }, { t: 7 }, { t: '' }, null] },
      { align: 'center', runs: [{ t: 'a\tb\nc\u0000d', i: 'yes', u: 1, size: 40 }] },
      'not a block',
      { align: 'right', runs: 'not runs' },
      { runs: [] },
    ],
    script: '<script>alert(1)</script>',
  };
  assert.deepEqual(cleanNote(dirty), {
    blocks: [
      { list: 1, runs: [{ t: 'Milk and eggs', b: 1 }] },
      { align: 'center', runs: [{ t: 'a b cd', i: 1, u: 1 }] },
    ],
  }, 'unknown fields go, runs with the same marks join, empty lines at the end go');
  for (const junk of [null, undefined, 'text', 42, [], { blocks: 'x' }, { blocks: [null, 3] }]) assert.deepEqual(cleanNote(junk).blocks.filter((b) => b.runs.length), []);
  const huge = cleanNote({ blocks: Array.from({ length: 1000 }, () => ({ runs: [{ t: 'x'.repeat(100) }] })) });
  assert.ok(huge.blocks.length <= 300 && noteText(huge).replace(/\n/g, '').length <= 8000, 'a note has a longest length');
  const once = cleanNote(dirty);
  assert.deepEqual(cleanNote(once), once, 'cleaning a clean note changes nothing');
});

test('a note is drawn from its data, so nothing typed into it can become markup', () => {
  const note = {
    blocks: [
      { runs: [{ t: '<script>alert(1)</script> & "quotes"', b: 1 }] },
      { list: 1, runs: [{ t: 'one' }] }, { list: 1, align: 'right', runs: [{ t: 'two', i: 1, u: 1 }] },
      { runs: [] },
      { align: 'center" onclick="x', runs: [{ t: 'end' }] },
    ],
  };
  assert.equal(noteHtml(note),
    '<p><b>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;</b></p><ul><li>one</li><li style="text-align:right"><i><u>two</u></i></li></ul><p><br></p><p>end</p>');
  assert.equal(noteHtml({ blocks: [] }), '');
  assert.equal(noteText(note), '<script>alert(1)</script> & "quotes"\none\ntwo\n\nend');
  assert.ok(sameNote(note, { ...cleanNote(note), updated: 'whenever' }) && !sameNote(note, { blocks: note.blocks.slice(1) }));
});

// Just enough of a DOM for readNote(): what a browser's editor leaves behind, built by hand.
const el = (tagName, style, ...kids) => ({ nodeType: 1, tagName, style: style || {}, getAttribute: (n) => (style && style[`@${n}`]) || null, childNodes: kids.map((k) => (typeof k === 'string' ? { nodeType: 3, nodeValue: k } : k)) });
test('the editor is read back as a note, whatever markup the browser or a paste left in it', () => {
  const box = el('DIV', null,
    el('P', null, el('B', null, 'Publix'), ' run'),
    el('UL', null, el('LI', null, 'milk'), el('LI', { textAlign: 'right' }, el('SPAN', { fontWeight: '700', fontStyle: 'italic', textDecorationLine: 'underline' }, 'eggs'))),
    el('DIV', { textAlign: 'center' }, el('STRONG', null, el('EM', null, 'love'), el('SPAN', { fontWeight: 'normal' }, ' you'))),
    el('P', null, el('BR')),
    el('H1', { '@align': 'right' }, 'Pasted ', el('A', { '@href': 'javascript:alert(1)' }, 'link'), el('IMG', { '@src': 'x' }), el('SCRIPT', null)),
    'loose text', el('BR'), 'after a break',
    el('P', null, el('BR')),
  );
  assert.deepEqual(readNote(box), {
    blocks: [
      { runs: [{ t: 'Publix', b: 1 }, { t: ' run' }] },
      { list: 1, runs: [{ t: 'milk' }] },
      { list: 1, align: 'right', runs: [{ t: 'eggs', b: 1, i: 1, u: 1 }] },
      { align: 'center', runs: [{ t: 'love', b: 1, i: 1 }, { t: ' you' }] },
      { runs: [] },
      { align: 'right', runs: [{ t: 'Pasted link' }] },
      { runs: [{ t: 'loose text' }] },
      { runs: [{ t: 'after a break' }] },
    ],
  });
});

test('the phone site: the key out of a pasted household link', () => {
  assert.equal(keyFrom('https://kellys.example/m?k=abc123'), 'abc123');
  assert.equal(keyFrom('  https://kellys.example/?at=09:00&k=abc123#calendar \n'), 'abc123');
  assert.equal(keyFrom('https://kellys.example/lists?k=a%2Bb'), 'a+b');
  assert.equal(keyFrom('abc123'), 'abc123', 'the key by itself will do');
  for (const not of ['', '   ', 'https://kellys.example/m', 'two words', 'k=', null, undefined]) assert.equal(keyFrom(not), '', String(not));
});

test('saved settings sit over the defaults, and a field from an older version is left behind', () => {
  const s = withDefaults({ appearance: { theme: 'sage', mode: 'dark' }, screen: { dimPhotos: false }, general: { place: { name: 'Marietta, Georgia' } } });
  assert.deepEqual(s.appearance, { mode: 'dark', at: 0 });
  assert.equal(s.screen.dimPhotos, false);
  assert.equal(s.screen.quietFrom, '21:30');
  assert.equal(s.general.place.name, 'Marietta, Georgia');
  assert.ok(s.general.place.tz, 'the rest of the place comes from the defaults');
  assert.deepEqual(withDefaults({}).appearance, { mode: 'auto', at: 0 });
});

// ── light and dark (public/js/look.js) ──
// Sunrise 7:40 AM and sunset 5:35 PM every day, quiet hours 9:30 PM to 6:00 AM, as in the demo.
const sunOf = (ymd) => ({ rise: `${ymd}T07:40`, set: `${ymd}T17:35` });
const lookOf = (mode, at = '') => ({ mode, at, quietFrom: '21:30', quietTo: '06:00', sun: sunOf });
const hm12 = (w) => { const h = +w.slice(11, 13); return `${h % 12 || 12}:${w.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`; };
const plusMin = (w, m) => new Date(Date.parse(`${w}:00Z`) + m * 60000).toISOString().slice(0, 16);
const EVE = '2026-12-24';
const MORN = '2026-12-25';

test('quiet hours: when the ones the screen is in began, across midnight and at both ends', () => {
  assert.equal(quietStart(`${EVE}T21:29`, '21:30', '06:00'), '');
  assert.equal(quietStart(`${EVE}T21:30`, '21:30', '06:00'), `${EVE}T21:30`);
  assert.equal(quietStart(`${MORN}T00:00`, '21:30', '06:00'), `${EVE}T21:30`);
  assert.equal(quietStart(`${MORN}T05:59`, '21:30', '06:00'), `${EVE}T21:30`);
  assert.equal(quietStart(`${MORN}T06:00`, '21:30', '06:00'), '');
  assert.equal(quietStart(`${EVE}T13:00`, '13:00', '15:00'), `${EVE}T13:00`, 'quiet hours within one day');
  assert.equal(quietStart(`${EVE}T15:00`, '13:00', '15:00'), '');
});

test('left alone, each choice at midday, after sunset, in quiet hours and after them: quiet hours still go dark', () => {
  const at = `${EVE}T09:00`; // picked that morning
  const rows = [
    [`${EVE}T12:00`, { light: false, auto: false, dark: true }],
    [`${EVE}T19:00`, { light: false, auto: true, dark: true }],
    [`${EVE}T21:29`, { light: false, auto: true, dark: true }],
    [`${EVE}T21:30`, { light: true, auto: true, dark: true }],
    [`${MORN}T03:00`, { light: true, auto: true, dark: true }],
    [`${MORN}T05:59`, { light: true, auto: true, dark: true }],
    [`${MORN}T06:00`, { light: false, auto: true, dark: true }],
    [`${MORN}T08:00`, { light: false, auto: false, dark: true }],
  ];
  for (const [now, want] of rows) {
    for (const mode of ['light', 'auto', 'dark']) {
      assert.equal(lookAt(now, lookOf(mode, at)).dark, want[mode], `${mode} at ${now}`);
      assert.equal(lookAt(now, lookOf(mode)).dark, want[mode], `${mode} at ${now}, never picked`);
    }
  }
  assert.deepEqual(lookAt(`${MORN}T03:00`, lookOf('light', at)), { dark: true, quiet: true, held: false, night: true }, 'dims the photos, as before');
});

test('a choice made in quiet hours shows at once and holds until the next quiet hours begin', () => {
  const light = lookOf('light', `${EVE}T22:00`);
  for (const now of [`${EVE}T22:00`, `${EVE}T23:59`, `${MORN}T03:00`, `${MORN}T06:00`, `${MORN}T12:00`, `${MORN}T21:29`]) {
    assert.equal(lookAt(now, light).dark, false, now);
  }
  assert.deepEqual(lookAt(`${MORN}T03:00`, light), { dark: false, quiet: true, held: true, night: true }, 'no dimmed photos while it is light');
  assert.equal(lookAt(`${MORN}T21:30`, light).dark, true, 'the next quiet hours go dark');
  assert.equal(lookAt(`${EVE}T21:30`, lookOf('light', `${EVE}T21:29`)).dark, true, 'picked a minute before they began');
  assert.equal(lookAt(`${EVE}T21:30`, lookOf('light', `${EVE}T21:30`)).dark, false, 'picked in their first minute');
  const auto = lookOf('auto', `${EVE}T22:00`);
  assert.equal(lookAt(`${MORN}T06:00`, auto).dark, true, 'Auto: still night after quiet hours');
  assert.equal(lookAt(`${MORN}T07:40`, auto).dark, false, 'Auto: light at sunrise');
  assert.equal(lookAt(`${MORN}T17:35`, auto).dark, true, 'Auto: dark at sunset');
});

test('Home’s look button: a tap changes the screen at any hour, and from Auto it’s the look Auto isn’t showing', () => {
  const taps = (now, mode, at = '', n = 3) => {
    let o = lookOf(mode, at);
    const out = [];
    for (let i = 0; i < n; i++) {
      o = { ...o, mode: nextMode(now, o), at: now };
      out.push(`${o.mode}:${lookAt(now, o).dark ? 'dark' : 'light'}`);
    }
    return out;
  };
  assert.deepEqual(taps(`${EVE}T12:00`, 'auto'), ['dark:dark', 'light:light', 'auto:light']);
  assert.deepEqual(taps(`${EVE}T19:00`, 'auto'), ['light:light', 'dark:dark', 'auto:dark']);
  assert.deepEqual(taps(`${EVE}T22:00`, 'auto'), ['light:light', 'dark:dark', 'auto:dark']);
  assert.deepEqual(taps(`${EVE}T22:00`, 'light', `${EVE}T09:00`), ['light:light', 'dark:dark', 'auto:dark'], 'Light that quiet hours made dark: Light again, picked now');
  assert.deepEqual(taps(`${MORN}T06:30`, 'dark'), ['auto:dark', 'light:light', 'dark:dark']);
});

test('the message after a tap and the note in Settings say what the screen does, and until when', () => {
  assert.equal(lookLine(`${EVE}T12:00`, lookOf('light', `${EVE}T12:00`), hm12), 'Light until quiet hours at 9:30 PM');
  assert.equal(lookLine(`${EVE}T22:00`, lookOf('light', `${EVE}T22:00`), hm12), 'Light until quiet hours tomorrow at 9:30 PM');
  assert.equal(lookLine(`${MORN}T01:00`, lookOf('light', `${MORN}T00:30`), hm12), 'Light until quiet hours at 9:30 PM');
  assert.equal(lookLine(`${EVE}T22:00`, lookOf('light', `${EVE}T09:00`), hm12), 'Dark for quiet hours until 6:00 AM');
  assert.equal(lookLine(`${EVE}T12:00`, lookOf('auto'), hm12), 'Auto: light until sunset at 5:35 PM');
  assert.equal(lookLine(`${EVE}T19:00`, lookOf('auto'), hm12), 'Auto: dark until sunrise tomorrow at 7:40 AM');
  assert.equal(lookLine(`${EVE}T22:00`, lookOf('dark'), hm12), 'Dark all day and night');
  assert.deepEqual(nextChange(`${EVE}T22:00`, lookOf('dark')), null);

  // Every half hour over two days, from every choice, picked earlier or never: the tap's message matches the screen,
  // and the screen stays that way, minute by minute, until exactly the time it names.
  for (let now = `${EVE}T00:00`; now < `${MORN}T23:59`; now = plusMin(now, 30)) {
    for (const mode of ['light', 'auto', 'dark']) {
      for (const at of ['', `${EVE}T09:00`]) {
        const was = lookAt(now, lookOf(mode, at)).dark;
        const o = { ...lookOf(mode, at), mode: nextMode(now, lookOf(mode, at)), at: now };
        const dark = lookAt(now, o).dark;
        const line = lookLine(now, o, hm12);
        assert.equal(/^(Dark|Auto: dark)/.test(line), dark, `${line} at ${now}`);
        if (o.mode !== 'auto') assert.notEqual(dark, was, `a tap to ${o.mode} at ${now} changes the screen`);
        const c = nextChange(now, o);
        if (!c) { assert.equal(o.mode, 'dark'); continue; }
        for (let t = plusMin(now, 1); t < c.at; t = plusMin(t, 1)) assert.equal(lookAt(t, o).dark, dark, `${line}, at ${t}`);
        assert.notEqual(lookAt(c.at, o).dark, dark, `${line}: changes at ${c.at}`);
      }
    }
  }
});

test('a source switched or unlinked on the screen: what it uses, what Settings is told, and that the old link is gone', () => {
  const env = process.env.CALENDAR_URL;
  process.env.CALENDAR_URL = 'https://example.com/env-calendar.ics';
  try {
    assert.equal(sourceUrl({}, 'calendar'), 'https://example.com/env-calendar.ics');
    assert.equal(sourceInfo({}, 'calendar').from, 'env');

    // A switch stores the new link alone, with the pairing code that made it.
    const switched = { calendar_source: linkedValue('https://example.com/new.ics', 'New', 'ABC234') };
    assert.deepEqual(Object.keys(switched.calendar_source).sort(), ['code', 'name', 'since', 'url']);
    const on = sourceInfo(switched, 'calendar');
    assert.equal(sourceUrl(switched, 'calendar'), 'https://example.com/new.ics');
    assert.deepEqual([on.set, on.from, on.name, on.code], [true, 'screen', 'New', 'ABC234']);
    assert.ok(!JSON.stringify(on).includes('example.com'), 'only the masked link reaches the screen');

    // Unlinked: no link is stored, and none is used, not even the env var's.
    const off = { calendar_source: unlinkedValue() };
    assert.deepEqual(Object.keys(off.calendar_source).sort(), ['off', 'since']);
    const info = sourceInfo(off, 'calendar');
    assert.equal(sourceUrl(off, 'calendar'), '');
    assert.deepEqual([info.set, info.from, info.name, info.code, info.masked], [false, 'none', '', '', maskLink('')]);

    // A row saved by an older version still holding the link before: it never reaches the screen, and the schema
    // step that runs on a server's first request clears it (and the links in finished pairings).
    const old = { calendar_source: { url: 'https://example.com/new.ics', name: 'New', code: '', previous: { url: 'https://example.com/old.ics', name: 'Old', until: new Date(Date.now() + 86400000).toISOString() } } };
    assert.ok(!('previous' in sourceInfo(old, 'calendar')));
    assert.ok(!JSON.stringify(sourceInfo(old, 'calendar')).includes('Old'));
    assert.ok(SCHEMA.some((q) => /UPDATE frame_settings SET value = value - 'previous'/.test(q)));
    assert.ok(SCHEMA.some((q) => /UPDATE frame_pairing SET value = NULL/.test(q)));
  } finally {
    if (env === undefined) delete process.env.CALENDAR_URL;
    else process.env.CALENDAR_URL = env;
  }
});
