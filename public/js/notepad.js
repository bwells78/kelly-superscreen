// The note's editor on the wall screen: a dialog that grows out of Home's Notes panel and shrinks back into it.
//
// The dialog is laid out once, at its full size. What grows is how much of it shows: it sits inside three clipping
// boxes of the same size that slide over it, one for each edge and corner that moves (right, bottom, and the corner
// between), while a fourth box carries the whole thing from where the panel is to where the dialog belongs. Every
// part only ever slides, so nothing is scaled or laid out again while it moves, the corners stay round, and the
// text stays sharp. The title and the note's first lines are in the same place in the panel and in the dialog, so
// they hold still while the card opens out around them; the rest of the panel's face dissolves into the editor.
import { S, toast } from './core.js';
import { api } from './util.js';
import { play, motionLevel, EASE } from './motion.js';
import { sameNote } from './note.js';
import { toolbarHtml, editorHtml, editor } from './note-editor.js';

const W = 880, H = 720, LEFT = 520, TOP = 120; // the dialog, in the screen's 1920×1080
const GROW = { duration: 0.4, ease: EASE.glide };
const SHRINK = { duration: 0.3, ease: EASE.glide };
const at = (x, y) => `translate(${x}px, ${y}px)`;

let open = null; // { box, parts, ed, home } while the dialog is open
const el = () => document.getElementById('notepad');
export const notepadOpen = () => !!open;

// Where the panel is, in the screen's own pixels (the page may be zoomed to fit its window).
function placeOf(panel) {
  if (!panel?.isConnected) return null;
  const b = document.body.getBoundingClientRect(), r = panel.getBoundingClientRect();
  const zoom = b.width / document.body.offsetWidth || 1;
  return { x: (r.left - b.left) / zoom, y: (r.top - b.top) / zoom, w: r.width / zoom, h: r.height / zoom };
}

// The five slides that make the dialog show as a card of the panel's size, in the panel's place.
function shut(p) {
  const X = W - p.w, Y = H - p.h;
  return [at(p.x - LEFT, p.y - TOP), at(-X, -Y), at(0, Y), at(X, -Y), at(0, Y)];
}

// home: { panel(): Home's Notes panel, or null when Home isn't showing; redraw(): draws the panel again from the
// saved note and returns it }.
export function openNotepad(home) {
  const box = el();
  if (open) return;
  box.className = 'notepad on';
  box.innerHTML = `<div class="np-scrim"></div><div class="np-move"><div class="np-clip"><div class="np-clip"><div class="np-clip"><div class="np-card">
      <div class="np-paper"></div>
      <div class="np-ghost np-face"></div>
      <div class="np-head"><span class="h3">Notes</span><span class="np-tools">${toolbarHtml()}<button type="button" class="btn btn--ink btn--sm" data-np="done">Done</button></span></div>
      ${editorHtml(S.state.note)}
    </div></div></div></div></div>`;
  const move = box.querySelector('.np-move');
  const clips = [...box.querySelectorAll('.np-clip')];
  const card = box.querySelector('.np-card');
  const parts = {
    scrim: box.firstElementChild, slides: [move, ...clips, card], paper: box.querySelector('.np-paper'),
    ghost: box.querySelector('.np-ghost'), tools: box.querySelector('.np-tools'), text: box.querySelector('.nt-edit'),
  };
  const ed = editor(parts.tools, parts.text);
  open = { box, parts, ed, home };
  box.onclick = (ev) => { if (ev.target === parts.scrim || ev.target.closest('[data-np="done"]')) closeNotepad(); };

  const panel = home.panel();
  const from = motionLevel() === 'full' && placeOf(panel);
  if (panel) parts.ghost.innerHTML = panel.innerHTML;
  play(parts.scrim, { opacity: [0, 1] }, { duration: 0.22, ease: EASE.fade });
  let arrived;
  if (from) {
    Object.assign(parts.ghost.style, { width: `${from.w}px`, height: `${from.h}px` });
    const to = shut(from);
    // The card takes the panel's place in the same frame as the panel goes. The panel is glass
    // and the dialog is not, so the card starts as glass too and turns solid as it lifts off.
    arrived = play(move, { transform: [to[0], 'none'] }, GROW);
    parts.slides.slice(1).forEach((s, k) => play(s, { transform: [to[k + 1], 'none'] }, GROW));
    play(parts.paper, { opacity: [0, 1] }, { duration: 0.08, ease: EASE.fade });
    play(parts.text, { opacity: [0, 1] }, { duration: 0.1, delay: 0.04, ease: EASE.fade });
    play(parts.ghost, { opacity: [1, 0] }, { duration: 0.1, delay: 0.08, ease: EASE.fade });
    play(parts.tools, { opacity: [0, 1] }, { duration: 0.18, delay: 0.12, ease: EASE.fade });
  } else {
    arrived = play(move, { opacity: [0, 1] }, { duration: 0.18, ease: EASE.fade });
  }
  hidePanel(true);
  arrived.then((done) => { if (done && open) ed.focus(); });
}

// The panel is out of sight while the dialog is open: the dialog is the panel, lifted off the page.
function hidePanel(on) {
  const panel = open?.home.panel();
  if (panel) panel.style.visibility = on ? 'hidden' : '';
}
// Home was drawn again under the open dialog (new data arrived).
export function notepadRedrawn() { if (open) hidePanel(true); }

export function closeNotepad() {
  if (!open) return;
  const { box, parts, ed, home } = open;
  const note = ed.read();
  const changed = !sameNote(note, S.state.note);
  if (changed) S.state.note = { ...note, updated: new Date().toISOString() };
  ed.stop();
  const panel = home.redraw();
  open = null;
  box.className = 'notepad closing';
  const to = motionLevel() === 'full' && placeOf(panel);
  play(parts.scrim, { opacity: 0 }, { duration: 0.2, ease: EASE.fade });
  let gone;
  if (to) {
    // Back the way it came: the panel's face comes back as the card closes in, the card turns back to the
    // panel's own surface as it lands, and the panel takes its place in the same frame as the card goes.
    parts.ghost.innerHTML = panel.innerHTML;
    Object.assign(parts.ghost.style, { width: `${to.w}px`, height: `${to.h}px` });
    panel.style.visibility = 'hidden';
    const slides = shut(to);
    play(parts.tools, { opacity: 0 }, { duration: 0.1, ease: EASE.fade });
    play(parts.ghost, { opacity: 1 }, { duration: 0.1, delay: 0.02, ease: EASE.fade });
    play(parts.text, { opacity: 0 }, { duration: 0.1, delay: 0.06, ease: EASE.fade });
    play(parts.paper, { opacity: 0 }, { duration: 0.1, delay: 0.2, ease: EASE.fade });
    parts.slides.slice(1).forEach((s, k) => play(s, { transform: slides[k + 1] }, SHRINK));
    gone = play(parts.slides[0], { transform: slides[0] }, SHRINK);
  } else {
    gone = play(parts.slides[0], { opacity: 0 }, { duration: 0.16, ease: EASE.fade });
  }
  if (!to && panel) panel.style.visibility = '';
  gone.then(() => {
    // Opened again before this one had gone: the new dialog has the panel and the box now.
    if (!parts.slides[0].isConnected) return;
    if (panel) panel.style.visibility = '';
    box.className = 'notepad';
    box.innerHTML = '';
  });
  if (changed) saveNote(note);
}

// The note is on the screen already; this sends it to the database. If that fails the screen keeps what was
// typed and offers to try again.
async function saveNote(note) {
  try {
    const saved = (await api('note', { body: { note } })).note;
    // Unless it has been edited again since.
    if (sameNote(S.state.note, note)) S.state.note = saved;
  } catch {
    toast('Couldn’t save the note.', { action: 'Try again', onAction: () => saveNote(S.state.note), ms: 20000 });
  }
}
