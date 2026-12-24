// The phone site's entry point: the views, and one tap handler for all of them.
import { M, go, start, view } from './core.js';
import { installSprite } from '../icons.js';
import { sheetClick } from '../phone-ui.js';
import './home.js';
import './calendar.js';
import './photos.js';
import './verses.js';
import './weather.js';
import './notes.js';
import './settings.js';

document.addEventListener('click', (ev) => {
  if (sheetClick(ev) || M.stopped || !M.state) return;
  const t = ev.target.closest('[data-act], [data-go]');
  if (!t) return;
  ev.preventDefault();
  if (t.dataset.act) view(M.view).act?.(t.dataset.act, t, ev);
  else go(t.dataset.go, t.dataset.arg || '');
});
document.addEventListener('change', (ev) => {
  const set = ev.target.dataset?.set;
  if (set && M.state) view(M.view).change?.(set, ev.target.value);
});

installSprite();
start();
