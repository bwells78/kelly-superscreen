// The accent: a colour taken from the photo on Home.
//
// Only the hue (and how vivid it is) comes from the photo. How light or dark each accent colour is never changes:
// every one is made at a fixed brightness, so text in the accent is exactly as easy to read over a blue photo as over
// an orange one. The sums are done in OKLab, where equal steps look equal and a hue keeps looking like itself as it
// gets lighter or darker. Nothing here touches the page, so `npm test` can check it.

const lin = (u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const gam = (u) => (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055);

// sRGB, 0 to 255 → OKLab.
export function toLab([r, g, b]) {
  r = lin(r / 255); g = lin(g / 255); b = lin(b / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// OKLab → linear-light sRGB. A colour the screen can't show comes back with a channel below 0 or above 1.
function toLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

// OKLab → sRGB, 0 to 255, whole numbers.
export const toRgb = (lab) => toLinear(lab).map((u) => Math.round(255 * gam(Math.min(1, Math.max(0, u)))));

// How bright a colour is, 0 (black) to 1 (white), as contrast ratios count it.
export const luminance = ([r, g, b]) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
export const contrast = (a, b) => {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

const SLACK = 0.0005;
const showable = (rgb) => rgb.every((u) => u >= -SLACK && u <= 1 + SLACK);
const glow = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// The colour of hue `h` (radians) that is exactly as bright as `y`, as vivid as the screen can show up to `most`.
function shade(h, y, most) {
  const at = (c) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const L = (lo + hi) / 2;
      if (glow(toLinear([L, c * Math.cos(h), c * Math.sin(h)])) < y) lo = L; else hi = L;
    }
    return [(lo + hi) / 2, c * Math.cos(h), c * Math.sin(h)];
  };
  const lab = at(most);
  if (showable(toLinear(lab))) return lab;
  let lo = 0, hi = most;
  for (let i = 0; i < 16; i++) {
    const c = (lo + hi) / 2;
    if (showable(toLinear(at(c)))) lo = c; else hi = c;
  }
  return at(lo);
}

// ── which colour ────────────────────────────────────────────────────────────
// A photo's signature colour is the hue that carries the most colour in it: every pixel votes for its hue, and a
// vivid pixel's vote counts for much more than a dull one's, so a red hat in a grey street wins over the street, and
// a lawn wins over a small red ball on it. Greys, and pixels too dark or too bright to have a real colour, don't vote.
const BINS = 36;
const FAINT = 0.03; // less chroma than this is a grey
const SPREAD = [1, 2, 3, 2, 1];

// `px` is RGBA bytes (a small copy of the photo is plenty). Returns { h, c, lean }: the hue in radians, how vivid the
// photo is in that hue, and which way its other colours lean (see deep()); or null for a photo with no colour to
// speak of (black and white, or very nearly).
export function tintOf(px) {
  const votes = new Float64Array(BINS), as = new Float64Array(BINS), bs = new Float64Array(BINS);
  let n = 0, all = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    n++;
    const [L, a, b] = toLab([px[i], px[i + 1], px[i + 2]]);
    const c = Math.hypot(a, b);
    if (c < FAINT || L < 0.18 || L > 0.97) continue;
    const vote = c * c;
    const bin = Math.floor((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1 * BINS) % BINS;
    votes[bin] += vote; as[bin] += vote * a; bs[bin] += vote * b;
    all += vote;
  }
  if (!n || all / n < 0.00012) return null;
  let best = 0, top = -1;
  for (let i = 0; i < BINS; i++) {
    let v = 0;
    for (let k = -2; k <= 2; k++) v += SPREAD[k + 2] * votes[(i + k + BINS) % BINS];
    if (v > top) { top = v; best = i; }
  }
  let v = 0, a = 0, b = 0;
  for (let k = -2; k <= 2; k++) {
    const i = (best + k + BINS) % BINS;
    v += votes[i]; a += as[i]; b += bs[i];
  }
  // Whether the rest of the photo's colour lies more on the green side of yellow (1) or the orange side (-1).
  const between = (from, to) => votes.slice(from / 360 * BINS, to / 360 * BINS).reduce((sum, x) => sum + x, 0);
  const warm = between(30, 90), green = between(120, 180);
  return { h: Math.atan2(b, a), c: Math.hypot(a, b) / v, lean: warm + green ? (green - warm) / (green + warm) : 0 };
}

// A photo with no colour gets the cool grey-blue of the ink, kept quiet.
const PLAIN = { h: 4.5, c: 0 };

// ── the accent's colours ────────────────────────────────────────────────────
// Each colour is [brightness, the most chroma it may have]. The brightnesses are set against the hardest backdrops
// a photo can give (a black photo in light mode, a white one in dark), so that for every hue, and at every point on
// the way from one hue to another, small text keeps 4.5:1 on a panel and on a well, and the wordmark and chart lines
// keep 3:1. Vividness follows the photo between a floor, so the accent never fades into the ink, and a ceiling, so
// it never shouts.
//   accent   shapes and large display type: the wordmark, chart lines, filled buttons, today's date
//   text     small text, and the rail's current button
//   on       text on a filled accent
//   soft     a wash of the accent behind a tag or an event
const MAKE = {
  light: { accent: [0.155, 0.19], text: [0.088, 0.16], on: [1, 0], soft: 0.11 },
  dark: { accent: [0.37, 0.17], text: [0.48, 0.125], on: [0.008, 0.03], soft: 0.17 },
};
const VIVID = 0.09; // a photo this vivid or more gets the accent at full strength
const LEAST = 0.45;

// A yellow can't be made dark and stay yellow: it turns to olive and khaki. Painters and printers darken a yellow
// towards amber and a yellow-green towards green instead, and so does this, for the light mode's deep accent colours:
// hues between amber (70°) and green (140°) are moved most of the way to whichever of the two the rest of the photo
// leans towards, so sunlit grass gives a green and a lemon by a wooden bowl gives an amber.
const DEG = Math.PI / 180;
function deep(h, lean = 0) {
  const d = (h / DEG + 360) % 360;
  if (lean < 0 && d > 70 && d < 122) return (70 + (d - 70) * 0.27) * DEG;
  if (lean >= 0 && d > 88 && d < 140) return (140 - (140 - d) * 0.27) * DEG;
  return h;
}

// Returns { accent, text, on, soft }: OKLab colours, and `soft` with the share of it to let through as a 4th number.
export function accentFor(tint, mode) {
  const { c, lean } = tint || PLAIN;
  const h = mode === 'light' ? deep((tint || PLAIN).h, lean) : (tint || PLAIN).h;
  const m = MAKE[mode];
  const k = Math.min(1, Math.max(LEAST, c / VIVID));
  const accent = shade(h, m.accent[0], m.accent[1] * k);
  return {
    accent,
    text: shade(h, m.text[0], m.text[1] * k),
    on: shade(h, m.on[0], m.on[1]),
    soft: [...accent, m.soft],
  };
}

// Part of the way (t, 0 to 1) from one colour to another, in a straight line through OKLab: lightness holds steady
// between two colours of the same brightness, so contrast holds all the way across.
export const mix = (from, to, t) => from.map((v, i) => v + (to[i] - v) * t);

// An OKLab colour (with an optional share, 0 to 1) as CSS.
export function css(lab) {
  const [r, g, b] = toRgb(lab);
  return lab.length > 3 ? `rgba(${r}, ${g}, ${b}, ${+lab[3].toFixed(3)})` : `rgb(${r}, ${g}, ${b})`;
}

// An ease-in-out curve as a function, for stepping a colour in time with an animation that uses the same curve.
export function bezier(x1, y1, x2, y2) {
  const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return (x) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
      const t = (lo + hi) / 2;
      if (at(x1, x2, t) < x) lo = t; else hi = t;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}
