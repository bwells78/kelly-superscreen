// The verse of the day, in the translation chosen in Settings, plus the family's own verses and favorites.
// Only public-domain translations are offered, so no licence or API key is needed.
import DAILY from './verses-data.js';

export const TRANSLATIONS = {
  kjv: { abbr: 'KJV', name: 'King James Version' },
  web: { abbr: 'WEB', name: 'World English Bible' },
  asv: { abbr: 'ASV', name: 'American Standard Version' },
};
export const DEFAULT_TRANSLATION = 'kjv';
const pick = (t) => (TRANSLATIONS[t] ? t : DEFAULT_TRANSLATION);

const BY_REF = Object.fromEntries(Object.entries(DAILY).map(([md, v]) => [v.ref, md]));
const MIX_EVERY = 5; // a family verse "in the mix" takes every fifth day

const dayNumber = (ymd) => Math.floor(Date.parse(`${ymd}T12:00:00Z`) / 86400000);

// Text of a built-in verse by reference, in a translation. Null when it isn't one of the 366.
export function builtInText(ref, translation) {
  const md = BY_REF[ref];
  return md ? DAILY[md][pick(translation)] : null;
}

// What shows on a given day. custom: rows from frame_verses; pin: { ref, text?, from, until } from "Keep all week".
export function verseFor(ymd, translation, custom = [], pin = null) {
  const t = pick(translation);
  const md = ymd.slice(5);
  const base = { date: ymd, translation: TRANSLATIONS[t].abbr };
  const ours = (v) => ({ ...base, ref: v.ref, text: v.text, kind: 'ours', who: v.who || '', id: v.id, translation: v.translation || '' });

  const once = custom.find((v) => v.show === 'today' && v.show_date === ymd);
  if (once) return ours(once);
  const yearly = custom.find((v) => v.show === 'date' && v.show_date && v.show_date.slice(5) === md);
  if (yearly) return ours(yearly);
  if (pin && pin.from <= ymd && ymd <= pin.until) {
    const text = builtInText(pin.ref, t);
    if (text) return { ...base, ref: pin.ref, text, kind: 'daily', pinned: true };
    if (pin.text) return { ...base, ref: pin.ref, text: pin.text, kind: 'ours', who: pin.who || '', pinned: true, translation: pin.translation || '' };
  }
  const mix = custom.filter((v) => v.show === 'mix').sort((a, b) => a.id - b.id);
  const n = dayNumber(ymd);
  if (mix.length && n % MIX_EVERY === 0) return ours(mix[Math.floor(n / MIX_EVERY) % mix.length]);
  const d = DAILY[md] || DAILY['01-01'];
  return { ...base, ref: d.ref, text: d[t], kind: 'daily' };
}

// "psalm 46 10" → "Psalm 46:10" style references that bible-api.com understands.
export function normalizeRef(ref) {
  return String(ref || '').trim().replace(/\s+/g, ' ').replace(/[–—]/g, '-').replace(/(\d)\s*[.:]\s*(\d)/g, '$1:$2').slice(0, 60);
}

// Looks up any reference (bible-api.com serves public-domain translations). Returns { ref, text }.
export async function lookupVerse(ref, translation) {
  const clean = normalizeRef(ref);
  if (!/^[1-3]?\s?[A-Za-z][A-Za-z .]+\s\d+(:\d+(-\d+)?)?$/.test(clean)) throw new Error('Try a reference like Psalm 46:10.');
  const res = await fetch(`https://bible-api.com/${encodeURIComponent(clean)}?translation=${pick(translation)}`, { signal: AbortSignal.timeout(10000) });
  if (res.status === 404) throw new Error('Couldn’t find that verse.');
  if (!res.ok) throw new Error('The verse lookup isn’t answering. Try again soon.');
  const j = await res.json();
  if (!j.verses?.length || j.verses.length > 12) throw new Error('Pick a shorter passage (up to a few verses).');
  const text = j.verses.map((v) => v.text).join(' ').replace(/\s+/g, ' ').trim()
    .replace(/(^|[\s(])'/g, '$1‘').replace(/'/g, '’').replace(/(^|[\s(])"/g, '$1“').replace(/"/g, '”');
  return { ref: j.reference.replace(/-/g, '–'), text };
}
