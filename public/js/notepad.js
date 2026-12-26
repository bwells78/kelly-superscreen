// The note's editor on the wall screen: a dialog over Home, opened from its Notes panel.
import { S, toast } from './core.js';
import { api } from './util.js';
import { sameNote } from './note.js';
import { toolbarHtml, editorHtml, editor } from './note-editor.js';

let open = null; // { box, ed, home } while the dialog is open
const el = () => document.getElementById('notepad');
export const notepadOpen = () => !!open;

// home: { redraw(): draws Home's Notes panel again from the saved note }.
export function openNotepad(home) {
  const box = el();
  if (open) return;
  box.className = 'notepad on';
  box.innerHTML = `<div class="np-scrim"></div><div class="np-card">
      <div class="np-head"><span class="h3">Notes</span><span class="np-tools">${toolbarHtml()}<button type="button" class="btn btn--ink btn--sm" data-np="done">Done</button></span></div>
      ${editorHtml(S.state.note)}
    </div>`;
  const scrim = box.firstElementChild;
  const ed = editor(box.querySelector('.np-tools'), box.querySelector('.nt-edit'));
  open = { box, ed, home };
  box.onclick = (ev) => { if (ev.target === scrim || ev.target.closest('[data-np="done"]')) closeNotepad(); };
  ed.focus();
}

export function closeNotepad() {
  if (!open) return;
  const { box, ed, home } = open;
  const note = ed.read();
  const changed = !sameNote(note, S.state.note);
  if (changed) S.state.note = { ...note, updated: new Date().toISOString() };
  ed.stop();
  open = null;
  box.className = 'notepad';
  box.innerHTML = '';
  home.redraw();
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
