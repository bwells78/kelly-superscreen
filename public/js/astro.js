// Sun and moon times worked out on the device, so nothing is fetched for them.
// Formulas from SunCalc by Vladimir Agafonkin (BSD-2-Clause, github.com/mourner/suncalc).
const { PI, sin, cos, tan, asin, atan2, acos } = Math;
const rad = PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, e = rad * 23.4397, J0 = 0.0009;

const toDays = (ms) => ms / dayMs - 0.5 + J1970 - J2000;
const fromJulian = (j) => (j + 0.5 - J1970) * dayMs;
const rightAscension = (l, b) => atan2(sin(l) * cos(e) - tan(b) * sin(e), cos(l));
const declination = (l, b) => asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l));
const altitude = (H, phi, dec) => asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;
const refraction = (h) => { h = Math.max(h, 0); return 0.0002967 / tan(h + 0.00312536 / (h + 0.08901179)); };
const solarMeanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (M) => M + rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M)) + rad * 102.9372 + PI;
const sunCoords = (d) => { const L = eclipticLongitude(solarMeanAnomaly(d)); return { dec: declination(L, 0), ra: rightAscension(L, 0) }; };
const approxTransit = (Ht, lw, n) => J0 + (Ht + lw) / (2 * PI) + n;
const solarTransitJ = (ds, M, L) => J2000 + ds + 0.0053 * sin(M) - 0.0069 * sin(2 * L);

// Sunrise and sunset (ms) for the day containing `ms`. Null near the poles when the sun doesn't rise or set.
export function sunTimes(ms, lat, lon) {
  const lw = rad * -lon, phi = rad * lat, d = toDays(ms);
  const n = Math.round(d - J0 - lw / (2 * PI));
  const ds = approxTransit(0, lw, n), M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
  const noon = solarTransitJ(ds, M, L);
  const w = acos((sin(-0.833 * rad) - sin(phi) * sin(dec)) / (cos(phi) * cos(dec)));
  if (Number.isNaN(w)) return { rise: null, set: null };
  const set = solarTransitJ(approxTransit(w, lw, n), M, L);
  return { rise: fromJulian(noon - (set - noon)), set: fromJulian(set) };
}

function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * sin(M), b = rad * 5.128 * sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * cos(M) };
}

function moonAltitude(ms, lat, lon) {
  const d = toDays(ms), c = moonCoords(d);
  const h = altitude(siderealTime(d, rad * -lon) - c.ra, rad * lat, c.dec);
  return h + refraction(h);
}

// fraction lit (0–1) and phase (0 new, .25 first quarter, .5 full, .75 last quarter).
export function moonPhase(ms) {
  const d = toDays(ms), s = sunCoords(d), m = moonCoords(d), sdist = 149598000;
  const phi = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra));
  const inc = atan2(sdist * sin(phi), m.dist - sdist * cos(phi));
  const angle = atan2(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
  return { fraction: (1 + cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / PI };
}

export function moonName(phase) {
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return names[Math.round(phase * 8) % 8];
}

// Moonrise and moonset (ms) in the 24 hours from `start`.
export function moonTimes(start, lat, lon) {
  const hc = 0.133 * rad, at = (h) => moonAltitude(start + h * 3600000, lat, lon) - hc;
  let h0 = at(0), rise = null, set = null;
  for (let i = 1; i <= 24; i += 2) {
    const h1 = at(i), h2 = at(i + 1);
    const a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2, xe = -b / (2 * a), ye = (a * xe + b) * xe + h1, d = b * b - 4 * a * h1;
    let roots = 0, x1 = 0, x2 = 0;
    if (d >= 0) {
      const dx = Math.sqrt(d) / (Math.abs(a) * 2);
      x1 = xe - dx; x2 = xe + dx;
      if (Math.abs(x1) <= 1) roots++;
      if (Math.abs(x2) <= 1) roots++;
      if (x1 < -1) x1 = x2;
    }
    if (roots === 1) { if (h0 < 0) rise = i + x1; else set = i + x1; }
    else if (roots === 2) { rise = i + (ye < 0 ? x2 : x1); set = i + (ye < 0 ? x1 : x2); }
    if (rise !== null && set !== null) break;
    h0 = h2;
  }
  return { rise: rise === null ? null : start + rise * 3600000, set: set === null ? null : start + set * 3600000 };
}
