import * as pdfjsLib from './vendor/pdf.min.mjs';
import * as pdfjsViewer from './vendor/pdf_viewer.mjs';
import { exportPdf } from './export.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
const $ = id => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const fileId = new URLSearchParams(location.search).get('id');
const container = $('container');

let record = null, marks = new Map(), activeId = null, tool = 'select';

const eventBus = new pdfjsViewer.EventBus();
const linkService = new pdfjsViewer.PDFLinkService({ eventBus, externalLinkTarget: pdfjsViewer.LinkTarget?.BLANK ?? 2 });
const viewer = new pdfjsViewer.PDFViewer({
  container, eventBus, linkService, removePageBorders: true, imageResourcesPath: 'vendor/images/',
  annotationMode: pdfjsLib.AnnotationMode.ENABLE, // form fields are shown, not editable: their values would be lost
  annotationEditorMode: pdfjsLib.AnnotationEditorType.DISABLE,
});
linkService.setViewer(viewer);

// ---- Drawing marks over the pages ----

function element(tag, className, parent, style = {}) {
  const el = document.createElement(tag);
  el.className = className;
  Object.assign(el.style, style);
  parent.append(el);
  return el;
}

function paint(number) {
  const view = viewer.getPageView(number - 1);
  if (!view?.div.querySelector('canvas')) return; // not rendered yet
  view.div.querySelectorAll(':scope > .highlights, :scope > .marks').forEach(el => el.remove());
  const { viewport } = view;
  const under = element('div', 'highlights', view.div);
  const over = element('div', 'marks', view.div);
  const svg = document.createElementNS(SVG, 'svg');
  over.append(svg);

  for (const mark of marks.values()) {
    if (mark.pg !== number) continue;
    const c = mark.c ?? 0;
    if (mark.k === 'h') {
      for (const box of boxes(mark, viewport))
        element('div', mark.n ? 'noted' : '', under, { left: box.left + 'px', top: box.top + 'px',
          width: box.right - box.left + 'px', height: box.bottom - box.top + 'px', background: HIGHLIGHT_COLOURS[c] });
    } else if (mark.k === 'i') {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', mark.i.map(s => strokePath(s, viewport)).join(''));
      path.setAttribute('stroke', INK_COLOURS[c]);
      path.setAttribute('stroke-width', 2 * viewport.scale);
      path.addEventListener('click', () => edit(mark.id));
      path.dataset.id = mark.id;
      svg.append(path);
    } else {
      const [left, top] = viewport.convertToViewportPoint(mark.x, mark.y);
      const el = element('div', mark.k === 't' ? 'text' : 'pin', over, { left: left + 'px', top: top + 'px' });
      if (mark.k === 't') {
        el.textContent = mark.n ?? '';
        el.style.color = INK_COLOURS[c];
        el.style.fontSize = 12 * viewport.scale + 'px';
      } else {
        el.style.background = HIGHLIGHT_COLOURS[c];
      }
      el.tabIndex = 0;
      el.role = 'button';
      el.ariaLabel = (mark.k === 't' ? 'Text: ' : 'Note: ') + (mark.n || 'empty');
      el.dataset.id = mark.id;
      el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); edit(mark.id); } });
      draggable(el, mark, viewport);
    }
  }
}

function boxes(mark, viewport) {
  return mark.r.map(([x1, y1, x2, y2]) => {
    const [ax, ay] = viewport.convertToViewportPoint(x1, y1), [bx, by] = viewport.convertToViewportPoint(x2, y2);
    return { left: Math.min(ax, bx), right: Math.max(ax, bx), top: Math.min(ay, by), bottom: Math.max(ay, by) };
  });
}

function strokePath(s, viewport) {
  let d = '';
  for (let i = 0; i < s.length; i += 2) d += (i ? 'L' : 'M') + viewport.convertToViewportPoint(s[i], s[i + 1]).join(' ');
  return s.length === 2 ? d + 'h0.01' : d; // a dot needs some length to be drawn
}

function paintAll() { for (let i = 1; i <= viewer.pagesCount; i++) paint(i); }

function draggable(el, mark, viewport) {
  el.addEventListener('pointerdown', e => {
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    const left = parseFloat(el.style.left), top = parseFloat(el.style.top);
    let dx = 0, dy = 0;
    const move = m => {
      dx = m.clientX - e.clientX;
      dy = m.clientY - e.clientY;
      if (Math.hypot(dx, dy) > 3) Object.assign(el.style, { left: left + dx + 'px', top: top + dy + 'px' });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', () => {
      el.removeEventListener('pointermove', move);
      if (Math.hypot(dx, dy) <= 3) return edit(mark.id);
      const [x, y] = viewport.convertToPdfPoint(left + dx, top + dy).map(round);
      patch(mark.id, { x, y });
    }, { once: true });
  });
}

// ---- Changing marks ----

const round = n => Math.round(n * 10) / 10;

function add(mark) {
  mark = { id: crypto.randomUUID().slice(0, 8), u: 'pdf:' + fileId, T: record.name.slice(0, 80), ...mark };
  marks.set(mark.id, mark);
  activeId = mark.id;
  paint(mark.pg);
  ui.saving(store.save(mark));
  return mark.id;
}

function patch(id, change) {
  if (!marks.has(id)) return;
  marks.set(id, { ...marks.get(id), ...change });
  paint(marks.get(id).pg);
  ui.saving(store.update(id, change));
}

function remove(ids) {
  const gone = ids.map(id => marks.get(id)).filter(Boolean);
  ui.close();
  for (const { id, pg } of gone) {
    marks.delete(id);
    if (activeId === id) activeId = null;
    paint(pg);
  }
  // Text and notes left empty just vanish; there is nothing to undo.
  const kept = gone.filter(m => m.n || 'hi'.includes(m.k));
  if (kept.length) ui.remove(kept); else ui.saving(store.remove(ids));
}

function markRect(id) {
  const mark = marks.get(id);
  if (mark.k !== 'h') return document.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
  const { div, viewport } = viewer.getPageView(mark.pg - 1);
  const page = div.getBoundingClientRect(), box = boxes(mark, viewport).at(-1);
  return { left: page.left + box.left, top: page.top + box.top, bottom: page.top + box.bottom };
}

function edit(id) {
  activeId = id;
  const mark = marks.get(id);
  ui.editor(markRect(id), mark, {
    save: n => patch(id, { n }),
    colour: c => patch(id, { c }),
    remove: () => remove([id]),
    closed: text => { if ('tn'.includes(mark.k) && !text.trim()) remove([id]); },
  });
}

function cycleColour() {
  const mark = marks.get(activeId);
  if (!mark) return ui.toast('Click a mark first, then change its colour.');
  const palette = 'hn'.includes(mark.k) ? HIGHLIGHT_COLOURS : INK_COLOURS;
  const c = ((mark.c ?? 0) + 1) % palette.length;
  patch(activeId, { c });
  ui.setColour(c);
}

// ---- Highlighting selected text ----

// One set of line boxes per page, in PDF units.
function selectedPages() {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0), pages = [];
  for (const layer of container.querySelectorAll('.textLayer')) {
    if (!range.intersectsNode(layer)) continue;
    const { viewport, id: pg } = viewer.getPageView(layer.closest('.page').dataset.pageNumber - 1);
    const origin = layer.getBoundingClientRect(), lines = [];
    let text = '';
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!range.intersectsNode(node)) continue;
      const part = document.createRange();
      part.setStart(node, node === range.startContainer ? range.startOffset : 0);
      part.setEnd(node, node === range.endContainer ? range.endOffset : node.data.length);
      if (!part.toString().trim()) continue;
      text += part + ' ';
      for (const b of part.getClientRects()) {
        const line = lines.at(-1), height = b.bottom - b.top;
        if (line && Math.abs(line.top - b.top) < height / 2 && Math.abs(line.bottom - b.bottom) < height / 2 && b.left - line.right < height * 2 && b.right > line.left) {
          line.left = Math.min(line.left, b.left);
          line.right = Math.max(line.right, b.right);
        } else lines.push({ left: b.left, top: b.top, right: b.right, bottom: b.bottom });
      }
    }
    if (!lines.length) continue;
    const r = lines.map(b => {
      const [ax, ay] = viewport.convertToPdfPoint(b.left - origin.left, b.top - origin.top);
      const [bx, by] = viewport.convertToPdfPoint(b.right - origin.left, b.bottom - origin.top);
      return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)].map(round);
    });
    pages.push({ k: 'h', pg, r, t: text.replace(/\s+/g, ' ').trim().slice(0, 200) });
  }
  return pages;
}

// Highlights that the selected lines cover. Neighbouring lines overlap slightly, so a sliver does not count.
function touched(pages) {
  const covers = (a, b) => {
    const slack = 0.3 * Math.min(a[2] - a[0], a[3] - a[1], b[2] - b[0], b[3] - b[1]);
    return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > slack && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > slack;
  };
  return [...marks.values()].filter(m => m.k === 'h' && pages.some(p => p.pg === m.pg && p.r.some(a => m.r.some(b => covers(a, b))))).map(m => m.id);
}

function highlight(withNote) {
  if (!withNote && ui.editing()) return remove([activeId]);
  const pages = selectedPages();
  if (!pages.length) {
    if (withNote && marks.has(activeId)) return edit(activeId);
    return ui.toast('Select some text first.');
  }
  const old = touched(pages);
  if (old.length) return withNote ? edit(old[0]) : remove(old);
  getSelection().removeAllRanges();
  ui.close();
  const ids = pages.map(add);
  if (withNote) edit(ids.at(-1));
}

// The newest highlight under the pointer.
function under(e) {
  const page = e.target.closest?.('.page');
  if (!page) return;
  const pg = +page.dataset.pageNumber, { left, top } = page.getBoundingClientRect(), { viewport } = viewer.getPageView(pg - 1);
  const x = e.clientX - left, y = e.clientY - top;
  return [...marks.values()].reverse().find(m => m.k === 'h' && m.pg === pg
    && boxes(m, viewport).some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom));
}

ui.hover(e => {
  const mark = marks.get(e.target.closest?.('.pin')?.dataset.id) ?? under(e);
  return mark?.n && { rect: markRect(mark.id), text: mark.n };
});

document.addEventListener('mousedown', e => { if (e.target !== ui.host) ui.close(); }, true);

container.addEventListener('mouseup', e => {
  if (tool !== 'select' || e.target.closest('.marks [data-id]')) return;
  setTimeout(() => {
    const pages = selectedPages();
    if (pages.length) {
      const ids = touched(pages);
      return ui.actions(getSelection().getRangeAt(0).getBoundingClientRect(), {
        highlight: () => highlight(false), note: () => highlight(true), unhighlight: ids.length ? () => remove(ids) : null });
    }
    const hit = under(e);
    if (hit) edit(hit.id);
  });
});

// ---- Text, note and draw tools ----

function setTool(name) {
  tool = container.dataset.tool = name;
  for (const b of document.querySelectorAll('header [data-tool]')) b.ariaPressed = String(b.dataset.tool === name);
}

container.addEventListener('click', e => {
  const page = e.target.closest('.page');
  if (!page || !['text', 'note'].includes(tool) || e.target.closest('[data-id]')) return;
  const pg = +page.dataset.pageNumber, { left, top } = page.getBoundingClientRect();
  const [x, y] = viewer.getPageView(pg - 1).viewport.convertToPdfPoint(e.clientX - left, e.clientY - top).map(round);
  const id = add({ k: tool[0], pg, x, y });
  setTool('select');
  edit(id);
});

let lastStroke = { id: null, at: 0 };
container.addEventListener('pointerdown', e => {
  const page = e.target.closest('.page');
  if (tool !== 'draw' || !page || e.button) return;
  e.preventDefault();
  const pg = +page.dataset.pageNumber, { viewport } = viewer.getPageView(pg - 1);
  const stroke = [];
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('stroke', INK_COLOURS[0]);
  path.setAttribute('stroke-width', 2 * viewport.scale);
  page.querySelector('.marks svg')?.append(path);
  const move = m => {
    const { left, top } = page.getBoundingClientRect();
    const [x, y] = viewport.convertToPdfPoint(m.clientX - left, m.clientY - top).map(round);
    // Points closer than 1.5 units add size without visible detail.
    if (stroke.length && Math.hypot(x - stroke.at(-2), y - stroke.at(-1)) < 1.5) return;
    stroke.push(x, y);
    path.setAttribute('d', strokePath(stroke, viewport));
  };
  move(e);
  container.setPointerCapture(e.pointerId);
  container.addEventListener('pointermove', move);
  container.addEventListener('lostpointercapture', () => {
    container.removeEventListener('pointermove', move);
    // Quick strokes join into one mark, so handwriting does not use up the 512 sync entries.
    const last = marks.get(lastStroke.id);
    if (last?.pg === pg && Date.now() - lastStroke.at < 2000 && JSON.stringify(last.i).length < 5000) patch(last.id, { i: [...last.i, stroke] });
    else lastStroke.id = add({ k: 'i', pg, i: [stroke] });
    lastStroke.at = Date.now();
  }, { once: true });
});

// ---- Opening, importing, exporting ----

async function loadMarks() {
  const all = await store.all();
  marks = new Map([...all].filter(([, m]) => m.u === 'pdf:' + fileId));
  if (!viewer.pagesCount) return;
  paintAll();
  const { goto } = await chrome.storage.local.get('goto');
  if (!marks.has(goto)) return;
  await chrome.storage.local.remove('goto');
  activeId = goto;
  viewer.scrollPageIntoView({ pageNumber: marks.get(goto).pg });
}

async function importFile(file) {
  if (!file) return;
  try {
    location.search = '?id=' + await files.add(file);
  } catch (error) {
    console.error(error);
    ui.toast('Could not import this file.');
  }
}

async function start() {
  await loadMarks();
  record = fileId && await files.get(fileId);
  if (!record) {
    const name = [...marks.values()][0]?.T;
    $('message').textContent = name
      ? `“${name}” is not on this computer yet. Import the same file to see your ${marks.size} saved marks.`
      : 'Import a PDF, or drop one here.';
    return;
  }
  document.title = $('name').textContent = record.name;
  try {
    const pdf = await pdfjsLib.getDocument({
      data: await record.blob.arrayBuffer(),
      cMapUrl: 'vendor/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/standard_fonts/',
      wasmUrl: 'vendor/wasm/', iccUrl: 'vendor/iccs/',
    }).promise;
    eventBus.on('pagesinit', () => { viewer.currentScaleValue = 'auto'; loadMarks(); });
    eventBus.on('pagerendered', e => paint(e.pageNumber));
    viewer.setDocument(pdf);
    linkService.setDocument(pdf, null);
    $('tools').hidden = false;
    setTool('select');
  } catch (error) {
    console.error(error);
    $('message').textContent = error.name === 'PasswordException'
      ? 'Password-protected PDFs are not supported.' : 'This file could not be opened as a PDF.';
  }
}

$('import').onclick = () => $('file').click();
$('file').onchange = e => importFile(e.target.files[0]);
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); importFile(e.dataTransfer.files[0]); });
$('in').onclick = () => viewer.increaseScale();
$('out').onclick = () => viewer.decreaseScale();
document.querySelectorAll('header [data-tool]').forEach(b => { b.onclick = () => setTool(b.dataset.tool); });

$('export').onclick = async () => {
  try {
    const bytes = await exportPdf(await record.blob.arrayBuffer(), marks.values());
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    Object.assign(document.createElement('a'), { href: url, download: record.name.replace(/\.pdf$/i, '') + ' (marked).pdf' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    console.error(error);
    ui.toast('Could not export this PDF. It may be encrypted or damaged.');
  }
};

const self = await chrome.tabs.getCurrent();
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id !== self.id) return;
  if (command === 'highlight') highlight(false);
  if (command === 'note') highlight(true);
  if (command === 'colour') cycleColour();
});

store.onChange(loadMarks);
start();
