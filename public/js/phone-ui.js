// What the phone pages share: the phone's own light or dark, a toast, and a bottom sheet.
// A page that uses sheets has <div class="psheet" id="sheet"></div>; every page has <div class="ptoast" id="toast"></div>.
import { icon } from './icons.js';
import { esc } from './util.js';

const dark = matchMedia('(prefers-color-scheme: dark)');

// Light or dark to match the phone.
export function look() {
  const root = document.documentElement;
  root.dataset.mode = dark.matches ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.remove();
  document.head.insertAdjacentHTML('beforeend', `<meta name="theme-color" content="${getComputedStyle(root).getPropertyValue('--canvas-a').trim()}">`);
}
dark.addEventListener('change', look);

let toastTimer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3000);
}

// ── bottom sheet ────────────────────────────────────────────────────────────
// Anything in the sheet marked data-sheet="name" calls onAct(name, element); "close" and a tap outside close it.
const sheetEl = () => document.getElementById('sheet');
let onSheet = null;

export function sheet(title, body, onAct) {
  const el = sheetEl();
  el.innerHTML = `<div class="panel psheet-box"><div class="ph"><span class="h3">${esc(title)}</span><span class="ph-end ph-c"><button class="btn btn--soft btn--icon btn--xs" data-sheet="close" aria-label="Close">${icon('x')}</button></span></div>${body}</div>`;
  el.classList.add('on');
  onSheet = onAct;
  return el.firstElementChild;
}
export function closeSheet() {
  const el = sheetEl();
  if (!el) return;
  el.classList.remove('on');
  el.innerHTML = '';
  onSheet = null;
}
// Call first from the page's click handler; true means the tap was the sheet's.
export function sheetClick(ev) {
  const s = ev.target.closest('[data-sheet]');
  if (s) {
    ev.preventDefault();
    if (s.dataset.sheet === 'close') closeSheet();
    else onSheet?.(s.dataset.sheet, s);
    return true;
  }
  if (ev.target === sheetEl()) { closeSheet(); return true; }
  return false;
}
