// The household note: a scratchpad anyone can type into. It is kept as data, never as HTML:
//
//   { blocks: [ { list?: 1, align?: 'center' | 'right', runs: [ { t: 'text', b?: 1, i?: 1, u?: 1 } ] } ] }
//
// A block is one line: a paragraph, or a bullet when `list` is set. A run is a stretch of text that is bold,
// italic or underlined throughout. That is all the formatting there is, so whatever is typed or pasted into the
// editor, nothing else can be stored or drawn. The server runs every note it is sent through cleanNote(), and the
// same file draws it (noteHtml) and reads it back out of the editor (readNote), on the screen and on a phone.
const ALIGN = ['left', 'center', 'right'];
const MAX_BLOCKS = 300;
const MAX_CHARS = 8000;

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plain = (v) => (typeof v === 'string' ? v.replace(/[\t\n\r\u00A0\u2028\u2029]/g, ' ').replace(/[\u0000-\u001F\u007F]/g, '') : '');
const marks = (r) => (r.b ? 1 : 0) + (r.i ? 2 : 0) + (r.u ? 4 : 0);

// Whatever it is given, returns a note in exactly the shape above: unknown fields dropped, neighbouring runs with
// the same marks joined, empty lines at the end removed, and no more than MAX_BLOCKS lines or MAX_CHARS characters.
export function cleanNote(doc) {
  const blocks = [];
  let room = MAX_CHARS;
  for (const b of Array.isArray(doc?.blocks) ? doc.blocks.slice(0, MAX_BLOCKS) : []) {
    const runs = [];
    for (const r of Array.isArray(b?.runs) ? b.runs : []) {
      const t = plain(r?.t).slice(0, room);
      if (!t) continue;
      room -= t.length;
      const last = runs[runs.length - 1];
      if (last && marks(last) === marks(r)) last.t += t;
      else runs.push({ t, ...(r.b ? { b: 1 } : {}), ...(r.i ? { i: 1 } : {}), ...(r.u ? { u: 1 } : {}) });
    }
    blocks.push({ ...(b?.list ? { list: 1 } : {}), ...(b?.align === 'center' || b?.align === 'right' ? { align: b.align } : {}), runs });
  }
  while (blocks.length && !blocks[blocks.length - 1].runs.length) blocks.pop();
  return { blocks };
}

export const sameNote = (a, b) => JSON.stringify(cleanNote(a).blocks) === JSON.stringify(cleanNote(b).blocks);
export const noteText = (doc) => cleanNote(doc).blocks.map((b) => b.runs.map((r) => r.t).join('')).join('\n');

function runHtml(r) {
  let html = esc(r.t);
  if (r.u) html = `<u>${html}</u>`;
  if (r.i) html = `<i>${html}</i>`;
  if (r.b) html = `<b>${html}</b>`;
  return html;
}

// The note as markup: <p> for a line, <ul><li> for bullets, <b>, <i> and <u> for the marks. The editor is given
// the same markup to edit, and it is the only markup readNote() keeps.
export function noteHtml(doc) {
  let html = '';
  let inList = false;
  for (const b of cleanNote(doc).blocks) {
    const list = !!b.list;
    if (list !== inList) html += list ? '<ul>' : '</ul>';
    inList = list;
    const tag = list ? 'li' : 'p';
    html += `<${tag}${b.align ? ` style="text-align:${b.align}"` : ''}>${b.runs.map(runHtml).join('') || '<br>'}</${tag}>`;
  }
  return html + (inList ? '</ul>' : '');
}

// Reads a note back out of the editor's DOM. Browsers build that DOM in their own ways (and a paste can bring
// anything), so this keeps only what a note can hold: each block element or line break is a line, a line inside
// an <li> is a bullet, and text is bold, italic or underlined if a tag or an inline style around it says so.
const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'TABLE', 'TR', 'TD', 'TH']);
const LINES = new Set(['P', 'DIV', 'LI']);
const alignOf = (v) => (v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' : v === 'left' || v === 'start' || v === 'justify' ? 'left' : '');

export function readNote(root) {
  const blocks = [];
  let cur = null; // the line that text is going into; null when the next text starts a new line
  const start = (at) => { cur = { list: at.list, align: at.align, runs: [] }; blocks.push(cur); return cur; };
  const walk = (node, at) => {
    if (node.nodeType === 3) {
      node.nodeValue.split('\n').forEach((part, k) => {
        if (k) cur = null;
        if (part) (cur || start(at)).runs.push({ t: part, b: at.b, i: at.i, u: at.u });
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'BR') { if (!cur) start(at); cur = null; return; }
    const style = node.style || {};
    const weight = String(style.fontWeight || '');
    const to = { ...at };
    if (tag === 'B' || tag === 'STRONG' || weight === 'bold' || +weight >= 600) to.b = 1;
    else if (weight === 'normal' || (weight && +weight < 600)) to.b = 0;
    if (tag === 'I' || tag === 'EM' || style.fontStyle === 'italic') to.i = 1;
    if (tag === 'U' || /underline/.test(`${style.textDecorationLine || ''} ${style.textDecoration || ''}`)) to.u = 1;
    to.align = alignOf(style.textAlign || node.getAttribute?.('align')) || at.align;
    const block = BLOCKS.has(tag);
    if (tag === 'LI') to.list = 1;
    if (block) cur = null;
    const before = blocks.length;
    for (const child of node.childNodes) walk(child, to);
    if (!block) return;
    if (blocks.length === before && LINES.has(tag)) start(to);
    cur = null;
  };
  for (const child of root.childNodes) walk(child, { list: 0, align: 'left', b: 0, i: 0, u: 0 });
  return cleanNote({ blocks });
}
