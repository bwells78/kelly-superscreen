// The note editor: a box to type in and a row of seven buttons (bold, italic, underline, bullets, and left, centre
// and right). The browser does the editing (execCommand on a contenteditable box); readNote() then keeps only what
// a note can hold. Used by the dialog on the screen and by the phone site.
import { icon } from './icons.js';
import { noteHtml, readNote } from './note.js';

const TOOLS = [
  [['bold', 'bold', 'Bold'], ['italic', 'italic', 'Italic'], ['underline', 'underline', 'Underline']],
  [['insertUnorderedList', 'list', 'Bullet list']],
  [['justifyLeft', 'left', 'Align left'], ['justifyCenter', 'center', 'Centre'], ['justifyRight', 'right', 'Align right']],
];
const ALIGNED = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right' };
const EMPTY = '<p><br></p>';

export const toolbarHtml = () => TOOLS.map((group) => `<span class="nt-group">${group.map(([cmd, ic, label]) =>
  `<button type="button" class="nt-tool" data-cmd="${cmd}" aria-label="${label}" aria-pressed="false">${icon(ic)}</button>`).join('')}</span>`).join('');

export const editorHtml = (doc, hint = 'Type a note…') =>
  `<div class="nt nt-edit" contenteditable="true" spellcheck="false" autocapitalize="sentences" data-hint="${hint}">${noteHtml(doc) || EMPTY}</div>`;

// bar: the element holding toolbarHtml(); text: the element made by editorHtml().
// Returns read() (the note as it stands), focus() (caret at the end) and stop().
export function editor(bar, text) {
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}
  const inside = () => { const s = getSelection(); return !!s.rangeCount && text.contains(s.anchorNode); };
  const line = () => {
    const s = getSelection();
    let n = s.anchorNode;
    // A caret between two lines (the box itself is its node) belongs to the line before it.
    if (n === text) { n = text.childNodes[Math.max(0, s.anchorOffset - 1)] || null; while (n && n.nodeName === 'UL') n = n.lastChild; }
    while (n && n !== text && !(n.nodeType === 1 && /^(P|LI|DIV)$/.test(n.tagName))) n = n.parentNode;
    return n && n !== text ? n : null;
  };
  // After the last character of the last line (before the <br> that holds an empty line open).
  const caretToEnd = () => {
    let n = text;
    while (n.lastChild && n.lastChild.nodeName !== 'BR') n = n.lastChild;
    const r = document.createRange();
    r.setStart(n, n.nodeType === 3 ? n.length : n.childNodes.length - (n.lastChild ? 1 : 0));
    r.collapse(true);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  };
  const focus = () => { text.focus({ preventScroll: true }); caretToEnd(); text.scrollTop = text.scrollHeight; };

  const bare = () => !text.textContent && text.children.length <= 1 && !text.querySelector('li');

  function mark() {
    const on = inside();
    const at = on && line();
    const align = at ? getComputedStyle(at).textAlign : 'left';
    const side = align === 'center' ? 'center' : align === 'right' || align === 'end' ? 'right' : 'left';
    for (const b of bar.querySelectorAll('.nt-tool')) {
      const cmd = b.dataset.cmd;
      let pressed = false;
      if (on) { try { pressed = ALIGNED[cmd] ? ALIGNED[cmd] === side : document.queryCommandState(cmd); } catch {} }
      b.setAttribute('aria-pressed', String(pressed));
    }
    text.classList.toggle('is-empty', bare());
  }

  // A tap on a button mustn't take the caret out of the text (or the keyboard away on a touchscreen).
  const hold = (ev) => { if (ev.target.closest('.nt-tool')) ev.preventDefault(); };
  const tap = (ev) => {
    const b = ev.target.closest('.nt-tool');
    if (!b) return;
    if (!inside()) focus();
    try { document.execCommand(b.dataset.cmd, false, null); } catch {}
    mark();
  };
  // Pasted text comes in as plain text, so nothing a note can't hold gets in.
  const paste = (ev) => {
    ev.preventDefault();
    const t = (ev.clipboardData || window.clipboardData)?.getData('text/plain') || '';
    if (t) document.execCommand('insertText', false, t);
  };
  const input = (ev) => {
    // Deleting everything starts the note afresh: one empty line, and none of the bold or alignment the deleted
    // text had (the browser would otherwise carry them over to whatever is typed next).
    const wiped = !text.firstChild || (String(ev.inputType).startsWith('delete') && bare());
    if (wiped) { text.innerHTML = EMPTY; caretToEnd(); }
    mark();
  };
  const drop = (ev) => ev.preventDefault();
  const moved = () => { if (text.isConnected) mark(); };

  bar.addEventListener('pointerdown', hold);
  bar.addEventListener('mousedown', hold);
  bar.addEventListener('click', tap);
  text.addEventListener('paste', paste);
  text.addEventListener('input', input);
  text.addEventListener('drop', drop);
  document.addEventListener('selectionchange', moved);
  mark();

  return {
    read: () => readNote(text),
    focus,
    stop() {
      document.removeEventListener('selectionchange', moved);
      text.contentEditable = 'false';
      text.blur();
    },
  };
}
