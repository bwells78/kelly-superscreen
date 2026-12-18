// Demo mode: runs the screen on your computer with made-up events, lists and photos.
// No accounts, no database. Real weather for HOME if you're online.
//   npm run demo   →   open http://localhost:4180/?k=demo
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { laneEvents, todayInTz } from '../lib/calendar.js';
import { loadWeather } from '../lib/weather.js';
import * as cfg from '../lib/config.js';

const PORT = Number(process.env.PORT) || 4180;
const PUBLIC = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');

// ── made-up data ────────────────────────────────────────────
const at = (dayOffset, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); return d; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const [a, b] = cfg.PEOPLE.filter((p) => !p.kid && p.id !== cfg.FAMILY).map((p) => p.id);
let n = 0;
const ev = (person, kind, title, day, h, m, mins, loc = '') => ({
  id: `demo:${n}`, uid: `demo-${n++}`, title, loc, person, kind, allDay: false,
  start: at(day, h, m).toISOString(), end: new Date(+at(day, h, m) + mins * 60000).toISOString(),
});
const allDay = (person, title, day, days = 1) => ({
  id: `demo:${n}`, uid: `demo-${n++}`, title, loc: '', person, kind: 'personal', allDay: true,
  start: ymd(at(day, 0)), end: ymd(at(day + days, 0)),
});
const byCal = { demo: [
  ev(a, 'work', 'Team standup', 0, 9, 30, 30), ev(a, 'work', 'Planning review', 0, 13, 0, 60),
  ev(a, 'personal', 'Dentist', 0, 16, 0, 45, '12 Main St'),
  ev(b, 'personal', 'Run club', 0, 7, 0, 60), ev(b, 'work', 'Client call', 0, 11, 0, 60),
  ev(b, 'personal', 'Preschool pick-up', 0, 15, 0, 30), ev(b, 'personal', 'Swim lesson', 0, 17, 0, 45, 'Rec center'),
  ev(a, 'personal', 'Dinner with the neighbors', 0, 18, 30, 120), ev(b, 'personal', 'Dinner with the neighbors', 0, 18, 30, 120),
  allDay(b, 'Pajama day at school', 1), ev(a, 'personal', 'Soccer practice', 2, 10, 0, 60),
  ev(b, 'work', 'Offsite', 3, 9, 0, 480), allDay(a, 'Grandma visiting', 4, 3), ev(a, 'personal', 'Farmers market', 5, 9, 0, 90),
] };
let lanes = {};
let items = [
  ...['Milk', 'Eggs', 'Bananas', 'Coffee', 'Dish soap', 'Birthday candles'].map((text, i) => ({ list: 'shopping', text, done: i === 3 })),
  ...['Book flights', 'Return library books', 'Schedule oil change'].map((text) => ({ list: 'todo', text, done: false })),
].map((i) => ({ id: randomUUID(), created_at: new Date().toISOString(), done_at: null, ...i }));
let notes = { digest: null, reminders: [{ id: 1, title: 'Library books due Friday', body: 'Three in the bin by the door.', who: '', urgent: false, created_at: new Date().toISOString() }] };
if (process.argv.includes('--digest')) {
  notes.digest = { id: 2, created_at: new Date().toISOString(), title: 'A full afternoon, a slow evening',
    body: `${cfg.PEOPLE[0].name} has standup, then a planning review after lunch and the dentist at 4.\n${cfg.PEOPLE[1].name} has pick-up at 3 and swim at 5.\nDinner with the neighbors at 6:30.\n- **Pack swim bag**\n- Buy birthday candles` };
}
// Picsum serves free sample photos.
const photos = Array.from({ length: 12 }, (_, i) => {
  const portrait = i % 4 === 3;
  return { url: `https://picsum.photos/seed/superscreen${i}/${portrait ? '1080/1440' : '1920/1080'}#`, w: portrait ? 1080 : 1920, h: portrait ? 1440 : 1080, taken: Date.now() - i * 40 * 86400000 };
});

// Sample weather by default (so screenshots look the same any time of day); --live-weather uses HOME's real forecast.
const icons = ['sun', 'sun', 'partly', 'partly', 'cloud', 'rain', 'sun'];
let weather = {
  now: { t: 64, feels: 63, icon: 'sun', text: 'Clear' }, hi: 71, lo: 52, advice: 'Big swing today. Layers.',
  hours: ['Now', '11a', '12p', '1p', '2p', '3p', '4p', '5p'].map((label, i) => ({ label, t: 64 + Math.min(i, 4) * 2 - Math.max(0, i - 5), pop: 0, icon: i < 4 ? 'sun' : 'partly', text: '' })),
  days: Array.from({ length: 7 }, (_, i) => ({ date: ymd(at(i, 0)), hi: 71 - (i % 3) * 3, lo: 52 - (i % 2) * 2, pop: icons[i] === 'rain' ? 70 : 0, icon: icons[i], text: '' })),
};
if (process.argv.includes('--live-weather')) {
  try { weather = await loadWeather(); } catch { console.log('(offline: using sample weather)'); }
}

const state = () => ({
  version: 'dev', today: todayInTz(), tz: cfg.TZ, place: cfg.HOME.name, household: cfg.HOUSEHOLD,
  people: cfg.PEOPLE, family: cfg.FAMILY, events: laneEvents(byCal, lanes),
  calendars: { configured: 1, errors: [] }, weather, items, usuals: cfg.USUALS, chores: cfg.CHORES,
  joke: { setup: 'What do you call a dinosaur that is sleeping?', punchline: 'A dino-snore!', emoji: '🦕' },
  countdowns: cfg.COUNTDOWNS.filter((c) => c.date >= todayInTz()), photos, notes,
  birthdays: [{ name: 'Grandpa', date: ymd(at(3, 0)), in: 3, turns: null }],
});

// ── server ─────────────────────────────────────────────────
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', mp3: 'audio/mpeg', png: 'image/png' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (d) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); };
  let body = '';
  for await (const c of req) body += c;
  body = body && req.headers['content-type']?.includes('json') ? JSON.parse(body) : {};

  if (url.pathname.startsWith('/api/')) {
    const p = url.pathname.slice(5);
    if (p === 'version') return json({ version: 'dev' });
    if (p === 'state' || p === 'refresh') return json(state());
    if (p === 'items' && req.method === 'GET') return json({ items });
    if (p === 'items') { if (!items.some((i) => !i.done && i.list === body.list && i.text.toLowerCase() === body.text.trim().toLowerCase())) items.push({ id: randomUUID(), list: body.list, text: body.text.trim(), done: false, created_at: new Date().toISOString() }); return json({ items }); }
    if (p === 'items/toggle') { items = items.map((i) => (i.id === body.id ? { ...i, done: !i.done } : i)); return json({ items }); }
    if (p === 'items/clear') { items = items.filter((i) => !(i.list === body.list && i.done)); return json({ items }); }
    if (p === 'items/delete') { items = items.filter((i) => i.id !== body.id); return json({ items }); }
    if (p === 'notes/dismiss') { notes.reminders = notes.reminders.filter((r) => r.id !== body.id); return json({ notes }); }
    if (p === 'lane') { if (body.lane === 'auto') delete lanes[body.uid]; else lanes[body.uid] = body.lane; return json(state()); }
    res.statusCode = 404; return json({ error: 'not found' });
  }
  const rel = url.pathname === '/' ? 'index.html' : url.pathname === '/lists' ? 'lists.html' : url.pathname === '/inbox' ? 'inbox.html' : url.pathname.slice(1);
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', TYPES[file.split('.').pop()] || 'application/octet-stream');
  let out = fs.readFileSync(file);
  // ?at=09:05 pretends it's that time of day (handy for screenshots).
  const fake = /^\d{1,2}:\d{2}$/.test(url.searchParams.get('at') || '') && rel === 'index.html' && url.searchParams.get('at');
  if (fake) out = String(out).replace('<head>', `<head><script>(function(){var D=Date,t=new D(),p='${fake}'.split(':');t.setHours(+p[0],+p[1],0,0);var off=t-D.now();
    function F(){return arguments.length?new (Function.prototype.bind.apply(D,[null].concat([].slice.call(arguments))))():new D(D.now()+off)}
    F.prototype=D.prototype;F.now=function(){return D.now()+off};F.parse=D.parse;F.UTC=D.UTC;window.Date=F;})()</script>`);
  res.end(out);
}).listen(PORT, '127.0.0.1', () => console.log(`Superscreen demo: http://localhost:${PORT}/?k=demo  (phone lists: /lists?k=demo)`));
