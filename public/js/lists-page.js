// Shopping and to-do on a phone (/lists). Open it once with the household's ?k= link and the phone remembers it.
// It never polls: it loads when it opens or comes back into view, and each change returns the whole list.
import { api, token } from '../shared.js';
import { installSprite, icon } from './icons.js';
import { esc } from './util.js';

const LISTS = [
  { id: 'shopping', label: 'Shopping', placeholder: 'Add to shopping', empty: 'Nothing to buy.' },
  { id: 'todo', label: 'To-do', placeholder: 'Add a to-do', empty: 'All done.' },
];
const L = { list: 'shopping', items: [], usuals: [], name: '', ready: false, stopped: false, loaded: 0 };
const app = document.getElementById('app');
const $ = (s) => app.querySelector(s);
const dark = matchMedia('(prefers-color-scheme: dark)');
const open = (list) => L.items.filter((i) => i.list === list && !i.done);

// Light or dark to match the phone.
function look() {
  const root = document.documentElement;
  root.dataset.mode = dark.matches ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.remove();
  document.head.insertAdjacentHTML('beforeend', `<meta name="theme-color" content="${getComputedStyle(root).getPropertyValue('--canvas-a').trim()}">`);
}
dark.addEventListener('change', look);

let toastTimer;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3000);
}

// ── the page ────────────────────────────────────────────────────────────────
function shell() {
  app.innerHTML = `<header class="top"><span class="eyebrow" id="who">Superscreen</span><h1>Lists</h1><span class="c3">Shopping and to-dos, shared by every phone in the household.</span></header>
    <section class="panel list">
      <div class="seg seg--fill">${LISTS.map((l) => `<button data-act="tab" data-list="${l.id}">${l.label}<span class="count tn" data-count="${l.id}"></span></button>`).join('')}</div>
      <form class="add" id="add"><label class="field">${icon('plus')}<input id="text" maxlength="120" autocomplete="off" enterkeyhint="done" aria-label="New item"></label><button class="btn btn--ink">Add</button></form>
      <div id="items"></div>
    </section>
    <section class="panel usuals" id="usuals" hidden><div class="ph"><span class="h3">Usuals</span></div><div class="chips" id="chips"></div><div class="note">Tap one to add it to shopping.</div></section>
    <div class="note msg" id="msg" hidden>${icon('info')}<span>Can’t reach the list right now. Trying again…</span></div>
    <section class="panel list"><a class="row" href="/m"><span class="w5">Home, calendar, photos and more</span><span class="end">${icon('cr')}</span></a></section>`;
  $('#add').onsubmit = async (ev) => {
    ev.preventDefault();
    const input = $('#text');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (!(await add(L.list, text))) input.value = text;
  };
}

function draw() {
  const cur = LISTS.find((l) => l.id === L.list);
  for (const b of app.querySelectorAll('[data-act="tab"]')) b.classList.toggle('on', b.dataset.list === L.list);
  for (const l of LISTS) app.querySelector(`[data-count="${l.id}"]`).textContent = L.ready ? open(l.id).length || '' : '';
  $('#text').placeholder = cur.placeholder;
  $('#who').textContent = L.name ? `${L.name} · Superscreen` : 'Superscreen';
  const mine = L.items.filter((i) => i.list === L.list);
  $('#items').innerHTML = !L.ready ? '' : [...mine.filter((i) => !i.done), ...mine.filter((i) => i.done)].map((i) =>
    `<div class="row item${i.done ? ' is-done' : ''}" role="button" aria-pressed="${i.done}" data-act="toggle" data-id="${esc(i.id)}"><span class="check">${icon('check')}</span><span class="item-t">${esc(i.text)}</span><button class="del" data-act="del" data-id="${esc(i.id)}" aria-label="Remove ${esc(i.text)}">${icon('x')}</button></div>`).join('')
    || `<div class="row empty">${cur.empty}</div>`;
  const onList = new Set(open('shopping').map((i) => i.text.toLowerCase()));
  const usuals = L.list === 'shopping' ? L.usuals.filter((u) => !onList.has(u.toLowerCase())) : [];
  $('#usuals').hidden = !usuals.length;
  $('#chips').innerHTML = usuals.map((u) => `<button class="chip" data-act="usual">${esc(u)}</button>`).join('');
}

function stopped() {
  L.stopped = true;
  app.innerHTML = `<header class="top"><span class="eyebrow">Superscreen</span></header>
    <section class="panel state">${icon('lock')}<h1>This phone isn’t connected</h1><p class="c2">Open this page once with the household’s full lists link (it ends in <b>?k=…</b>). After that, this phone remembers it.</p></section>`;
}

// ── loading and saving ──────────────────────────────────────────────────────
async function load() {
  L.loaded = Date.now();
  try {
    const data = await api(L.ready ? 'items' : 'lists');
    if (!L.ready) {
      Object.assign(L, { usuals: data.usuals || [], name: data.name || '', ready: true });
    }
    L.items = data.items;
    $('#msg').hidden = true;
    draw();
  } catch (err) {
    if (err.status === 401) return stopped();
    $('#msg').hidden = false;
  }
}

function failed(err) {
  if (err.status === 401) return stopped();
  toast('Couldn’t reach the list. Try again.');
}

async function add(list, text) {
  try {
    L.items = (await api('items', { method: 'POST', body: { list, text } })).items;
    draw();
    return true;
  } catch (err) {
    failed(err);
    return false;
  }
}

// Ticks and removals show straight away and are put back if the save fails.
async function change(path, id, guess) {
  const before = L.items;
  L.items = guess(before);
  draw();
  try {
    L.items = (await api(path, { method: 'POST', body: { id } })).items;
  } catch (err) {
    L.items = before;
    failed(err);
  }
  if (!L.stopped) draw();
}

// ── taps ────────────────────────────────────────────────────────────────────
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t || L.stopped) return;
  const { act, id } = t.dataset;
  if (act === 'tab') { L.list = t.dataset.list; draw(); }
  if (!L.ready) return;
  if (act === 'usual') add('shopping', t.textContent);
  if (act === 'del') change('items/delete', id, (items) => items.filter((i) => i.id !== id));
  if (act === 'toggle') change('items/toggle', id, (items) => items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)));
});

// ── start ───────────────────────────────────────────────────────────────────
installSprite();
token();
look();
shell();
draw();
load();
// Coming back to the page can fire more than one of these at once; one load covers them.
function back() { if (!document.hidden && !L.stopped && Date.now() - L.loaded > 2000) load(); }
document.addEventListener('visibilitychange', back);
addEventListener('pageshow', (ev) => { if (ev.persisted) back(); });
addEventListener('focus', back);
