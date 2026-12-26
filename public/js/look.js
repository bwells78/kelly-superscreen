// Light or dark, from the family's choice (Light, Auto or Dark), the sun and quiet hours. Times are wall-clock strings
// in the household's zone ("YYYY-MM-DDTHH:MM"), so this works the same in a test as on the screen.
//   o = { mode, at, quietFrom, quietTo, sun }
//   at: when the choice was made, as a wall-clock string ('' if never). sun(ymd) gives { rise, set } for that day.
// Quiet hours turn the screen dark, except that a choice made during them holds until the next quiet hours begin.

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// When the quiet hours `now` is in began, or '' outside them.
export function quietStart(now, from, to) {
  const ymd = now.slice(0, 10);
  const hm = now.slice(11, 16);
  if (from < to) return hm >= from && hm < to ? `${ymd}T${from}` : '';
  if (hm >= from) return `${ymd}T${from}`;
  return hm < to ? `${addDays(ymd, -1)}T${from}` : '';
}

// quiet: in quiet hours. held: and the choice was made during them, so it wins.
export function lookAt(now, o) {
  const q = quietStart(now, o.quietFrom, o.quietTo);
  const held = !!q && !!o.at && o.at >= q;
  const s = o.sun(now.slice(0, 10));
  const night = now < s.rise || now >= s.set;
  const chosen = o.mode === 'dark' || (o.mode === 'auto' && night);
  return { dark: q && !held ? true : chosen, quiet: !!q, held, night };
}

// The next time the screen changes between light and dark, and why, or null if it never does.
export function nextChange(now, o) {
  const dark = lookAt(now, o).dark;
  const ymd = now.slice(0, 10);
  const times = [];
  for (let i = 0; i < 3; i++) {
    const d = addDays(ymd, i);
    const s = o.sun(d);
    times.push([s.rise, 'sunrise'], [s.set, 'sunset'], [`${d}T${o.quietFrom}`, 'quiet'], [`${d}T${o.quietTo}`, 'quiet-end']);
  }
  times.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [at, why] of times) if (at > now && lookAt(at, o).dark !== dark) return { at, why };
  return null;
}

// What a tap on Home's button picks: whatever changes the screen. From Auto that's the opposite of what Auto shows
// now; from a choice quiet hours are holding dark, that choice again (picked now, so it shows); otherwise the other
// fixed look, or Auto when the screen already looks the way Auto would.
export function nextMode(now, o) {
  const dark = lookAt(now, o).dark;
  if (o.mode === 'auto') return dark ? 'light' : 'dark';
  if ((o.mode === 'dark') !== dark) return o.mode;
  const autoDark = lookAt(now, { ...o, mode: 'auto', at: now }).dark;
  return dark === autoDark ? 'auto' : o.mode === 'dark' ? 'light' : 'dark';
}

export const MODE_NAME = { light: 'Light', auto: 'Auto', dark: 'Dark' };
export const MODE_ICON = { light: 'sun', auto: 'mode', dark: 'moon' };
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WHY = { sunrise: 'sunrise', sunset: 'sunset', quiet: 'quiet hours', 'quiet-end': 'quiet hours end' };

// One line saying what the screen is doing and until when: for the message after a tap and the note in Settings.
// time(w) writes a wall-clock time the household's way ("9:30 PM").
export function lookLine(now, o, time) {
  const l = lookAt(now, o);
  const c = nextChange(now, o);
  if (!c) return `${MODE_NAME[o.mode]} all day and night`;
  const ymd = c.at.slice(0, 10);
  const day = ymd === now.slice(0, 10) ? '' : ymd === addDays(now.slice(0, 10), 1) ? 'tomorrow ' : `on ${DOW[new Date(`${ymd}T12:00:00Z`).getUTCDay()]} `;
  const when = `${day}at ${time(c.at)}`;
  // Quiet hours are holding the screen dark where the choice itself would be light (until when they end, or sunrise).
  if (l.quiet && !l.held && !lookAt(now, { ...o, at: now }).dark) return `Dark for quiet hours until ${time(c.at)}`;
  return o.mode === 'auto' ? `Auto: ${l.dark ? 'dark' : 'light'} until ${WHY[c.why]} ${when}` : `${MODE_NAME[o.mode]} until ${WHY[c.why]} ${when}`;
}
