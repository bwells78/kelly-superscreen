// US holidays, worked out locally (no network). Used by the screen and by the server's countdowns.
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// The n-th given weekday (0 = Sunday) of a month (1–12); n = -1 is the last one.
function nth(y, m, weekday, n) {
  if (n > 0) {
    const first = new Date(y, m - 1, 1).getDay();
    return ymd(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(y, m, 0).getDate();
  const last = new Date(y, m - 1, lastDay).getDay();
  return ymd(y, m, lastDay - ((last - weekday + 7) % 7));
}

// Western Easter (anonymous Gregorian algorithm).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}

// name: as shown on the calendar; short: as shown in Coming up; major: counted down to on Home.
const cache = {};
export function holidaysFor(y) {
  if (cache[y]) return cache[y];
  const list = [
    [ymd(y, 1, 1), 'New Year’s Day', 'New Year’s', true],
    [nth(y, 1, 1, 3), 'Martin Luther King Jr. Day', 'MLK Day', false],
    [ymd(y, 2, 14), 'Valentine’s Day', 'Valentine’s Day', true],
    [nth(y, 2, 1, 3), 'Presidents’ Day', 'Presidents’ Day', false],
    [ymd(y, 3, 17), 'St. Patrick’s Day', 'St. Patrick’s Day', false],
    [easter(y), 'Easter', 'Easter', true],
    [nth(y, 5, 0, 2), 'Mother’s Day', 'Mother’s Day', true],
    [nth(y, 5, 1, -1), 'Memorial Day', 'Memorial Day', false],
    [nth(y, 6, 0, 3), 'Father’s Day', 'Father’s Day', true],
    [ymd(y, 7, 4), 'Independence Day', 'July 4th', true],
    [nth(y, 9, 1, 1), 'Labor Day', 'Labor Day', false],
    [ymd(y, 10, 31), 'Halloween', 'Halloween', true],
    [ymd(y, 11, 11), 'Veterans Day', 'Veterans Day', false],
    [nth(y, 11, 4, 4), 'Thanksgiving', 'Thanksgiving', true],
    [ymd(y, 12, 24), 'Christmas Eve', 'Christmas Eve', false],
    [ymd(y, 12, 25), 'Christmas Day', 'Christmas', true],
    [ymd(y, 12, 31), 'New Year’s Eve', 'New Year’s Eve', false],
  ].map(([date, name, short, major]) => ({ date, name, short, major }));
  cache[y] = list.sort((a, b) => (a.date < b.date ? -1 : 1));
  return cache[y];
}

export function holidayOn(date, maxLength = Infinity) {
  const h = holidaysFor(Number(date.slice(0, 4))).find((x) => x.date === date);
  return h ? (h.name.length > maxLength ? h.short : h.name) : null;
}

// Major holidays from `from` (inclusive) for the next `days` days.
export function upcomingHolidays(from, days = 120) {
  const y = Number(from.slice(0, 4));
  const end = new Date(`${from}T12:00:00`);
  end.setDate(end.getDate() + days);
  const to = ymd(end.getFullYear(), end.getMonth() + 1, end.getDate());
  return [...holidaysFor(y), ...holidaysFor(y + 1)].filter((h) => h.major && h.date >= from && h.date <= to);
}
