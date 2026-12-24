// Settings: the calendar and album links (switched by sending a link from a phone), the look, place and units,
// birthdays and countdowns, and how the screen behaves. Every change saves as it's made.
import { S, statusHtml, save, sheet, closeSheet, toast, setState, sun } from '../core.js';
import { icon } from '../icons.js';
import { pairing, spaced } from '../connect.js';
import { qrSvg } from '../qr.js';
import { api, esc, wall, timeFull, shortDate, DOW3, dowOf } from '../util.js';
import { zoneName, zoneOptions, QUIET_FROM, QUIET_TO, RETURN, minutes, hm as hmFor, upcomingDates, dateChange, dateValue, namePlaceholder, dateNote } from '../prefs.js';

const RELEASE = '2.0';

const hm = (t) => hmFor(t, S.state.settings.general.clock === '24');
const MAX_DATES = 6;

// What each source is called, and how to get its link on an iPhone.
const KIND = {
  calendar: {
    title: 'Calendar', noun: 'calendar', icon: 'calendar', type: 'iCloud public calendar', hint: 'webcal://', use: 'Use this calendar',
    how: 'In the <b>Calendar</b> app, tap <b>Calendars</b>, then the <b>ⓘ</b> beside your family calendar. Turn on <b>Public Calendar</b>, tap <b>Share Link</b>, then <b>Copy</b>.',
  },
  photos: {
    title: 'Photos', noun: 'album', icon: 'photos', type: 'iCloud shared album', hint: 'https://www.icloud.com/sharedalbum/', use: 'Use this album',
    how: 'In the <b>Photos</b> app, open the shared album and tap <b>ⓘ</b>. Turn on <b>Public Website</b>, tap <b>Share Link</b>, then <b>Copy</b>.',
  },
};

let root;
// One pairing per source while its steps are on screen, with whatever was last typed or went wrong.
const pairs = {};
const flow = { calendar: { typing: false, error: '' }, photos: { typing: false, error: '' } };

// ── sources ─────────────────────────────────────────────────────────────────
function sourceStatus(src) {
  if (!src.set) return '<span class="tag">Not set up</span>';
  if (!src.ok) return `<span class="tag accent">${icon('info')}Can’t reach it</span>`;
  return `<span class="tag ok">${icon('check')}Connected</span>`;
}

function sourceSub(kind, src) {
  const k = KIND[kind];
  if (!src.set) return `No ${k.noun} yet`;
  return [k.type, kind === 'photos' ? src.count && `${src.count} photos` : src.masked].filter(Boolean).join(' · ');
}

function stepsHtml(kind) {
  const k = KIND[kind];
  const p = pairs[kind];
  const f = flow[kind];
  const src = S.state.sources[kind];
  const found = p?.status === 'found' && p.preview?.ok;
  const done = (n, label, end = '') => `<div class="step is-done"><div class="step-h"><span class="n">${icon('check')}</span><span class="w6">${label}</span>${end}</div>`;

  if (found) {
    const pv = p.preview;
    const sent = p.device === 'this screen' ? 'Typed on this screen' : `From ${esc(p.device || 'a phone')}, ${timeFull(wall(Date.parse(p.submitted) || Date.now()))}`;
    const list = kind === 'calendar'
      ? `<div class="found-l">${(pv.next || []).map((e) => { const w = wall(Date.parse(e.start)); return `<div><span class="c3 tn">${DOW3[dowOf(w)]} ${timeFull(w)}</span><span class="w5 ell">${esc(e.title)}</span></div>`; }).join('')}</div>`
      : '';
    const lead = kind === 'photos' && pv.thumbs?.length ? `<div class="thumbs">${pv.thumbs.map((t) => `<img src="${esc(t)}" alt="">`).join('')}</div>` : '';
    const count = kind === 'calendar' ? `${pv.count} events coming up` : `${pv.count} photos`;
    return `${done(1, 'Copy the public link on an iPhone')}</div>
      ${done(2, 'Send the link to this screen', `<span class="t1 c3">${icon(p.device === 'this screen' ? 'type' : 'phone')}${sent}</span>`)}</div>
      <div class="step is-on"><div class="step-h"><span class="n">3</span><span class="w6">Check it and switch</span></div>
        <div class="step-b"><div class="well found"><div class="found-top">${lead}<div class="sub"><span class="w6">${esc(pv.name)}</span><span class="t1 c3">${k.type} · ${count}</span></div><span class="tag ok">${icon('check')}Link works</span></div>${list}</div>
          <div class="act"><button class="btn btn--accent" data-act="use" data-k="${kind}">${k.use}</button><button class="btn btn--soft" data-act="again" data-k="${kind}">Try a different link</button></div>
          ${src.set && src.name ? `<div class="note">${icon('undo')}${esc(src.name)} stays saved for 7 days, so you can switch back.</div>` : ''}</div></div>`;
  }

  const wait = !p || p.status === 'starting' || !p.url;
  const stale = p && (p.status === 'expired' || p.status === 'offline');
  const msg = f.error ? `<span class="err">${esc(f.error)}</span> Send it again, or try another link.`
    : p?.status === 'expired' ? 'This code ran out. Tap New code for another.'
      : p?.status === 'offline' ? 'Couldn’t reach the internet. Try again in a minute.'
        : 'It opens a page with one box. Paste the link there and this screen picks it up in a few seconds.';
  const qr = wait || stale ? '<div class="qr wait"></div>' : `<div class="qr">${qrSvg(p.url)}</div>`;
  const state = stale ? '' : `<span class="t1 c3">${icon('timer')}Waiting for a phone</span>`;
  const type = f.typing
    ? `<form class="type" data-k="${kind}"><label class="field">${icon('link')}<input name="link" placeholder="${k.hint}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url"></label><button class="btn btn--ink">Check it</button></form>`
    : `<div class="type"><div class="field" data-act="type" data-k="${kind}">${icon('link')}${k.hint}</div><button class="btn btn--soft" data-act="type" data-k="${kind}">${icon('type')}Type it here</button></div>`;
  return `<div class="step is-done"><div class="step-h"><span class="n">${icon('check')}</span><span class="w6">Copy the public link on an iPhone</span></div><div class="step-b path">${k.how}</div></div>
    <div class="step is-on"><div class="step-h"><span class="n">2</span><span class="w6">Send the link to this screen</span>${state}</div>
      <div class="step-b"><div class="send">${qr}<div class="sub"><span class="t3 w6">Point a phone camera at this code</span><span class="c2">${msg}</span>
        ${stale ? `<span class="code"><button class="btn btn--soft btn--sm" data-act="again" data-k="${kind}">${icon('refresh')}New code</button></span>` : p?.code ? `<span class="code t1 c3">The phone shows this screen’s code <b class="t2 tn">${spaced(p.code)}</b></span>` : ''}</div></div>
        <div class="or eyebrow">or</div>${type}</div></div>
    <div class="step is-todo"><div class="step-h"><span class="n">3</span><span class="w6">Check it and switch</span></div></div>`;
}

function undoNote(kind) {
  const prev = S.state.sources[kind].previous;
  if (!prev?.name) return '';
  return `<a class="note" data-act="undo" data-k="${kind}">${icon('undo')}Switch back to ${esc(prev.name)} (saved until ${shortDate(wall(Date.parse(prev.until)))})</a>`;
}

function calendarPanel() {
  const src = S.state.sources.calendar;
  return `<div class="panel src"><div class="ph"><span class="h3">Calendar</span><span class="ph-end">${sourceStatus(src)}</span></div>
    <div class="well cur"><span class="cur-i">${icon('calendar')}</span>
      <div class="sub"><span class="w6">${esc(src.name || (src.set ? 'Family calendar' : 'No calendar yet'))}</span><span class="t1 c3 ell">${src.error ? esc(src.error) : sourceSub('calendar', src)}</span></div>
      ${src.checked ? `<span class="t1 c3">Checked ${timeFull(wall(Date.parse(src.checked)))}</span>` : ''}</div>
    <span class="eyebrow sw-l">${src.set ? 'Switch to another calendar' : 'Connect a calendar'}</span>
    <div id="steps-calendar">${stepsHtml('calendar')}</div>
    ${undoNote('calendar')}
    <div class="note">${icon('lock')}Links are kept private and are never shown in full.</div></div>`;
}

function photosPanel() {
  const src = S.state.sources.photos;
  const thumbs = S.state.photos.slice(0, 3).map((p) => `<img src="${esc(p.t)}" alt="">`).join('');
  return `<div class="panel twin"><div class="ph"><span class="h3">Photos</span><span class="ph-end">${sourceStatus(src)}</span></div>
    <div class="well cur">${thumbs ? `<div class="thumbs">${thumbs}</div>` : `<span class="cur-i">${icon('photos')}</span>`}
      <div class="sub"><span class="w6">${esc(src.name || (src.set ? 'Shared album' : 'No album yet'))}</span><span class="t1 c3 ell">${src.error ? esc(src.error) : sourceSub('photos', src)}</span></div>
      <button class="btn btn--sm" data-act="album">${src.set ? 'Switch album' : 'Connect'}</button></div></div>`;
}

function startPairing(kind) {
  pairs[kind]?.stop();
  flow[kind] = { typing: false, error: '' };
  pairs[kind] = pairing(kind, (p) => {
    // A link that didn't work: say why and offer a fresh code straight away.
    if (p.status === 'error') { flow[kind].error = p.error || 'That link didn’t work.'; p.start(); return; }
    if (p.status === 'found') flow[kind].typing = false;
    drawSteps(kind);
  });
  pairs[kind].start();
}

function stopPairing(kind) {
  pairs[kind]?.stop();
  delete pairs[kind];
}

// The calendar's steps are in the view; the album's are in a sheet.
function drawSteps(kind) {
  const el = (kind === 'calendar' ? root : document.getElementById('sheet'))?.querySelector(`#steps-${kind}`);
  if (el) el.innerHTML = stepsHtml(kind);
  const form = el?.querySelector('form.type');
  if (!form) return;
  form.addEventListener('submit', (ev) => { ev.preventDefault(); typed(form); });
  if (document.activeElement?.tagName !== 'INPUT') form.link.focus();
}

// The album's steps, in a sheet so the left column keeps its shape.
function albumSheet() {
  sheet('Switch album', '<div class="src-sheet" id="steps-photos"></div>', {
    wide: true,
    onAct: (name, t) => act(name, t),
    onClose: () => stopPairing('photos'),
  });
  startPairing('photos');
  drawSteps('photos');
}

async function useSource(kind) {
  const p = pairs[kind];
  const from = S.state.sources[kind].name;
  try {
    setState(await api('source/use', { body: { code: p.code } }));
  } catch {
    toast('Couldn’t switch. Send the link again.');
    return startPairing(kind);
  }
  const to = S.state.sources[kind].name;
  if (kind === 'photos') closeSheet();
  else startPairing(kind);
  draw();
  toast(`Switched to ${to}`, from ? { action: 'Undo', onAction: () => undo(kind) } : {});
}

async function undo(kind) {
  try {
    setState(await api('source/undo', { body: { kind } }));
    toast(`Switched back to ${S.state.sources[kind].name}`);
  } catch {
    toast('Couldn’t switch back. Try again.');
  }
}

async function typed(form) {
  const kind = form.dataset.k;
  const value = form.link.value.trim();
  if (!value) return;
  flow[kind].error = '';
  form.querySelector('button').disabled = true;
  try {
    await pairs[kind].typed(value);
  } catch {
    flow[kind].error = 'Couldn’t check that link. Try again in a minute.';
    drawSteps(kind);
  }
}

// ── appearance and general ─────────────────────────────────────────────────
function lookPanel() {
  const a = S.state.settings.appearance;
  const note = a.mode === 'auto' ? `Auto switches to dark at sunset, ${timeFull(sun().set)} today.`
    : a.mode === 'light' ? 'Light all day. Quiet hours still switch to dark.' : 'Dark all day.';
  const modes = [['light', 'sun', 'Light'], ['auto', 'mode', 'Auto'], ['dark', 'moon', 'Dark']];
  return `<div class="panel look"><div class="ph"><span class="h3">Appearance</span></div>
    <div class="seg seg--fill">${modes.map(([v, i, l]) => `<button${a.mode === v ? ' class="on"' : ''} data-act="mode" data-v="${v}">${icon(i)}${l}</button>`).join('')}</div>
    <div class="note">${note}</div></div>`;
}

const seg = (key, field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button${S.state.settings[key][field] === v ? ' class="on"' : ''} data-act="set" data-key="${key}" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div>`;
const chev = (act, label, value) => `<a class="row" data-act="${act}"><span class="w5">${label}</span><span class="end">${value}${icon('cr')}</span></a>`;

function generalPanel() {
  const g = S.state.settings.general;
  const tr = (S.state.translations || []).find((t) => t.id === g.translation);
  return `<div class="panel list grow"><div class="ph ph--list"><span class="h3">General</span></div>
    ${chev('name', 'Name on Home', esc(g.name))}
    ${chev('place', 'Location', esc(g.place.name))}
    ${chev('zone', 'Time zone', esc(zoneName(g.place.tz)))}
    <div class="row"><span class="w5">Temperature</span>${seg('general', 'units', [['fahrenheit', '°F'], ['celsius', '°C']])}</div>
    <div class="row"><span class="w5">Clock</span>${seg('general', 'clock', [['12', '12-hour'], ['24', '24-hour']])}</div>
    <div class="row"><span class="w5">Week starts on</span>${seg('general', 'weekStart', [[0, 'Sunday'], [1, 'Monday']])}</div>
    ${chev('translation', 'Bible translation', tr?.abbr || g.translation.toUpperCase())}</div>`;
}

// ── birthdays and countdowns ───────────────────────────────────────────────
const dates = () => upcomingDates(S.state.birthdays, S.state.settings.countdowns, S.state.today);

const dateRow = (d) => `<a class="row" data-act="date" data-kind="${d.kind}" data-key="${esc(d.key)}"><span class="w5 ell">${esc(d.label)}</span><span class="end tn">${shortDate(d.date)}${icon('cr')}</span></a>`;

function datesPanel() {
  const all = dates();
  const rows = all.length > MAX_DATES ? [...all.slice(0, MAX_DATES - 1).map(dateRow), `<a class="row" data-act="all-dates"><span class="w5">${all.length - MAX_DATES + 1} more</span><span class="end">${icon('cr')}</span></a>`] : all.map(dateRow);
  return `<div class="panel list dates"><div class="ph ph--list"><span class="h3">Birthdays and countdowns</span><span class="ph-end ph-c"><button class="btn btn--soft btn--xs" data-act="add-date">${icon('plus')}Add</button></span></div>
    ${rows.join('') || '<div class="row c3">Add birthdays and big days to count down to on Home.</div>'}
    <div class="note">These count down on Home. Holidays are added for you.</div></div>`;
}

// ── screen ──────────────────────────────────────────────────────────────────
function screenPanel() {
  const s = S.state.settings.screen;
  return `<div class="panel list grow"><div class="ph ph--list"><span class="h3">Screen</span></div>
    ${chev('quiet', 'Quiet hours', `<span class="tn">${hm(s.quietFrom)} to ${hm(s.quietTo)}</span>`)}
    ${chev('return', 'Go back to Home after', minutes(s.returnHome))}
    <div class="row" data-act="dim"><span class="w5">Dim photos at night</span><span class="tog${s.dimPhotos ? ' on' : ''}" role="switch" aria-checked="${s.dimPhotos}"></span></div></div>`;
}

function thisScreen() {
  return `<div class="panel twin"><div class="ph"><span class="h3">This screen</span><span class="ph-end"><span class="t1 c3">Superscreen ${RELEASE} · Up to date</span><button class="btn btn--soft btn--xs ph-c" data-act="reload">Reload</button></span></div>
    <a class="well cur" data-act="phone"><span class="cur-i">${icon('qr')}</span>
      <div class="sub"><span class="w6">Change settings from a phone</span><span class="t1 c3 ell">Scan a code to open this page there</span></div>${icon('cr')}</a></div>`;
}

// ── sheets ──────────────────────────────────────────────────────────────────
const optRow = (v, label, on, end = '') => `<button class="row opt" data-sheet="pick" data-v="${esc(v)}"><span class="w5">${label}</span><span class="end">${end}${on ? icon('check', 'ok') : ''}</span></button>`;

function pickSheet(title, opts, cur, onPick, note = '') {
  sheet(title, `${opts.map(([v, l, end]) => optRow(v, l, String(v) === String(cur), end)).join('')}${note ? `<p class="sheet-note c3">${note}</p>` : ''}`, {
    onAct: (name, t) => { if (name === 'pick') { closeSheet(); onPick(t.dataset.v); } },
  });
}

function nameSheet() {
  const box = sheet('Name on Home', `<form class="field" id="name-f">${icon('pencil')}<input id="name-in" maxlength="40" value="${esc(S.state.settings.general.name)}" autocomplete="off"></form>
    <p class="sheet-note c3">Shown large at the top of Home.</p><div class="sheet-act"><button class="btn btn--ink" data-sheet="save">Save</button></div>`, {
    onAct: (name) => { if (name === 'save') submit(); },
  });
  const input = box.querySelector('#name-in');
  const submit = () => { const v = input.value.trim(); if (v) { closeSheet(); save('general', { name: v }); } };
  box.querySelector('#name-f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
  input.focus();
}

function placeSheet() {
  let places = [];
  let timer = 0;
  const list = () => places.map((p, i) => `<button class="row opt" data-sheet="pick" data-i="${i}"><span class="w5">${esc(p.name)}</span><span class="end">${esc(zoneName(p.tz || ''))}</span></button>`).join('');
  const box = sheet('Location', `<form class="field" id="place-f">${icon('search')}<input id="place-in" maxlength="80" placeholder="Town or city" autocomplete="off"></form>
    <div class="place-list" id="place-l"></div><p class="sheet-note c3">Used for the weather, sunrise and sunset.</p>`, {
    onAct: (name, t) => {
      if (name !== 'pick') return;
      const p = places[+t.dataset.i];
      closeSheet();
      save('general', { place: { name: p.name, lat: p.lat, lon: p.lon, tz: p.tz || S.state.settings.general.place.tz } });
    },
  });
  const input = box.querySelector('#place-in');
  const search = async () => {
    const q = input.value.trim();
    if (q.length < 2) { places = []; box.querySelector('#place-l').innerHTML = ''; return; }
    try { places = (await api(`geocode?q=${encodeURIComponent(q)}`)).places; } catch { places = []; }
    if (input.value.trim() === q) box.querySelector('#place-l').innerHTML = list() || '<p class="c3">No places found.</p>';
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 350); };
  box.querySelector('#place-f').onsubmit = (ev) => { ev.preventDefault(); search(); };
  input.focus();
}

function quietSheet() {
  let { quietFrom, quietTo } = S.state.settings.screen;
  const chips = (list, cur, f) => `<div class="sheet-chips">${list.map((t) => `<button class="chip tn${t === cur ? ' on' : ''}" data-sheet="${f}" data-v="${t}">${hm(t)}</button>`).join('')}</div>`;
  const html = () => `<p class="c2">The screen turns dark and dims until someone touches it.</p>
    <span class="eyebrow" style="margin-top:var(--sp-6)">Starts at</span>${chips(QUIET_FROM, quietFrom, 'from')}
    <span class="eyebrow" style="margin-top:var(--sp-6)">Ends at</span>${chips(QUIET_TO, quietTo, 'to')}
    <div class="sheet-act"><button class="btn btn--ink" data-sheet="ok">${hm(quietFrom)} to ${hm(quietTo)}</button></div>`;
  const box = sheet('Quiet hours', `<div id="quiet-b">${html()}</div>`, {
    wide: true,
    onAct: (name, t) => {
      if (name === 'from') quietFrom = t.dataset.v;
      if (name === 'to') quietTo = t.dataset.v;
      if (name === 'ok') { closeSheet(); return save('screen', { quietFrom, quietTo }); }
      box.querySelector('#quiet-b').innerHTML = html();
    },
  });
}

// Add or change a birthday or countdown.
function dateSheet(item) {
  const today = S.state.today;
  const b = item?.kind === 'birthday' ? S.state.birthdays.find((x) => x.name === item.key) : null;
  const c = item?.kind === 'countdown' ? S.state.settings.countdowns.find((x) => x.label === item.key) : null;
  let kind = item?.kind || 'birthday';
  const value = dateValue(b, c, today);
  const box = sheet(item ? item.label : 'Add a date', `<form id="date-f">
      ${item ? '' : `<div class="seg seg--fill" style="margin-top:0">${[['birthday', 'Birthday'], ['countdown', 'Countdown']].map(([v, l]) => `<button type="button"${kind === v ? ' class="on"' : ''} data-sheet="kind" data-v="${v}">${l}</button>`).join('')}</div>`}
      <label class="field" style="margin-top:var(--sp-4)">${icon('pencil')}<input id="d-name" maxlength="40" value="${esc(b?.name || c?.label || '')}" placeholder="${namePlaceholder(kind)}" autocomplete="off"></label>
      <label class="field date-in">${icon('calendar')}<input id="d-date" type="date" value="${value}"></label>
      <p class="sheet-note c3" id="d-note">${dateNote(kind)}</p>
      <p class="sheet-err" id="d-err" hidden></p></form>
    <div class="sheet-act">${item ? `<button class="btn btn--soft" data-sheet="remove">${icon('trash')}Remove</button>` : ''}<button class="btn btn--ink" data-sheet="save">${item ? 'Save' : 'Add'}</button></div>`, {
    onAct: async (name, t) => {
      if (name === 'kind') {
        kind = t.dataset.v;
        for (const x of box.querySelectorAll('[data-sheet="kind"]')) x.classList.toggle('on', x === t);
        box.querySelector('#d-name').placeholder = namePlaceholder(kind);
        box.querySelector('#d-note').textContent = dateNote(kind);
      }
      if (name === 'save') submit();
      if (name === 'remove') {
        closeSheet();
        if (b) setState(await api('birthdays', { body: { delete: b.name } }).catch(() => (toast('Couldn’t remove that. Try again.'), S.state)));
        if (c) save('countdowns', S.state.settings.countdowns.filter((x) => x !== c));
      }
    },
  });
  const err = (text) => { const e = box.querySelector('#d-err'); e.textContent = text; e.hidden = false; };
  const submit = async () => {
    const change = dateChange({ kind, label: box.querySelector('#d-name').value.trim(), date: box.querySelector('#d-date').value, today, birthday: b, countdown: c, countdowns: S.state.settings.countdowns });
    if (change.error) return err(change.error);
    closeSheet();
    if (change.countdowns) return save('countdowns', change.countdowns);
    try { setState(await api('birthdays', { body: change.birthdays })); } catch { toast('Couldn’t save that. Try again.'); }
  };
  box.querySelector('#date-f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
}

function allDatesSheet() {
  sheet('Birthdays and countdowns', `<div class="sheet-scroll">${dates().map((d) => `<button class="row opt" data-sheet="open" data-kind="${d.kind}" data-key="${esc(d.key)}"><span class="w5">${esc(d.label)}</span><span class="end tn">${shortDate(d.date)}${icon('cr')}</span></button>`).join('')}</div>`, {
    onAct: (name, t) => { if (name === 'open') dateSheet(dates().find((d) => d.kind === t.dataset.kind && d.key === t.dataset.key)); },
  });
}

// "Change settings from a phone": the code opens General, Screen and Birthdays on the phone, nothing else.
let phone = null;
function phoneSheet() {
  let seen = '';
  let device = '';
  const refresh = async () => { try { setState(await api('state')); } catch { /* the usual refresh catches up */ } };
  const body = (x) => {
    if (x.status === 'claimed') {
      return `<div class="send"><div class="qr done">${icon('circlecheck')}</div><div class="sub"><span class="t3 w6">Open on ${esc(x.device || 'a phone')}</span>
        <span class="c2">Changes made there show up here as they’re saved. The page on the phone works for 30 minutes.</span></div></div>
        <div class="sheet-act"><button class="btn btn--ink" data-sheet="close">Done</button></div>`;
    }
    const stale = x.status === 'expired' || x.status === 'offline';
    const qr = stale || x.status === 'starting' || !x.url ? '<div class="qr wait"></div>' : `<div class="qr">${qrSvg(x.url)}</div>`;
    const msg = x.status === 'expired' ? 'This code ran out. Tap New code for another.'
      : x.status === 'offline' ? 'Couldn’t reach the internet. Try again in a minute.'
        : 'It opens General, Screen, and Birthdays and countdowns on the phone. Nothing else can be changed from there.';
    return `<div class="send">${qr}<div class="sub"><span class="t3 w6">Point a phone camera at this code</span><span class="c2">${msg}</span>
      ${x.code && x.status === 'waiting' ? `<span class="code t1 c3">The phone shows this screen’s code <b class="t2 tn">${spaced(x.code)}</b></span>` : ''}</div></div>
      ${stale ? '<div class="sheet-act"><button class="btn btn--ink" data-sheet="again">New code</button></div>' : ''}`;
  };
  const box = sheet('Change settings from a phone', '<div id="phone-b"></div>', {
    wide: true,
    onAct: (name) => { if (name === 'again') phone.start(); },
    onClose: () => {
      phone?.stop();
      phone = null;
      if (seen) refresh();
    },
  });
  phone = pairing('settings', (x) => {
    if (x.device) device = x.device;
    if (x.changed && x.changed !== seen) { seen = x.changed; refresh(); }
    if (x.status === 'ended') {
      closeSheet();
      if (seen) toast(`Settings changed from ${device || 'a phone'}`);
      return;
    }
    const el = box.querySelector('#phone-b');
    if (el) el.innerHTML = body(x);
  });
  phone.start();
}

// ── view ────────────────────────────────────────────────────────────────────
function draw() {
  if (!root) return;
  root.innerHTML = `<header class="hdr"><div class="hdr-t"><h1>Settings</h1><span class="hdr-sub">Changes are saved as you make them</span></div>
    <div class="hdr-end"><div class="status">${statusHtml()}</div></div></header>
    <main class="body"><section class="stack">${calendarPanel()}${photosPanel()}</section>
      <section class="stack">${lookPanel()}${generalPanel()}</section>
      <section class="stack">${datesPanel()}${screenPanel()}${thisScreen()}</section></main>`;
  drawSteps('calendar');
}

async function act(name, t) {
  const kind = t.dataset.k;
  if (name === 'type') { flow[kind].typing = true; return drawSteps(kind); }
  if (name === 'again') { startPairing(kind); return drawSteps(kind); }
  if (name === 'use') return useSource(kind);
  if (name === 'undo') return undo(kind);
  if (name === 'album') return albumSheet();
  if (name === 'mode') return save('appearance', { mode: t.dataset.v });
  if (name === 'set') {
    const v = t.dataset.f === 'weekStart' ? +t.dataset.v : t.dataset.v;
    return save(t.dataset.key, { [t.dataset.f]: v });
  }
  if (name === 'name') return nameSheet();
  if (name === 'place') return placeSheet();
  if (name === 'zone') {
    const g = S.state.settings.general;
    return pickSheet('Time zone', zoneOptions(g.place.tz), g.place.tz, (tz) => save('general', { place: { ...g.place, tz } }));
  }
  if (name === 'translation') {
    const opts = (S.state.translations || []).map((x) => [x.id, x.name, x.abbr]);
    return pickSheet('Bible translation', opts, S.state.settings.general.translation, (v) => save('general', { translation: v }), 'Used for the verse every day. Verses the family added keep their own wording.');
  }
  if (name === 'quiet') return quietSheet();
  if (name === 'return') return pickSheet('Go back to Home after', RETURN.map((n) => [n, minutes(n)]), S.state.settings.screen.returnHome, (v) => save('screen', { returnHome: +v }), 'How long the screen waits after the last touch.');
  if (name === 'dim') return save('screen', { dimPhotos: !S.state.settings.screen.dimPhotos });
  if (name === 'add-date') return dateSheet(null);
  if (name === 'all-dates') return allDatesSheet();
  if (name === 'date') return dateSheet(dates().find((d) => d.kind === t.dataset.kind && d.key === t.dataset.key));
  if (name === 'reload') return location.reload();
  if (name === 'phone') return phoneSheet();
}

export default {
  render(el, { fresh }) {
    root = el;
    if (fresh || !pairs.calendar) startPairing('calendar');
    draw();
  },
  tick(el) {
    const s = el.querySelector('.hdr .status');
    if (s) s.innerHTML = statusHtml();
  },
  leave() {
    stopPairing('calendar');
    stopPairing('photos');
    root = null;
  },
  // Someone typing a link, or changing settings on a phone, shouldn't be sent back to Home halfway through.
  keepAwake: () => flow.calendar.typing || flow.photos.typing || phone?.status === 'claimed',
  act,
};
