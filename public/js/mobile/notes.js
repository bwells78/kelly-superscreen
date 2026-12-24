// Notes on the phone: the household's note, and the same editor the screen has.
// Done saves it; until then the screen still shows the note as it was.
import { M, register, top, call, draw, toast } from './core.js';
import { icon } from '../icons.js';
import { noteHtml, sameNote } from '../note.js';
import { toolbarHtml, editorHtml, editor } from '../note-editor.js';
import { wall, timeFull, dowShortDate } from '../util.js';

let ed = null; // the editor, while the note is being edited
let saving = false;

function changed() {
  const at = M.state.note.updated;
  if (!at) return '';
  const w = wall(Date.parse(at));
  return `Last changed ${w.slice(0, 10) === M.state.today ? 'today' : dowShortDate(w)} at ${timeFull(w)}`;
}

function stop() {
  ed?.stop?.();
  ed = null;
  saving = false;
}

async function done() {
  if (!ed || saving) return;
  const note = ed.read();
  if (sameNote(note, M.state.note)) { stop(); return draw(); }
  saving = true;
  try {
    M.state.note = (await call('note', { body: { note } })).note;
    stop();
    draw();
    toast('Saved');
  } catch {
    saving = false;
    const b = document.querySelector('[data-act="done"]');
    if (b) { b.disabled = false; b.textContent = 'Done'; }
    if (!M.stopped) toast('Couldn’t save the note. Try again.');
  }
}

register('notes', {
  html() {
    const html = noteHtml(M.state.note);
    const lists = `<a class="panel m-link" href="/lists"><span class="sub"><span class="w6">Shopping and to-do lists</span><span class="t1 c3">Tick things off as you go</span></span>${icon('cr')}</a>`;
    if (ed) {
      return `${top('Notes', 'Anyone in the family can change this.')}
        <section class="panel m-note editing"><div class="m-note-bar"><span class="m-tools">${toolbarHtml()}</span></div>
          ${editorHtml(M.state.note)}
          <div class="s-act"><button class="btn btn--soft" data-act="cancel">Cancel</button><button class="btn btn--ink" data-act="done">Done</button></div></section>`;
    }
    return `${top('Notes', changed() || 'Anyone in the family can change this.')}
      <section class="panel m-note"><div class="ph ph--list"><span class="h3">Notes</span><span class="ph-end ph-c"><button class="btn btn--soft btn--xs" data-act="edit">${icon('pencil')}Edit</button></span></div>
        ${html ? `<div class="nt nt-view" data-act="edit">${html}</div>` : `<div class="nt-none" data-act="edit">${icon('pencil')}<span class="w5">Nothing written yet</span><span class="t1">Tap to leave a note for the family</span></div>`}</section>
      ${lists}`;
  },
  mounted(el) {
    if (!ed) return;
    // A redraw while editing would lose what was typed, so busy() stops them; this runs once, when editing starts.
    ed = editor(el.querySelector('.m-tools'), el.querySelector('.nt-edit'));
    ed.focus();
  },
  busy: () => !!ed,
  // Going to another view keeps what was typed, as closing the editor on the screen does. Cancel is the way to drop it.
  leave() {
    const note = ed?.read?.();
    stop();
    if (!note || sameNote(note, M.state.note)) return;
    M.state.note = { ...note, updated: new Date().toISOString() };
    call('note', { body: { note } }).then((r) => { if (sameNote(M.state.note, note)) M.state.note = r.note; })
      .catch(() => { if (!M.stopped) toast('Couldn’t save the note. Open Notes and try again.'); });
  },
  act(name, t) {
    if (name === 'edit' && !ed) { ed = {}; draw(); }
    if (name === 'cancel') { stop(); draw(); }
    if (name === 'done') { t.disabled = true; t.textContent = 'Saving…'; done(); }
  },
});
