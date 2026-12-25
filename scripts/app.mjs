// The local app: runs the screen on your computer, offline, with made-up events, a note, lists, photos and weather.
// No accounts, no database. The sample data matches the design mockups (they're set on Wednesday, Dec 23, 2026,
// and the data moves with today's date).
//   npm run app   →   open http://localhost:4180/?k=app   (&at=15:42 pretends it's 3:42 PM)
// The shared album runs through the real loader (lib/album.js) against a pretend iCloud and an in-memory cache, so
// linking an album here loads it in the same steps as the real thing:
//   ALBUM_PHOTOS=3736 npm run app   a newly linked album has that many photos (64 otherwise)
//   ALBUM_DOWN=1                    iCloud doesn't answer for a new album's photos until Try again is tapped
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { eventsBetween, previewCalendar, maskLink } from '../lib/calendar.js';
import { buildCountdowns } from '../lib/countdowns.js';
import { verseFor, builtInText, TRANSLATIONS } from '../lib/verses.js';
import { defaults } from '../lib/settings.js';
import { checkValue, deviceName } from '../lib/pairing.js';
import { albumToken, loadAlbum, previewAlbum } from '../lib/photos.js';
import { albumKey, listKey, albumInfo, albumStep, albumPage, albumUrls } from '../lib/album.js';
import { cleanNote } from '../public/js/note.js';
import * as cfg from '../lib/config.js';

const PORT = Number(process.env.PORT) || 4180;
const PUBLIC = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
const DAY = 86400000;

// ── dates, in the household's time zone (lib/config.js), whatever this computer is set to ──
const pad = (n) => String(n).padStart(2, '0');
const tzFmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const wallOf = (ms) => { const p = Object.fromEntries(tzFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`); };
const todayYmd = () => new Date(wallOf(Date.now())).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const zoned = (ymd, h, m) => { const target = Date.parse(`${ymd}T${pad(h)}:${pad(m)}:00Z`); let ms = target; for (let i = 0; i < 2; i++) ms -= wallOf(ms) - target; return ms; };
const dayAt = (offset, h = 0, m = 0) => new Date(zoned(addDays(todayYmd(), offset), h, m));
const ymdOf = (d) => new Date(wallOf(+d)).toISOString().slice(0, 10);

// ── calendar: offsets are days from today (Wednesday in the mockups) ─────────
let n = 0;
const timed = (day, title, from, to) => {
  const [h, m] = [Math.floor(from), Math.round((from % 1) * 60)];
  const start = dayAt(day, h, m);
  // An event with no title is called Busy, as in lib/calendar.js.
  return { id: `sample-${n++}`, title: title || 'Busy', allDay: false, start: start.toISOString(), end: new Date(+start + (to - from) * 3600000).toISOString() };
};
const allDay = (day, title, days = 1) => ({ id: `sample-${n++}`, title, allDay: true, start: ymdOf(dayAt(day)), end: ymdOf(dayAt(day + days)) });
const EVENTS = [
  timed(-24, 'Church', 10.5, 12), timed(-23, 'Orthodontist', 15.5, 16.25),
  timed(-22, 'Basketball practice', 18, 19.5), timed(-21, 'Piano lesson', 15, 16), timed(-21, 'Youth group', 18.5, 20), timed(-20, 'PTA meeting', 19, 20),
  timed(-19, 'Tree lighting', 18, 19), timed(-18, 'Pick out the tree', 10, 11.5), timed(-18, 'Game vs. Campbell', 19, 21),
  timed(-17, 'Church', 10.5, 12), timed(-17, 'Decorate the tree', 15, 17), timed(-16, 'Dance class', 17, 18), timed(-15, 'Basketball practice', 18, 19.5),
  allDay(-15, 'Buddy in Charlotte', 3),
  timed(-14, 'Piano lesson', 15, 16), timed(-14, 'Youth group', 18.5, 20), timed(-13, 'Band concert', 19, 20.5), timed(-12, 'Cookie swap', 14, 16),
  timed(-11, 'Game at Griffin', 18, 20), timed(-11, 'Neighborhood party', 19, 22),
  timed(-10, 'Church', 10.5, 12), timed(-10, 'Piano recital', 14, 15.5), timed(-9, 'Dance class', 17, 18), timed(-8, 'Basketball practice', 18, 19.5),
  allDay(-8, 'Katelyn’s finals', 3),
  timed(-7, 'Piano lesson', 15, 16), timed(-7, 'Youth group', 18.5, 20), timed(-6, 'Class party', 13, 14.5), timed(-6, 'Date night', 19, 21.5),
  allDay(-5, 'Last day of school'), timed(-5, 'Pizza and a movie', 18.5, 21), timed(-4, 'Christmas shopping', 10, 13), timed(-4, 'Garden Lights', 18, 20),
  timed(-3, 'Church', 10.5, 12), timed(-3, 'Christmas pageant', 17, 18.5), timed(-2, 'Haircuts', 10, 11), timed(-2, 'Bake cookies', 14, 16),
  allDay(-2, 'Winter break · No school', 15),
  timed(-1, 'Wrap presents', 13, 14.5), timed(-1, 'Basketball practice', 18, 19.5),
  timed(0, 'Gym', 8, 9), timed(0, 'Hair appointment', 10, 11.5), timed(0, 'Lunch with Maddie', 12, 13.5), timed(0, 'Piano lesson', 15, 16),
  timed(0, 'Pick up the ham', 16.5, 17.25), timed(0, 'Youth group caroling', 17.5, 19.5), timed(0, 'Gingerbread house night', 19, 21),
  timed(1, 'Publix pickup', 10, 10.75), timed(1, 'Candlelight service', 16, 17), timed(1, 'Dinner at Mimi & Pop’s', 18, 20),
  timed(2, 'Stockings & cinnamon rolls', 8, 9.5), timed(2, 'Dinner at Aunt Laura’s', 14, 17),
  timed(3, 'Ice skating at The Battery', 11, 12.5), timed(3, 'Return gifts', 13, 14), timed(3, 'Movie night', 19, 21),
  timed(4, 'Church', 10.5, 12), timed(4, 'Basketball open gym', 15, 16.5),
  timed(5, 'Dentist checkup', 11, 12), timed(5, 'Babysitting the Parkers', 18, 21),
  allDay(6, 'Uncle Ben in town', 3), timed(6, 'Coffee with Jen', 9.5, 10.5), timed(6, 'Dinner out with Ben', 18.5, 20.5),
  timed(7, 'Lunch at The Varsity', 12, 13.5), allDay(8, 'Mimi’s 70th birthday'), timed(8, 'New Year’s Eve party', 20, 23.5),
  timed(9, 'Brunch at home', 10, 11.5), timed(10, 'Take down the tree', 11, 13),
  timed(13, 'School starts', 7.75, 8.25), timed(14, 'Basketball practice', 18, 19.5), timed(16, 'Piano lesson', 15, 16),
  // ODD=1 npm run app adds the events that are hardest to draw: titles that are long, very long, one unbroken word
  // or missing, an event that runs overnight, one with no length, and one alone on its day beyond the forecast.
  ...(process.env.ODD ? [
    timed(2, 'Neighborhood progressive dinner party', 18, 21),
    timed(3, 'Katelyn and Ava’s winter piano recital and reception at Smyrna First United Methodist Church', 16, 17.5),
    timed(3, 'Drop off the coats, canned goods and wrapped toys for the church Christmas drive, then pick up Mimi and Pop from the airport (Delta from Tampa, terminal south, door S2) and take them to lunch before the matinee', 14, 15),
    timed(4, 'Trash and recycling go out', 7, 7),
    timed(5, 'Sleepover at the Parkers’', 19, 33),
    timed(7, 'Supercalifragilisticexpialidocious-and-then-some-more-letters-that-never-break-until-the-line-is-very-long-indeed', 9, 10),
    timed(17, '', 9.5, 10.25),
  ] : []),
].sort((a, b) => (a.start < b.start ? -1 : 1));
const NEW_CAL = { name: 'Kelly Family', events: EVENTS };

// ── lists ───────────────────────────────────────────────────
let items = [
  ...['Heavy cream', 'Cinnamon rolls, 2 cans', 'Brown sugar', 'Clementines', 'Eggs, 2 dozen', 'Whole milk', 'AA batteries', 'Gingerbread kit', 'Gift wrap']
    .map((text, i) => ({ list: 'shopping', text, done: i >= 7 })),
  ...['Wrap teacher gifts', 'Return library books'].map((text) => ({ list: 'todo', text, done: false })),
].map((i, k) => ({ id: randomUUID(), created_at: new Date(Date.now() - (20 - k) * 60000).toISOString(), done_at: null, ...i }));

// ── the household note ───────────────────────────────────────
const line = (t, more = {}) => ({ runs: t ? [{ t, ...more.marks }] : [], ...(more.list ? { list: 1 } : {}), ...(more.align ? { align: more.align } : {}) });
let note = {
  ...cleanNote({
    blocks: [
      line('Publix run', { marks: { b: 1 } }),
      ...['Heavy cream', 'Cinnamon rolls, 2 cans', 'Brown sugar', 'Clementines', 'Eggs, 2 dozen'].map((t) => line(t, { list: 1 })),
      line(''),
      { runs: [{ t: 'Ham pickup is at ' }, { t: '4:30', b: 1 }, { t: '. Take the ' }, { t: 'big', i: 1 }, { t: ' cooler.' }] },
      line(''),
      { runs: [{ t: 'Mimi & Pop get here ' }, { t: 'Thursday at 5', u: 1 }] },
      line(''),
      line('Love you all!', { align: 'center', marks: { i: 1 } }),
    ],
  }),
  updated: new Date(Date.now() - 50 * 60000).toISOString(),
};

// ── photos: picsum.photos serves free sample images (the same ones the mockups use) ──
const IDS = ('1011 823 64 646 65 996 513 836 1062 1025 237 659 1001 1012 177 447 883 815 550 399 838 256 1043 1039 287 1015 1050 870 244 756 429 493 1080 431 691 225 674 517 655 514 164 1082 453 628 360 152 106 798 110 416 1022 401 ' +
  '10 11 12 13 14 15 16 17 18 19 20 21 22 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60').split(' ');
const PEOPLE_BY = ['Katelyn', 'Ava', 'Ann Marie', 'Katelyn', 'Ava'];
// Photos per month, newest first: Dec 2026, Nov, Oct, … The album holds 248.
const PER_MONTH = [16, 24, 33, 12, 9, 14, 11, 8, 10, 7, 9, 6, 8, 5, 7, 6, 9, 4, 6, 5, 7, 4, 3, 5, 3, 2, 4, 1];
const photos = [];
{
  let k = 0;
  const base = new Date(2026, 11, 22, 15);
  PER_MONTH.forEach((count, mi) => {
    for (let i = 0; i < count && photos.length < 248; i++, k++) {
      const d = new Date(base.getFullYear(), base.getMonth() - mi, mi ? 28 - i % 27 : 22 - Math.floor(i * 21 / count), 14 - (i % 6));
      const id = IDS[(k + 1) % IDS.length];
      photos.push({ id: `p${k}`, t: `https://picsum.photos/id/${id}/300/300`, u: `https://picsum.photos/id/${id}/1600/1100`, w: 1600, h: 1100, d: +d, by: PEOPLE_BY[k % 5] });
    }
  });
  while (photos.length < 248) photos.push({ ...photos[photos.length - 1], id: `p${photos.length}`, d: photos[photos.length - 1].d - 120 * DAY });
  // The photo on Home in the mockups (July 14, 2025, added by Katelyn) and "On this day" two years ago.
  photos[86] = { ...photos[86], t: 'https://picsum.photos/id/1011/300/300', u: 'https://picsum.photos/id/1011/1600/1173', w: 1600, h: 1173, d: +new Date(2025, 6, 14, 11), by: 'Katelyn' };
  for (let i = 0; i < 9; i++) {
    const j = 200 + i;
    photos[j] = { ...photos[j], t: `https://picsum.photos/id/${i ? IDS[40 + i] : 1036}/300/300`, u: `https://picsum.photos/id/${i ? IDS[40 + i] : 1036}/1600/1120`, d: +new Date(2024, 11, 23, 10 + i) };
  }
  // Only the 2024 set falls on this date in an earlier year.
  for (const p of photos.slice(0, 200)) if (new Date(p.d).getMonth() === 11 && new Date(p.d).getDate() === 23 && new Date(p.d).getFullYear() < 2026) p.d -= DAY;
  photos.sort((a, b) => b.d - a.d);
}
let flags = { fav: [...photos.filter((p, i) => p.id !== 'p86' && ([1, 4, 10, 14, 21, 23, 30, 36, 44].includes(i) || (i > 50 && i % 9 === 0))).slice(0, 30).map((p) => p.id), 'p86'], hidden: [photos[150].id, photos[170].id, photos[190].id] };

// ── weather: matches the mockups; times are wall-clock in the household's time zone ──
// The hours from midnight today to 5 AM the day after tomorrow. The mockups' hours are 3 PM today to 5 PM tomorrow.
const H = (hour) => new Date(Date.parse(`${todayYmd()}T00:00:00Z`) + hour * 3600000).toISOString().slice(0, 16);
const TEMPS = [41, 40, 39, 39, 38, 38, 38, 39, 41, 44, 47, 50, 53, 55, 56,
  52, 51, 50, 48, 46, 45, 44, 43, 43, 42, 42, 41, 40, 40, 40, 40, 40, 41, 43, 46, 49, 52, 55, 57, 58, 57, 55,
  53, 51, 49, 48, 47, 46, 45, 44, 43, 42, 42, 41];
const POPS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 5, 5, 10, 20, 30, 40, 55, 65, 70, 80, 85, 85, 85, 80, 80, 75, 70, 60, 55, 45, 40, 30, 20,
  15, 10, 10, 5, 5, 0, 0, 0, 0, 0, 0, 0];
const HICON = ['moon', 'moon', 'moon', 'moon', 'moon', 'moon', 'moon', 'moon', 'sun', 'sun', 'sun', 'sun', 'partly', 'partly', 'partly',
  'partly', 'partly', 'partly', 'moon', 'moon', 'nightcloud', 'nightcloud', 'nightcloud', 'cloud', 'cloud', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'rain', 'drizzle', 'drizzle', 'cloud', 'cloud', 'cloud',
  'nightcloud', 'nightcloud', 'nightcloud', 'nightcloud', 'moon', 'moon', 'moon', 'moon', 'moon', 'moon', 'moon', 'moon'];
// The forecast starts at the current hour, like the real one, but no later than 3 PM, so a page opened with
// &at=15:42 has a full day ahead of it whatever the real time is.
const firstHour = () => Math.min(15, new Date(wallOf(Date.now())).getUTCHours());
const DAYS = [['partly', 0, 38, 56], ['rain', 70, 44, 58], ['sun', 0, 33, 50], ['sun', 0, 31, 52], ['partly', 0, 36, 57], ['cloud', 10, 45, 61], ['rain', 60, 47, 59], ['drizzle', 45, 41, 54], ['partly', 10, 34, 49], ['sun', 0, 29, 47]];
const TEXT = { sun: 'Clear', partly: 'Partly cloudy', cloud: 'Cloudy', rain: 'Rain', drizzle: 'Drizzle' };
const weather = () => {
  const t = todayYmd();
  return {
    units: 'F', updated: new Date().toISOString(), checked: new Date(dayAt(0, 15, 30)).toISOString(),
    now: { t: 52, feels: 49, icon: 'partly', text: 'Partly cloudy' }, hi: 56, lo: 38,
    sunrise: `${t}T07:40`, sunset: `${t}T17:35`, sunriseNext: `${addDays(t, 1)}T07:41`,
    advice: 'Cooling fast after sunset. Rain from 1 AM.', tip: 'Cooling fast after sunset. Rain from 1 AM through Christmas Eve.',
    hourly: TEMPS.map((temp, i) => ({ time: H(i), t: temp, pop: POPS[i], icon: HICON[i] })).slice(firstHour()),
    days: DAYS.map(([icon, pop, lo, hi], i) => ({ date: addDays(t, i), label: '', hi, lo, pop, icon, text: TEXT[icon], sunrise: `${addDays(t, i)}T07:40`, sunset: `${addDays(t, i)}T17:35` })),
    wind: { speed: 7, gust: 14, dir: 315, from: 'Northwest', unit: 'mph' }, humidity: 58, dew: 38, uv: 2, rain: { total: 0.6, unit: 'in' },
  };
};

// ── settings, sources, verses ───────────────────────────────
let settings = defaults();
const sources = {
  calendar: { set: true, from: 'env', name: 'Ben’s test calendar', masked: 'link ending 7Qk2', previous: null, ok: true, checked: dayAt(0, 15, 30).toISOString(), error: '', code: '', loading: false },
  // What is known about the album's photos (ok, count, gen, progress, loading, due…) comes from the loader: albumSource().
  photos: { set: true, from: 'env', name: 'Katelyn & Ava', masked: 'link ending x9Rt', previous: null, code: '', url: 'https://www.icloud.com/sharedalbum/#B0SAMPLEx9Rt' },
};
const BIRTHDAYS = [
  { name: 'Mimi', month: 12, day: 31, year: 1956 }, { name: 'Buddy', month: 2, day: 12, year: 1979 }, { name: 'Ava', month: 4, day: 9, year: 2014 },
  { name: 'Ann Marie', month: 6, day: 3, year: 1981 }, { name: 'Katelyn', month: 8, day: 21, year: 2010 },
];
let ours = [
  { id: 1, ref: 'Proverbs 3:5–6', text: 'Trust in the Lord with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.', translation: 'KJV', who: 'Ann Marie', show: 'mix', date: null, label: '' },
  { id: 2, ref: 'Joshua 1:9', text: 'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the Lord thy God is with thee whithersoever thou goest.', translation: 'KJV', who: 'Buddy', show: 'date', date: '2027-01-05', label: 'First day of school' },
  { id: 3, ref: 'Philippians 4:13', text: 'I can do all things through Christ which strengtheneth me.', translation: 'KJV', who: 'Katelyn', show: 'mix', date: null, label: '' },
  { id: 4, ref: 'Psalm 118:24', text: 'This is the day which the Lord hath made; we will rejoice and be glad in it.', translation: 'KJV', who: 'Ava', show: 'date', date: '2015-04-09', label: 'Every April 9, her birthday' },
];
const asCustom = () => ours.map((v) => ({ ...v, show_date: v.date }));
let verseFavs = ['Luke 2:10–11', 'Isaiah 9:6', 'John 1:14', 'James 1:17', 'Psalm 23:1', 'Psalm 46:1', 'John 3:16', 'Romans 8:28', 'Jeremiah 29:11', 'Isaiah 40:31', 'Philippians 4:6', 'Lamentations 3:22–23'];
let versePin = null;

// "Mix" verses would replace some built-in days; the local app keeps the daily schedule so it matches the mockups.
const verseOn = (d) => verseFor(d, settings.general.translation, asCustom().filter((v) => v.show !== 'mix'), versePin);

// ── the shared album: the real loader, a pretend iCloud and a cache in memory ──
const cache = new Map();
const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
const albumStore = {
  head: async (key) => copy(cache.get(key)),
  get: async (key) => copy(cache.get(key)),
  many: async (keys) => keys.filter((k) => cache.has(k)).map((key) => ({ key, data: copy(cache.get(key)) })),
  items: async (key, ids) => { const list = cache.get(key); return list ? copy({ host: list.host, items: list.items.filter((p) => ids.includes(p.g)) }) : null; },
  set: async (key, data) => { cache.set(key, copy(data)); },
  drop: async (prefix, keep) => { for (const k of [...cache.keys()]) if (k.startsWith(prefix) && !k.startsWith(keep)) cache.delete(k); },
};
const SAMPLE_TOKEN = 'B0SAMPLEx9Rt';
const NEW_COUNT = Number(process.env.ALBUM_PHOTOS) || 64;
// A newly linked album: NEW_COUNT photos, newest first, a few a day going back from yesterday.
const newPhotos = Array.from({ length: NEW_COUNT }, (_, i) => ({ id: `n${i}`, pic: IDS[(i * 7 + 3) % IDS.length], w: 1600, h: 1100, d: Date.now() - DAY - i * 5 * 3600000, by: PEOPLE_BY[i % 5] }));
const picOf = (p) => (p.pic ? { t: `/id/${p.pic}/300/300`, u: `/id/${p.pic}/1600/1100` } : { t: new URL(p.t).pathname, u: new URL(p.u).pathname });
const albumOf = (token) => (token === SAMPLE_TOKEN ? { name: 'Katelyn & Ava', photos } : { name: 'Kelly Christmas 2026', photos: newPhotos, slow: true });
// iCloud takes about 16 ms for each photo whose address is asked for, and most of a minute to list a big album the
// first time (CHECK_SECONDS). ALBUM_DOWN: it doesn't answer for a new album's addresses until Try again is tapped.
// Its image addresses stop working after 20 minutes, and so do these: they point at /photo/… on this server, which
// passes a live one on to picsum and answers a dead one with 401, as iCloud does (ALBUM_TTL=1 makes that a minute).
const TTL = (Number(process.env.ALBUM_TTL) || 20) * 60000;
const HERE = `localhost:${PORT}`;
const listed = new Set();
let icloudDown = !!process.env.ALBUM_DOWN;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const m = /^https:\/\/[^/]*sharedstreams\.icloud\.com\/([^/]+)\/sharedstreams\/(\w+)$/.exec(String(url));
  if (!m) return realFetch(url, options);
  const [, token, what] = m;
  const album = albumOf(token);
  const req = JSON.parse(options.body);
  const answer = (data) => new Response(JSON.stringify(data), { status: 200 });
  const hang = () => new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal.reason)));
  if (what === 'webstream') {
    if (album.slow) await wait(listed.has(token) ? 1000 : CHECK_MS.photos);
    listed.add(token);
    return answer({ streamName: album.name, photos: album.photos.map((p) => ({
      photoGuid: p.id, dateCreated: new Date(p.d).toISOString(), contributorFirstName: p.by,
      derivatives: { 342: { checksum: `t-${p.id}`, width: '342', height: '342' }, 2049: { checksum: `f-${p.id}`, width: String(p.w), height: String(p.h) } },
    })) });
  }
  // (The check's three thumbnails still come, so the album can be linked and then fail to load.)
  if (album.slow && icloudDown && req.photoGuids.length > 10) return hang();
  if (album.slow) await wait(req.photoGuids.length * 16);
  const byId = new Map(album.photos.map((p) => [p.id, p]));
  const items = {};
  const expiry = Math.floor((Date.now() + TTL) / 1000);
  for (const g of req.photoGuids) {
    if (!byId.has(g)) continue;
    const pic = picOf(byId.get(g));
    for (const [sum, at] of [[`t-${g}`, pic.t], [`f-${g}`, pic.u]]) items[sum] = { url_location: HERE, url_path: `/photo${at}?e=${expiry}`, url_expiry: new Date(expiry * 1000).toISOString() };
  }
  return answer({ items, locations: { [HERE]: { scheme: 'http', hosts: [HERE] } } });
};
// Any album link stands for a pretend album here, so nothing is ever asked of the real iCloud.
const demoAlbum = (value) => `https://www.icloud.com/sharedalbum/#${(albumToken(value) || 'B0DEMO').replace(/[^A-Za-z0-9]/g, '').slice(0, 14) || 'B0DEMO'}`;
// What the screen is told about the album: never its link.
async function albumSource() {
  const { url, ...p } = sources.photos;
  if (!p.set) return { ...p, ok: false, checked: null, error: '', count: 0, gen: '', progress: null, loading: false, due: false };
  const a = albumInfo(await albumStore.head(albumKey(url)), true);
  return { ...p, name: p.name || a.name, ok: a.ok, checked: a.updated, error: a.ok ? '' : a.error, count: a.count, gen: a.gen, progress: a.progress, loading: a.loading, due: a.due };
}

const state = async () => {
  const today = todayYmd();
  const v = verseOn(today);
  return {
    version: 'dev', today, tz: settings.general.place.tz,
    people: cfg.PEOPLE,
    settings, sources: { calendar: shown(sources.calendar), photos: shown(await albumSource()) }, translations: Object.entries(TRANSLATIONS).map(([id, t]) => ({ id, ...t })),
    events: sources.calendar.set ? eventsBetween(current.events, addDays(today, -1), addDays(today, 15)) : [],
    weather: weather(), note,
    countdowns: buildCountdowns(today, { birthdays: BIRTHDAYS, countdowns: settings.countdowns }),
    birthdays: BIRTHDAYS,
    flags,
    verse: { ...v, fav: verseFavs.includes(v.ref) },
  };
};
let current = { name: 'Ben’s test calendar', events: EVENTS };
let previous = null;

const versesPage = (from) => {
  const today = todayYmd();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(from || '') && from <= today ? from : addDays(today, -30);
  const days = [];
  for (let d = today; d >= start; d = addDays(d, -1)) { const v = verseOn(d); days.push({ ...v, fav: verseFavs.includes(v.ref) }); }
  return {
    today, translation: TRANSLATIONS[settings.general.translation].abbr, pin: versePin, days,
    favorites: verseFavs.map((ref) => ({ ref, text: builtInText(ref, settings.general.translation) || ours.find((o) => o.ref === ref)?.text || '', fav: true })),
    ours,
  };
};

// ── pairing, in memory. The phone page works too: open the QR link on this computer. ──
const pairs = {};
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
const samplePreview = (kind, value) => {
  if (kind === 'calendar') return { ok: true, ...previewCalendar(NEW_CAL), count: 38 };
  const ref = String(value).trim();
  const text = builtInText(ref.replace(/-/g, '–'), settings.general.translation);
  return text ? { ok: true, ref, text, translation: TRANSLATIONS[settings.general.translation].abbr }
    : { ok: true, ref: 'Psalm 46:10', text: 'Be still, and know that I am God: I will be exalted among the heathen, I will be exalted in the earth.', translation: 'KJV' };
};
const PLACES = [{ name: 'Smyrna, Georgia', country: 'US', lat: 33.8839, lon: -84.5144, tz: 'America/New_York' }, { name: 'Smyrna, Tennessee', country: 'US', lat: 35.9828, lon: -86.5186, tz: 'America/Chicago' },
  { name: 'Marietta, Georgia', country: 'US', lat: 33.9526, lon: -84.5499, tz: 'America/New_York' }, { name: 'Atlanta, Georgia', country: 'US', lat: 33.749, lon: -84.388, tz: 'America/New_York' }];
const geocode = (q) => PLACES.filter((x) => x.name.toLowerCase().includes(String(q || '').toLowerCase()));
function saveSampleBirthdays(body) {
  if (body.delete) BIRTHDAYS.splice(0, BIRTHDAYS.length, ...BIRTHDAYS.filter((b) => b.name !== body.delete));
  for (const b of body.birthdays || []) {
    const i = BIRTHDAYS.findIndex((x) => x.name === b.name);
    if (i >= 0) BIRTHDAYS[i] = b; else BIRTHDAYS.push(b);
  }
}
const phoneData = (x) => ({
  today: todayYmd(), expires: new Date(x.expires).toISOString(),
  settings: { appearance: settings.appearance, general: settings.general, screen: settings.screen, countdowns: settings.countdowns },
  birthdays: BIRTHDAYS, translations: Object.entries(TRANSLATIONS).map(([id, t]) => ({ id, ...t })),
});
const pairStatus = (code) => {
  const p = pairs[code];
  if (!p || p.expires < Date.now()) return { status: 'expired' };
  if (!p.value) return { status: 'waiting', expires: new Date(p.expires).toISOString() };
  if (p.kind === 'settings') return { status: p.ended ? 'ended' : 'claimed', kind: p.kind, device: p.device, submitted: p.submitted, changed: p.changed || '' };
  if (!p.preview) return { status: 'checking', kind: p.kind, device: p.device, submitted: p.submitted };
  return { status: p.preview.ok ? 'found' : 'error', kind: p.kind, device: p.device, submitted: p.submitted, preview: p.preview };
};
// How long the pretend check takes, like iCloud listing a big album (CHECK_SECONDS=50 npm run app for the worst case).
const CHECK_MS = { photos: (Number(process.env.CHECK_SECONDS) || 12) * 1000, calendar: 2500, verse: 600 };
// LOST_ANSWER=1: the first "Use this" saves the switch but its answer is lost (as a function timing out would),
// to see the screen check the state before saying anything.
let loseAnswer = !!process.env.LOST_ANSWER;
// A source as it stands, to switch back to.
const snapshot = (kind) => ({ ...sources[kind], previous: null, until: new Date(Date.now() + 7 * DAY).toISOString(), events: kind === 'calendar' ? current : null });
// Only the name and the date of a saved source reach the screen.
const shown = (src) => ({ ...src, previous: src.previous ? { name: src.previous.name, until: src.previous.until } : null });
function restore(kind, back) {
  const { until, events, ...was } = back;
  const prev = sources[kind].set ? snapshot(kind) : null;
  Object.assign(sources[kind], was, { previous: prev });
  if (kind === 'calendar' && events) current = events;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ── server ─────────────────────────────────────────────────
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', mp3: 'audio/mpeg', png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon' };
// Pages go out with the headers production sends (vercel.json), so what its Content-Security-Policy stops is
// stopped here too. The sample photos come from picsum.photos where the real ones come from iCloud's image host,
// so picsum is allowed exactly where that host is: take the host out of vercel.json and the accent stops following
// the photo here, as it would on the frame.
const ICLOUD_IMAGES = 'https://*.icloud-content.com';
const HEADERS = JSON.parse(fs.readFileSync(path.join(PUBLIC, '..', 'vercel.json'), 'utf8')).headers.find((h) => h.source === '/(.*)').headers
  .map((h) => ({ ...h, value: h.value.replace(ICLOUD_IMAGES, `${ICLOUD_IMAGES} http://${HERE} https://picsum.photos https://*.picsum.photos`) }));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (d, status = 200) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); };
  let body = '';
  for await (const c of req) body += c;
  try { body = body && req.headers['content-type']?.includes('json') ? JSON.parse(body) : {}; } catch { body = {}; }

  if (url.pathname.startsWith('/api/')) {
    const p = url.pathname.slice(5);
    const POST = req.method === 'POST';
    if (p === 'version') return json({ version: 'dev' });
    if (p === 'state' || p === 'refresh') return json(await state());
    if (p === 'calendar') return json({ events: eventsBetween(current.events, url.searchParams.get('from'), url.searchParams.get('to')) });
    if (p === 'items' && !POST) return json({ items });
    if (p === 'lists') return json({ items, usuals: cfg.USUALS, name: settings.general.name });
    if (p === 'items') { if (!items.some((i) => !i.done && i.list === body.list && i.text.toLowerCase() === body.text.trim().toLowerCase())) items.push({ id: randomUUID(), list: body.list, text: body.text.trim(), done: false, created_at: new Date().toISOString() }); return json({ items }); }
    if (p === 'items/toggle') { items = items.map((i) => (i.id === body.id ? { ...i, done: !i.done, done_at: i.done ? null : new Date().toISOString() } : i)); return json({ items }); }
    if (p === 'items/clear') { items = items.filter((i) => !(i.list === body.list && i.done)); return json({ items }); }
    if (p === 'items/delete') { items = items.filter((i) => i.id !== body.id); return json({ items }); }
    if (p === 'note' && POST) { note = { ...cleanNote(body.note), updated: new Date().toISOString() }; return json({ note }); }

    if (p === 'settings') {
      const d = defaults();
      if (!(body.key in d)) return json({ error: 'unknown setting' }, 400);
      settings = { ...settings, [body.key]: Array.isArray(d[body.key]) ? body.value : { ...settings[body.key], ...body.value } };
      return json(await state());
    }
    if (p === 'geocode') return json({ places: geocode(url.searchParams.get('q')) });

    if (p === 'pair/start') {
      const code = newCode();
      pairs[code] = { kind: body.kind, expires: Date.now() + 10 * 60000 };
      return json({ code, expires: new Date(pairs[code].expires).toISOString(), url: `http://${req.headers.host}/${body.kind === 'settings' ? 'phone' : 'pair'}?c=${code}` });
    }
    if (p === 'pair/status') return json(pairStatus(url.searchParams.get('c')));
    if (p === 'album/load') {
      if (!sources.photos.set) return json({ changed: false });
      if (body.retry) icloudDown = false;
      return json(await albumStep(sources.photos.url, albumStore, { started: Date.now(), retry: !!body.retry }));
    }
    if (p === 'photos') {
      if (!sources.photos.set) return json({ stale: true, gen: '' });
      return json(await albumPage(sources.photos.url, albumStore, url.searchParams.get('gen') || '', url.searchParams.get('from')));
    }
    if (p === 'photos/urls') {
      if (!sources.photos.set) return json({ urls: {}, ttl: 0 });
      try { return json(await albumUrls(sources.photos.url, albumStore, body.ids)); } catch (err) { return json({ error: err.message }, 502); }
    }
    if (p === 'pair/check') {
      const x = pairs[String(body.code || '').toUpperCase()];
      if (x?.value && !x.preview && x.kind === 'photos') {
        // The real check: it lists the album and keeps the list, as the server does.
        const link = demoAlbum(x.value);
        const saved = await albumStore.get(listKey(link));
        try {
          x.preview = { ok: true, ...previewAlbum(await loadAlbum(link, { preview: true, list: saved, onList: (list) => albumStore.set(listKey(link), list) })) };
        } catch (err) { x.preview = { ok: false, error: err.message }; }
      } else if (x?.value && !x.preview) {
        await wait(CHECK_MS[x.kind] || 0);
        x.preview = samplePreview(x.kind, x.value);
      }
      return json(pairStatus(String(body.code || '').toUpperCase()));
    }
    if (p === 'pair/info') {
      const x = pairs[(url.searchParams.get('c') || '').toUpperCase()];
      return json(!x || x.expires < Date.now() ? { ok: false, reason: 'expired' } : x.value ? { ok: false, reason: 'used', kind: x.kind } : { ok: true, kind: x.kind });
    }
    if (p === 'pair/submit' || p === 'pair/typed') {
      const typed = p === 'pair/typed';
      const code = typed ? newCode() : String(body.code || '').toUpperCase();
      if (typed) pairs[code] = { kind: body.kind, expires: Date.now() + 10 * 60000 };
      const x = pairs[code];
      if (!x || x.expires < Date.now() || x.value) return json({ error: 'This code has expired. Ask the screen for a new one.' }, 400);
      try { x.value = checkValue(x.kind, body.value); } catch (err) { return typed ? json({ status: 'error', preview: { ok: false, error: err.message } }) : json({ error: err.message }, 400); }
      x.device = typed ? 'this screen' : deviceName(req.headers['user-agent']);
      x.submitted = new Date().toISOString();
      return json(typed ? { code, ...pairStatus(code) } : { kind: x.kind });
    }
    if (p === 'source/use') {
      const x = pairs[body.code];
      if (!x?.preview?.ok) return json({ error: 'Send the link again.' }, 400);
      await wait(x.kind === 'photos' ? 1500 : 800);
      const s = sources[x.kind];
      if (s.code !== body.code) {
        const prev = s.set ? snapshot(x.kind) : s.previous;
        if (x.kind === 'calendar') current = NEW_CAL;
        Object.assign(s, { set: true, name: x.preview.name, masked: maskLink(x.value), from: 'screen', code: body.code, previous: prev },
          x.kind === 'photos' ? { url: demoAlbum(x.value) } : { checked: new Date().toISOString(), ok: true, error: '' });
      }
      if (loseAnswer) { loseAnswer = false; return json({ error: 'FUNCTION_INVOCATION_TIMEOUT' }, 504); }
      return json(await state());
    }
    if (p === 'source/unlink') {
      const s = sources[body.kind];
      if (!s) return json({ error: 'bad kind' }, 400);
      if (s.set) Object.assign(s, { set: false, from: 'none', name: '', masked: '', code: '', previous: snapshot(body.kind) });
      return json(await state());
    }
    if (p === 'source/undo') {
      const s = sources[body.kind];
      if (!s?.previous) return json({ error: 'Nothing to switch back to.' }, 400);
      restore(body.kind, s.previous);
      return json(await state());
    }

    // Settings from a phone: the claimed code holds a session for 30 minutes.
    if (p === 'phone/claim') {
      const code = String(body.code || '').toUpperCase();
      const x = pairs[code];
      if (!x || x.kind !== 'settings' || x.expires < Date.now() || x.value) return json({ error: 'This code has run out or was already used. Ask the screen for a new one.' }, 400);
      x.value = randomUUID();
      Object.assign(x, { device: deviceName(req.headers['user-agent']), submitted: new Date().toISOString(), expires: Date.now() + 30 * 60000 });
      return json({ session: x.value, ...phoneData(x) });
    }
    if (p.startsWith('phone/')) {
      const x = Object.values(pairs).find((y) => y.kind === 'settings' && y.value && y.value === req.headers['x-phone-session'] && !y.ended && y.expires > Date.now());
      if (!x) return json({ error: 'This page has timed out. Scan the code on the screen again.' }, 401);
      if (p === 'phone/state') return json(phoneData(x));
      if (p === 'phone/geocode') return json({ places: geocode(url.searchParams.get('q')) });
      if (p === 'phone/settings') {
        if (!['general', 'screen', 'countdowns'].includes(body.key)) return json({ error: 'bad setting' }, 400);
        const d = defaults();
        settings = { ...settings, [body.key]: Array.isArray(d[body.key]) ? body.value : { ...settings[body.key], ...body.value } };
      }
      if (p === 'phone/birthdays') saveSampleBirthdays(body);
      if (p === 'phone/done') { x.ended = true; return json({ ok: true }); }
      x.changed = new Date().toISOString();
      return json(phoneData(x));
    }

    if (p === 'verses') return json(versesPage(url.searchParams.get('from')));
    if (p === 'verses/lookup') {
      const pv = samplePreview('verse', body.ref || '');
      return json({ ref: pv.ref, text: pv.text, translation: pv.translation });
    }
    if (p === 'verses/fav') { verseFavs = body.on ? [...new Set([body.ref, ...verseFavs])] : verseFavs.filter((r) => r !== body.ref); return json(versesPage()); }
    if (p === 'verses/pin') { versePin = body.on ? { ref: body.ref, text: body.text, who: body.who, from: todayYmd(), until: addDays(todayYmd(), 6) } : null; return json(versesPage()); }
    if (p === 'verses/add') { ours.push({ id: Date.now(), ref: body.ref, text: body.text, translation: body.translation, who: body.who, show: body.show, date: body.date || null, label: '' }); return json(versesPage()); }
    if (p === 'verses/delete') { ours = ours.filter((v) => v.id !== body.id); return json(versesPage()); }

    if (p === 'photos/flag') {
      const k = body.kind === 'photo' ? 'fav' : 'hidden';
      flags = { ...flags, [k]: body.on ? [...new Set([...flags[k], body.id])] : flags[k].filter((x) => x !== body.id) };
      return json(flags);
    }
    if (p === 'birthdays' && !POST) return json({ birthdays: BIRTHDAYS });
    if (p === 'birthdays') { saveSampleBirthdays(body); return json(await state()); }
    return json({ error: 'not found' }, 404);
  }

  // A sample photo's address, as the pretend iCloud gives it out: good until ?e=, then gone.
  if (url.pathname.startsWith('/photo/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    if (Number(url.searchParams.get('e')) * 1000 < Date.now()) { res.statusCode = 401; return res.end(); }
    res.statusCode = 302;
    res.setHeader('Location', `https://picsum.photos${url.pathname.slice(6)}`);
    return res.end();
  }

  const ROUTES = { '/': 'index.html', '/lists': 'lists.html', '/pair': 'pair.html', '/phone': 'phone.html', '/m': 'mobile.html' };
  const rel = ROUTES[url.pathname] || url.pathname.slice(1);
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', TYPES[file.split('.').pop()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  for (const h of HEADERS) res.setHeader(h.key, h.value);
  let out = fs.readFileSync(file);
  // ?at=09:05 pretends it's that time of day in the household's time zone (handy for screenshots).
  const fake = /^\d{1,2}:\d{2}$/.test(url.searchParams.get('at') || '') && rel === 'index.html' && url.searchParams.get('at');
  if (fake) out = String(out).replace('<head>', `<head><script>(function(){var D=Date,off=${zoned(todayYmd(), ...fake.split(':').map(Number))}-D.now();
    function F(){return arguments.length?new (Function.prototype.bind.apply(D,[null].concat([].slice.call(arguments))))():new D(D.now()+off)}
    F.prototype=D.prototype;F.now=function(){return D.now()+off};F.parse=D.parse;F.UTC=D.UTC;window.Date=F;})()</script>`);
  res.end(out);
});
// The sample album is loaded before the first page is served, through the same steps.
for (let r = { more: true }; r.more;) r = await albumStep(sources.photos.url, albumStore);
server.listen(PORT, '127.0.0.1', () => console.log(`Superscreen: http://localhost:${PORT}/?k=app  (on a phone: /m?k=app)`));
