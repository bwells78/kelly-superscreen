// Small helpers shared by every view: escaping, the API, and dates and times in the household's time zone.
import { token } from '/shared.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const pad = (n) => String(n).padStart(2, '0');
// Resolves when an image can be painted without a blank frame, or after `ms` if it's slow or broken.
export const decoded = (img, ms = 1500) => Promise.race([img.decode().catch(() => {}), new Promise((r) => { setTimeout(r, ms); })]);

export async function api(path, { method = 'GET', body, timeout = 0 } = {}) {
  const ctl = timeout ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeout);
  let res, data;
  try {
    res = await fetch(`/api/${path}`, {
      method: body ? 'POST' : method,
      headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl?.signal,
    });
    data = await res.json().catch(() => ({}));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ── time ─────────────────────────────────────────────────────────────────────
// The screen always shows the household's time zone (Settings → Time zone), whatever the device is set to.
export const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DOW3 = DOW.map((d) => d.slice(0, 3));
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MON3 = MONTHS.map((m) => m.slice(0, 3));

const loc = { tz: 'America/New_York', h24: false };
let partsFmt;
export function setLocale({ tz, clock }) {
  loc.tz = tz || loc.tz;
  loc.h24 = clock === '24';
  partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: loc.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
setLocale({});
export const is24 = () => loc.h24;

// Wall-clock time in the household's zone, as "YYYY-MM-DDTHH:MM" (the form Open-Meteo uses).
export function wall(ms = Date.now()) {
  const p = {};
  for (const x of partsFmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${pad(+p.hour % 24)}:${p.minute}`;
}
export const todayYmd = () => wall().slice(0, 10);
// Minutes between two wall-clock strings (b − a).
export const wallMs = (w) => Date.parse(`${w.length === 10 ? `${w}T00:00` : w.slice(0, 16)}:00Z`);
export const minutesBetween = (a, b) => Math.round((wallMs(b) - wallMs(a)) / 60000);
// The instant (ms) at which the household's clock reads `w`.
export function zonedMs(w) {
  let ms = wallMs(w);
  for (let i = 0; i < 2; i++) ms -= wallMs(wall(ms)) - wallMs(w);
  return ms;
}

export const ymdParts = (ymd) => ({ y: +ymd.slice(0, 4), m: +ymd.slice(5, 7), d: +ymd.slice(8, 10) });
export const dowOf = (ymd) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).getUTCDay();
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd.slice(0, 10)}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
export const monthStart = (ymd) => `${ymd.slice(0, 7)}-01`;
export const addMonths = (ymd, n) => {
  const { y, m } = ymdParts(ymd);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}-01`;
};

// "3:42" + "PM", or "15:42" + "" on a 24-hour clock.
export function clock(w) {
  const h = +w.slice(11, 13), m = w.slice(14, 16);
  if (loc.h24) return { t: `${pad(h)}:${m}`, ap: '' };
  return { t: `${h % 12 || 12}:${m}`, ap: h < 12 ? 'AM' : 'PM' };
}
export const timeShort = (w) => clock(w).t;                                   // "4:30" in tables
// A time at the head of a list row: shorter times move right so every colon lines up under the longest one.
export const tcol = (t) => `<span class="tcol"><span aria-hidden="true">00:00</span><span>${t}</span></span>`;
export const timeFull = (w) => { const c = clock(w); return c.ap ? `${c.t} ${c.ap}` : c.t; }; // "4:30 PM"
// "6 PM" / "12 AM" for hour marks, "18:00" on a 24-hour clock.
export function hourLabel(w) {
  const h = +w.slice(11, 13);
  if (loc.h24) return `${pad(h)}:00`;
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}
// "4" or "4:30" for spans like "4 to 5:30".
export function timeTerse(w) {
  const c = clock(w);
  return !loc.h24 && c.t.endsWith(':00') ? c.t.slice(0, -3) : c.t;
}

export const longDate = (ymd) => { const { m, d } = ymdParts(ymd); return `${MONTHS[m - 1]} ${d}`; };   // December 23
export const shortDate = (ymd) => { const { m, d } = ymdParts(ymd); return `${MON3[m - 1]} ${d}`; };    // Dec 23
export const dowShortDate = (ymd) => `${DOW3[dowOf(ymd)]}, ${shortDate(ymd)}`;                         // Wed, Dec 23

// Events carry ISO instants (timed) or YYYY-MM-DD (all-day, end exclusive). These give wall-clock strings.
export const evStart = (e) => (e.allDay ? `${e.start}T00:00` : wall(Date.parse(e.start)));
export const evEnd = (e) => (e.allDay ? `${e.end}T00:00` : wall(Date.parse(e.end)));

// Events on a given day, all-day first. Timed events belong to the day they start on.
export function eventsOn(events, ymd) {
  const all = [], timed = [];
  for (const e of events) {
    if (e.allDay) { if (e.start <= ymd && e.end > ymd) all.push(e); }
    else if (evStart(e).slice(0, 10) === ymd) timed.push(e);
  }
  timed.sort((a, b) => (a.start < b.start ? -1 : 1));
  return { all, timed };
}

// A smooth curve through points (Catmull-Rom as cubic Béziers), as in the mockups.
export function curve(p) {
  let d = `M${p[0][0]} ${p[0][1].toFixed(1)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
    d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
  }
  return d;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const possessive = (name) => (name.endsWith('s') ? `${name}’` : `${name}’s`);
