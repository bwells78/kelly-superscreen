// The backdrop and the accent: the photo Home is showing, blurred until only its colours are left, behind
// every view, and one of those colours as the accent.
//
// The frame can't afford a full-screen CSS blur, so the picture is drawn once, blurred, into a canvas a fifth of
// the screen each way (384×216), and the browser stretches that over the screen; a blur this heavy has no detail
// left to lose. Everything that turns the photo into a background is baked into that one drawing:
//   blur       how far the picture is smeared, in screen pixels
//   opacity    how much of the photo is laid over the canvas colour (the rest of the way is the wash)
//   saturate   colour put back after the wash, so the result is a tint of the photo rather than a grey
//   veil       the canvas colour again across the header, fading out below it, because the header's text sits
//              straight on the backdrop
// There are two canvases. The one underneath holds what is on screen; a new photo is drawn on the one above and
// fades in over it. If another photo arrives before that fade is over, what is showing at that moment (the canvas
// underneath with the one above at whatever strength it had reached) is first copied down into the canvas
// underneath, so the backdrop carries on from exactly where it was and never jumps. Only opacity animates.
//
// The accent (js/accent.js picks it) changes in time with the backdrop. A colour can't be handed to the compositor,
// so it moves in small steps, each one a repaint of whatever is drawn in the accent: about 16 a second, which is
// smooth for a colour and a fraction of the work of changing it every frame. Each step is worked out from the clock,
// so a slow frame just takes fewer, bigger steps and still ends on time, on exactly the right colour.
import { play, halt, playing, decoded, motionLevel, EASE } from './motion.js';
import { tintOf, accentFor, toLab, mix, css, bezier } from './accent.js';

const LOOK = {
  light: { base: [238, 241, 245], blur: 88, opacity: 0.5, saturate: 2.2, veil: 0.66 },
  dark: { base: [8, 10, 14], blur: 88, opacity: 0.44, saturate: 1.5, veil: 0.6 },
};
// The veil is whole down to where the panels start (96px of 1080), then eases away by 280px.
const VEIL = [[0, 1], [0.09, 1], [0.165, 0.5], [0.26, 0]];
// A new photo's colours arrive slowly: the backdrop and the accent take the same time on the same curve.
const GENTLE = { duration: 1.2, ease: EASE.fade };
const ACCENT_STEP = 60; // milliseconds between steps of the accent
const ACCENT = { accent: '--accent', text: '--accent-text', on: '--on-accent', soft: '--accent-soft' };
const eased = bezier(...EASE.fade);

const html = document.documentElement;
const box = document.getElementById('backdrop');
const [under, over] = box ? box.querySelectorAll('canvas') : [];
let photo = null; // the photo asked for
let image = null, imageOf = ''; // the loaded thumbnail, and which photo it belongs to
let tint = null, tinted = false; // that photo's colour (null: it has none), and whether its colours could be read
let shown = ''; // what the backdrop holds: photo and mode
let turn = 0;
// A photo's thumbnail address, if one that still works is in hand (core.js passes its address book's lookup in:
// iCloud's addresses last 20 minutes, so a photo doesn't carry its own).
let addressOf = (p) => p.t || p.u || '';
export const backdropSource = (fn) => { addressOf = fn; };

const rgba = ([r, g, b], a) => `rgba(${r}, ${g}, ${b}, ${a})`;

// The thumbnail, fetched in a way that lets the page read its pixels (the photo host has to allow that, and a copy
// the browser cached for an ordinary <img> wouldn't do). If the host says no, the picture is loaded the ordinary way:
// it can still be drawn as the backdrop, but its colours can't be read, and the accent stays the page's own.
// The page's Content-Security-Policy (vercel.json) has to allow both halves of this: the fetch (iCloud's image
// host is in connect-src) and the picture made from what came back (blob: is in img-src). Without either, every
// photo ends up on the ordinary way and the accent never moves.
async function load(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 8000);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: stop.signal });
    if (res.ok) {
      const src = URL.createObjectURL(await res.blob());
      const img = new Image();
      img.src = src;
      await decoded(img, 8000);
      URL.revokeObjectURL(src);
      if (img.naturalWidth) return { img, ...readTint(img) };
    }
  } catch {} finally {
    clearTimeout(timer);
  }
  const img = new Image();
  img.src = url;
  await decoded(img, 8000);
  return img.naturalWidth ? { img, tint: null, tinted: false } : null;
}

// The photo's colour, from a copy of it 40 pixels square.
const small = document.createElement('canvas');
small.width = small.height = 40;
function readTint(img) {
  try {
    const c = small.getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0, 40, 40);
    return { tint: tintOf(c.getImageData(0, 0, 40, 40).data), tinted: true };
  } catch {
    return { tint: null, tinted: false };
  }
}

// The picture is first laid out unblurred on a scratch canvas with a margin all round, and its outermost pixels are
// pulled out across that margin, so the blur has colour to work with past every edge and the backdrop doesn't fade
// towards its borders. It is cropped the way Home crops it (a little above centre).
const scratch = document.createElement('canvas');

function draw(canvas, img, look) {
  const W = canvas.width, H = canvas.height;
  const blur = look.blur * W / 1920;
  const m = Math.ceil(blur * 2);
  scratch.width = W + 2 * m;
  scratch.height = H + 2 * m;
  const s = scratch.getContext('2d');
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const sw = W / k, sh = H / k;
  s.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.42, sw, sh, m, m, W, H);
  s.drawImage(scratch, m, m, W, 1, m, 0, W, m);
  s.drawImage(scratch, m, m + H - 1, W, 1, m, m + H, W, m);
  s.drawImage(scratch, m, 0, 1, H + 2 * m, 0, 0, m, H + 2 * m);
  s.drawImage(scratch, m + W - 1, 0, 1, H + 2 * m, m + W, 0, m, H + 2 * m);

  const c = canvas.getContext('2d');
  c.filter = 'none';
  c.globalAlpha = 1;
  c.fillStyle = rgba(look.base, 1);
  c.fillRect(0, 0, W, H);
  c.filter = `blur(${blur}px) saturate(${look.saturate})`;
  c.globalAlpha = look.opacity;
  c.drawImage(scratch, -m, -m);
  c.filter = 'none';
  c.globalAlpha = 1;
  const veil = c.createLinearGradient(0, 0, 0, H);
  for (const [at, part] of VEIL) veil.addColorStop(at, rgba(look.base, look.veil * part));
  c.fillStyle = veil;
  c.fillRect(0, 0, W, H);
}

// ── the accent ──────────────────────────────────────────────────────────────
let worn = null; // the accent colours on the page now, as OKLab; null while the page's own are showing
let stepping = 0;

// The page's own accent colours, as it works them out (read off a hidden element that is drawn in each).
const probe = box?.appendChild(document.createElement('i'));
function ownAccent() {
  const out = {};
  for (const [key, name] of Object.entries(ACCENT)) {
    probe.style.color = `var(${name})`;
    const [r, g, b, a] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
    out[key] = key === 'soft' ? [...toLab([r, g, b]), a ?? 1] : toLab([r, g, b]);
  }
  return out;
}

function put(colours) {
  worn = colours;
  for (const [key, name] of Object.entries(ACCENT)) {
    const value = css(colours[key]);
    if (html.style.getPropertyValue(name) !== value) html.style.setProperty(name, value);
  }
}

// Changes the accent to `to`, gently or at once. `to` null gives the page its own accent back.
function wear(to, gently) {
  clearTimeout(stepping);
  if (!to) {
    worn = null;
    for (const name of Object.values(ACCENT)) html.style.removeProperty(name);
    return;
  }
  if (!gently || motionLevel() === 'off') return put(to);
  const from = worn || ownAccent();
  const began = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - began) / (GENTLE.duration * 1000));
    if (t >= 1) return put(to);
    const e = eased(t);
    put(Object.fromEntries(Object.keys(ACCENT).map((key) => [key, mix(from[key], to[key], e)])));
    stepping = setTimeout(step, ACCENT_STEP);
  };
  stepping = setTimeout(step, ACCENT_STEP);
}

// ── keeping both up to date ─────────────────────────────────────────────────
// Brings the backdrop and the accent up to date with the photo and with light or dark. A new photo comes in gently;
// a change of mode is redrawn on the spot, like everything else that changes with it.
export async function paintBackdrop() {
  if (!box) return;
  if (!photo) {
    turn++;
    box.classList.remove('on');
    halt(over);
    for (const c of [under, over]) {
      c.classList.add('wait');
      c.getContext('2d').clearRect(0, 0, c.width, c.height);
    }
    shown = '';
    wear(null);
    return;
  }
  const mode = html.dataset.mode === 'dark' ? 'dark' : 'light';
  const want = `${photo.id}|${mode}`;
  const mine = ++turn; // a photo still loading for an earlier call is dropped when it arrives
  if (want === shown) return;
  if (imageOf !== photo.id) {
    const id = photo.id;
    // No address for it yet, or the picture wouldn't load: what is showing stays, and whoever gets the address
    // calls again.
    const url = addressOf(photo);
    const got = url ? await load(url) : null;
    if (mine !== turn || !got) return;
    image = got.img;
    imageOf = id;
    ({ tint, tinted } = got);
  }
  const samePhoto = shown.split('|')[0] === imageOf;
  shown = want;
  box.classList.add('on');
  const accent = tinted ? accentFor(tint, mode) : null;
  if (samePhoto) {
    halt(over);
    draw(over, image, LOOK[mode]);
    wear(accent, false);
    return;
  }
  // What is on screen now goes down into the canvas underneath, and the new picture fades in over it.
  const showing = over.classList.contains('wait') ? 0 : playing(over) ? +getComputedStyle(over).opacity : 1;
  halt(over);
  const u = under.getContext('2d');
  u.filter = 'none';
  u.globalAlpha = showing;
  u.drawImage(over, 0, 0);
  u.globalAlpha = 1;
  under.classList.remove('wait');
  draw(over, image, LOOK[mode]);
  over.classList.remove('wait');
  play(over, { opacity: [0, 1] }, GENTLE);
  wear(accent, true);
}

export function backdropPhoto(p) {
  photo = p || null;
  paintBackdrop();
}
