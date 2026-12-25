// Verses: today's verse and the days before it, favorites, and the ones the family adds.
import { S, statusHtml, sheet, closeSheet, toast, redraw } from '../core.js';
import { icon } from '../icons.js';
import { qrSvg } from '../qr.js';
import { pairing, spaced } from '../connect.js';
import { api, esc, DOW, DOW3, MONTHS, MON3, ymdParts, dowOf, longDate, shortDate } from '../util.js';

const V = {
  page: null, mode: 'daily', idx: 0, all: false,
  form: { ref: '', found: null, error: '', who: '', show: 'mix', date: '', busy: false },
};
let root;
let loading = false;

async function load(from) {
  if (loading) return;
  loading = true;
  try {
    V.page = await api(from ? `verses?from=${from}` : 'verses');
    if (from) V.all = true;
  } catch { /* keep what's on screen */ }
  loading = false;
  if (S.view === 'verses') draw();
}

// Every action answers with the whole page again; Home's verse follows along.
function took(page) {
  V.page = page;
  const today = page.days?.[0];
  if (today) S.state.verse = { ...today };
}

// ── which verse the big panel shows ─────────────────────────────────────────
function list() {
  const p = V.page;
  if (!p) return [S.state.verse];
  if (V.mode === 'favorites') return p.favorites;
  if (V.mode === 'ours') return p.ours;
  return p.days;
}
function current() {
  const l = list();
  return l[Math.min(V.idx, l.length - 1)] || S.state.verse;
}
const abbr = (v) => v.translation || V.page?.translation || S.state.verse.translation || '';
const isPinned = (v) => {
  const pin = V.page?.pin;
  return !!pin && pin.ref === v.ref && pin.until >= S.state.today;
};
const isFav = (v) => v.fav || !!V.page?.favorites?.some((f) => f.ref === v.ref);

function when(v) {
  if (v.label) return v.label;
  if (v.show === 'mix') return 'In the daily mix';
  const { m, d } = ymdParts(v.date || S.state.today);
  return v.show === 'date' ? `Every ${MONTHS[m - 1]} ${d}` : `On ${MON3[m - 1]} ${d}`;
}

// ── header ──────────────────────────────────────────────────────────────────
function header() {
  const p = V.page;
  const n = (k) => (p ? `<span class="n tn">${p[k].length}</span>` : '');
  const seg = [['daily', 'Daily', ''], ['favorites', 'Favorites', n('favorites')], ['ours', 'Ours', n('ours')]]
    .map(([id, label, count]) => `<button${V.mode === id ? ' class="on"' : ''} data-act="mode" data-mode="${id}">${label}${count ? ` ${count}` : ''}</button>`).join('');
  return `<header class="hdr"><div class="hdr-t"><h1>Verses</h1><span class="hdr-sub">One verse a day, plus the ones your family adds</span></div>
    <div class="hdr-end"><div class="seg">${seg}</div><div class="status">${statusHtml()}</div></div></header>`;
}

// ── the big verse ───────────────────────────────────────────────────────────
function hero() {
  const v = current();
  const l = list();
  const today = S.state.today;
  let eyebrow;
  if (V.mode === 'daily') {
    const d = v.date || today;
    eyebrow = `${d === today ? '<span class="ca">Today</span> · ' : ''}${DOW[dowOf(d)]}, ${longDate(d)}`;
  } else if (V.mode === 'favorites') eyebrow = '<span class="ca">Favorite</span>';
  else eyebrow = `<span class="ca">Ours</span> · ${esc(when(v))}`;
  const who = v.who ? `<span class="t2 c3">Picked by ${esc(v.who)}</span>` : '';
  const fav = isFav(v);
  const pinned = isPinned(v);
  const older = V.idx < l.length - 1, newer = V.idx > 0;
  return `<section class="panel hero">
    <div class="ph"><span class="eyebrow">${eyebrow}</span><span class="ph-end">${abbr(v) ? `<span class="tag">${esc(abbr(v))}</span>` : ''}</span></div>
    <div class="hero-mid"><span class="mark">“</span><p class="verse">${esc(v.text)}</p><div class="hero-ref"><span class="t4 w6">${esc(v.ref)}</span>${who}</div></div>
    <div class="hero-end">
      <button class="btn btn--soft" data-act="fav">${fav ? icon('heart', 'fill') : icon('heart')}Favorite</button>
      <button class="btn btn--soft" data-act="pin">${pinned ? icon('pin', 'fill') : icon('pin')}${pinned ? 'Kept all week' : 'Keep all week'}</button>
      <div class="pair"><button class="btn btn--soft btn--icon" data-act="older"${older ? '' : ' disabled'} aria-label="Previous day">${icon('cl')}</button><button class="btn btn--soft btn--icon" data-act="newer"${newer ? '' : ' disabled'} aria-label="Next day">${icon('cr')}</button></div>
    </div></section>`;
}

function fitHero() {
  const mid = root.querySelector('.hero-mid');
  if (!mid) return;
  for (const cls of ['', 'fit-1', 'fit-2']) {
    mid.className = `hero-mid ${cls}`.trim();
    if (mid.scrollHeight <= mid.clientHeight + 1) return;
  }
}

// ── the middle column ───────────────────────────────────────────────────────
function row(v, i, { date = '', sub = '', end }) {
  return `<div class="pv${i === V.idx ? ' on' : ''}" data-act="show" data-i="${i}"><div class="pv-d"><span class="t2 w6 tn">${date}</span><span class="eyebrow">${sub}</span></div>
    <div class="pv-x"><span class="t2 w6">${esc(v.ref)}</span><span class="verse clamp2">${esc(v.text)}</span></div>${end}</div>`;
}
const heart = (v, i) => `<button class="fav${isFav(v) ? ' on' : ''}" data-act="fav-row" data-i="${i}" aria-label="Favorite">${icon('heart')}</button>`;

function middle() {
  const p = V.page;
  const today = S.state.today;
  if (!p) return '<section class="panel past"><div class="ph ph--list"><span class="h3">Earlier this month</span></div></section>';
  if (V.mode === 'favorites') {
    const rows = p.favorites.map((v, i) => row(v, i, { date: v.date ? shortDate(v.date) : '', sub: v.date ? DOW3[dowOf(v.date)] : '', end: heart(v, i) }));
    return `<section class="panel past"><div class="ph ph--list"><span class="h3">Favorites</span><span class="ph-end"><span class="t2 c3">${p.favorites.length} saved</span></span></div>
      <div class="past-l" data-scroll>${rows.join('') || '<p class="past-empty">Tap the heart on a verse to keep it here.</p>'}</div></section>`;
  }
  if (V.mode === 'ours') {
    const rows = p.ours.map((v, i) => row(v, i, { date: v.show === 'mix' ? 'Mix' : shortDate(v.date || today), sub: v.show === 'date' ? 'Yearly' : v.show === 'today' ? 'Once' : '', end: `<button class="fav" data-act="our" data-id="${v.id}" aria-label="Details">${icon('cr')}</button>` }));
    return `<section class="panel past"><div class="ph ph--list"><span class="h3">Our verses</span><span class="ph-end"><span class="t2 c3">${p.ours.length} added</span></span></div>
      <div class="past-l" data-scroll>${rows.join('') || '<p class="past-empty">Verses your family adds show up here.</p>'}</div></section>`;
  }
  // Daily: this month so far, or the whole year once asked for.
  const month = today.slice(0, 7), year = today.slice(0, 4);
  let days = p.days.map((v, i) => [v, i]).slice(1);
  let title = `All of ${year}`;
  if (!V.all) {
    const inMonth = days.filter(([v]) => v.date.slice(0, 7) === month);
    title = inMonth.length >= 7 ? 'Earlier this month' : 'Recent days';
    if (inMonth.length >= 7) days = inMonth;
  } else days = days.filter(([v]) => v.date.slice(0, 4) === year);
  const rows = days.map(([v, i]) => row(v, i, { date: shortDate(v.date), sub: DOW3[dowOf(v.date)], end: heart(v, i) }));
  const more = V.all ? '' : `<span class="ph-end"><span class="t2 c3 go" data-act="all">All of ${year}${icon('cr')}</span></span>`;
  return `<section class="panel past"><div class="ph ph--list"><span class="h3">${title}</span>${more}</div><div class="past-l" data-scroll>${rows.join('')}</div></section>`;
}

// ── the right column ────────────────────────────────────────────────────────
const OURS_ROWS = 4;

function ours() {
  const l = V.page?.ours || [];
  const shown = l.length > OURS_ROWS ? l.slice(0, OURS_ROWS - 1) : l;
  const rows = shown.map((v) => `<div class="row" data-act="our" data-id="${v.id}"><div class="sub"><span class="w6">${esc(v.ref)}</span><span class="t1 c3">${esc([v.who, when(v)].filter(Boolean).join(' · '))}</span></div><span class="end">${icon('cr')}</span></div>`);
  if (l.length > shown.length) rows.push(`<div class="row" data-act="mode" data-mode="ours"><span class="w5 c3">${l.length - shown.length} more</span><span class="end">${icon('cr')}</span></div>`);
  if (!l.length) rows.push('<div class="row"><span class="c3">None yet. Add one below.</span></div>');
  return `<div class="panel ours"><div class="ph ph--list"><span class="h3">Our verses</span><span class="ph-end"><span class="t2 c3">${l.length} added</span></span></div>${rows.join('')}</div>`;
}

function addPanel() {
  const f = V.form;
  let pv;
  if (f.found) pv = `<p class="verse t2">“${esc(f.found.text)}”</p><span class="add-ok t1 w6">${icon('check')}${esc(f.found.ref)} · ${esc(f.found.translation)}</span>`;
  else if (f.error) pv = `<p class="verse t2 c3">Try a book, chapter and verse, like John 3:16.</p><span class="add-ok bad t1 w6">${icon('x')}${esc(f.error)}</span>`;
  else pv = `<p class="verse t2 c3">${f.busy ? 'Looking it up…' : 'Type a reference, like Psalm 46:10, and tap Look up. Or send it from a phone.'}</p>`;
  const people = S.state.people || [];
  const { m, d } = ymdParts(f.date || S.state.today);
  const showSeg = [['mix', 'In the mix'], ['date', f.show === 'date' && f.date ? `On ${MON3[m - 1]} ${d}` : 'On a date'], ['today', 'Today']]
    .map(([id, label]) => `<button${f.show === id ? ' class="on"' : ''} data-act="show-it" data-show="${id}">${label}</button>`).join('');
  return `<div class="panel add">
    <div class="ph"><span class="h3">Add a verse</span><span class="ph-end"><span class="t2 c3 go" data-act="phone">From a phone${icon('cr')}</span></span></div>
    <form class="add-find" id="find"><label class="field">${icon('search')}<input id="find-ref" value="${esc(f.ref)}" placeholder="Psalm 46:10" maxlength="60" autocomplete="off" spellcheck="false"></label><button class="btn btn--soft" type="submit">Look up</button></form>
    <div class="well add-pv">${pv}</div>
    <span class="eyebrow add-l">Picked by</span>
    <div class="add-who">${people.map((n) => `<button class="chip${f.who === n ? ' on' : ''}" data-act="who" data-who="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    <span class="eyebrow add-l">Show it</span>
    <div class="seg seg--fill">${showSeg}</div>
    <button class="btn btn--accent" data-act="add"${f.found ? '' : ' disabled'}>Add to our verses</button></div>`;
}

// ── drawing ─────────────────────────────────────────────────────────────────
// was: the box this view was drawn in a moment ago, when it's dissolving into a new one; the list keeps its place.
function draw(was = root) {
  if (!root) return;
  const scroll = was.querySelector('.past-l')?.scrollTop || 0;
  root.innerHTML = `${header()}<main class="body">${hero()}${middle()}<section class="stack">${ours()}${addPanel()}</section></main>`;
  const l = root.querySelector('.past-l');
  if (l) l.scrollTop = scroll;
  fitHero();
  const input = root.querySelector('#find-ref');
  input.addEventListener('input', () => { V.form.ref = input.value; });
  root.querySelector('#find').addEventListener('submit', (ev) => { ev.preventDefault(); input.blur(); lookUp(input.value); });
}

async function lookUp(ref) {
  const f = V.form;
  f.ref = ref.trim();
  if (!f.ref) return;
  Object.assign(f, { busy: true, found: null, error: '' });
  draw();
  try {
    f.found = await api('verses/lookup', { body: { ref: f.ref } });
    f.ref = f.found.ref;
  } catch (err) {
    f.error = err.message && err.status === 400 ? err.message : 'Couldn’t look that up right now.';
  }
  f.busy = false;
  draw();
}

// "From a phone": a QR code that opens a page with one box for the reference.
function phoneSheet() {
  let p = null;
  const body = (x) => {
    if (x.status === 'found') return '';
    const wait = x.status === 'starting' || !x.url;
    const qr = wait ? '<div class="qr wait"></div>' : `<div class="qr">${qrSvg(x.url)}</div>`;
    const msg = x.status === 'expired' ? 'This code ran out. Tap New code for another.'
      : x.status === 'offline' ? 'Couldn’t reach the internet. Try again in a minute.'
        : x.status === 'error' ? esc(x.error)
          : x.status === 'checking' ? `Got it from ${esc(x.device || 'a phone')}. Looking it up…` : 'It opens a page with one box. Type the reference there and it shows up here.';
    return `<div class="send">${qr}<div class="sub"><span class="t3 w6">Point a phone camera at this code</span><span class="c2">${msg}</span>
      ${x.code && x.status === 'waiting' ? `<span class="code t1 c3">The phone shows this screen’s code <b class="t2 tn">${spaced(x.code)}</b></span>` : ''}</div></div>
      ${x.status === 'expired' || x.status === 'error' || x.status === 'offline' ? '<div class="sheet-act"><button class="btn btn--ink" data-sheet="again">New code</button></div>' : ''}`;
  };
  const box = sheet('Send a verse from a phone', '<div id="pair-b"></div>', {
    wide: true,
    onAct: (name) => { if (name === 'again') p.start(); },
    onClose: () => p.stop(),
  });
  p = pairing('verse', (x) => {
    if (x.status === 'found' && x.preview?.ok) {
      Object.assign(V.form, { ref: x.preview.ref, found: { ref: x.preview.ref, text: x.preview.text, translation: x.preview.translation }, error: '' });
      closeSheet();
      draw();
      toast(`Got ${x.preview.ref} from ${x.device}`);
      return;
    }
    const el = box.querySelector('#pair-b');
    if (el) el.innerHTML = body(x);
  });
  p.start();
}

// Yearly date for "On a date": month, then day.
function dateSheet() {
  const f = V.form;
  let { m, d } = ymdParts(f.date || S.state.today);
  const days = (mm) => new Date(Date.UTC(2024, mm, 0)).getUTCDate();
  const html = () => `<span class="eyebrow">Month</span><div class="sheet-chips">${MON3.map((x, i) => `<button class="chip${i + 1 === m ? ' on' : ''}" data-sheet="m" data-v="${i + 1}">${x}</button>`).join('')}</div>
    <span class="eyebrow" style="margin-top:var(--sp-6)">Day</span><div class="sheet-chips">${Array.from({ length: days(m) }, (_, i) => `<button class="chip tn${i + 1 === d ? ' on' : ''}" data-sheet="d" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>
    <div class="sheet-act"><button class="btn btn--ink" data-sheet="ok">Every ${MONTHS[m - 1]} ${d}</button></div>`;
  const box = sheet('Show it every year on', `<div id="date-b">${html()}</div>`, {
    wide: true,
    onAct: (name, t) => {
      if (name === 'm') { m = +t.dataset.v; d = Math.min(d, days(m)); }
      if (name === 'd') d = +t.dataset.v;
      if (name === 'ok') {
        Object.assign(f, { show: 'date', date: `2024-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` });
        closeSheet();
        draw();
        return;
      }
      box.querySelector('#date-b').innerHTML = html();
    },
  });
}

function ourSheet(id) {
  const v = V.page.ours.find((x) => String(x.id) === String(id));
  if (!v) return;
  sheet(v.ref, `<div class="well add-pv"><p class="verse t2">“${esc(v.text)}”</p></div>
    <p class="sheet-note c3">${esc([v.who && `Picked by ${v.who}`, when(v), v.translation].filter(Boolean).join(' · '))}</p>
    <div class="sheet-act"><button class="btn btn--soft" data-sheet="show">Show it now</button><button class="btn btn--soft" data-sheet="remove">${icon('trash')}Remove</button></div>`, {
    onAct: async (name) => {
      if (name === 'show') {
        V.mode = 'ours';
        V.idx = V.page.ours.indexOf(v);
        closeSheet();
        draw();
      }
      if (name === 'remove') {
        closeSheet();
        try {
          took(await api('verses/delete', { body: { id: v.id } }));
          V.idx = 0;
          draw();
          toast(`Removed ${v.ref}`);
        } catch { toast('Couldn’t remove it. Try again.'); }
      }
    },
  });
}

async function toggleFav(v) {
  const on = !isFav(v);
  v.fav = on;
  if (S.state.verse.ref === v.ref) S.state.verse.fav = on;
  draw();
  try {
    took(await api('verses/fav', { body: { ref: v.ref, on, text: v.text, date: v.date || '', kind: v.kind || 'daily' } }));
    if (V.mode === 'favorites') V.idx = Math.min(V.idx, Math.max(0, V.page.favorites.length - 1));
  } catch { v.fav = !on; toast('Couldn’t save that. Try again.'); }
  draw();
}

export default {
  render(el, { fresh, was }) {
    root = el;
    if (fresh) {
      V.mode = 'daily';
      V.idx = 0;
      V.all = false;
      load();
    }
    draw(was);
  },
  tick(el) {
    const s = el.querySelector('.hdr .status');
    if (s) s.innerHTML = statusHtml();
  },
  // Don't jump back to Home while someone is typing or picking.
  keepAwake: () => document.activeElement?.id === 'find-ref',
  async act(name, t) {
    const f = V.form;
    // Another verse, or another list of them: the view dissolves into it.
    if (name === 'mode') { V.mode = t.dataset.mode; V.idx = 0; return redraw(); }
    if (name === 'older') { V.idx = Math.min(V.idx + 1, list().length - 1); return redraw(); }
    if (name === 'newer') { V.idx = Math.max(0, V.idx - 1); return redraw(); }
    if (name === 'show') { V.idx = +t.dataset.i; return redraw(); }
    if (name === 'all') return load(`${S.state.today.slice(0, 4)}-01-01`);
    if (name === 'fav') return toggleFav(current());
    if (name === 'fav-row') return toggleFav(list()[+t.dataset.i]);
    if (name === 'pin') {
      const v = current();
      const on = !isPinned(v);
      try {
        took(await api('verses/pin', { body: { ref: v.ref, text: v.text, who: v.who || '', translation: abbr(v), on } }));
        if (V.mode === 'daily') V.idx = 0;
        toast(on ? `${v.ref} stays on Home for 7 days` : 'Back to a new verse each day');
      } catch { toast('Couldn’t save that. Try again.'); }
      return draw();
    }
    if (name === 'our') return ourSheet(t.dataset.id);
    if (name === 'phone') return phoneSheet();
    if (name === 'who') { f.who = f.who === t.dataset.who ? '' : t.dataset.who; return draw(); }
    if (name === 'show-it') {
      if (t.dataset.show === 'date') return dateSheet();
      Object.assign(f, { show: t.dataset.show, date: t.dataset.show === 'today' ? S.state.today : '' });
      return draw();
    }
    if (name === 'add') {
      if (!f.found) return;
      try {
        took(await api('verses/add', { body: { ref: f.found.ref, text: f.found.text, translation: f.found.translation, who: f.who, show: f.show, date: f.show === 'mix' ? '' : f.date || S.state.today } }));
        toast(`Added ${f.found.ref} to our verses`);
        V.form = { ref: '', found: null, error: '', who: '', show: 'mix', date: '', busy: false };
      } catch (err) { toast(err.message || 'Couldn’t add it. Try again.'); }
      return draw();
    }
  },
};
