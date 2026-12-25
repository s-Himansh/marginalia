let marks = new Map(); // id -> mark, for this page
let ranges = new Map(); // id -> live Range
let unsure = new Set(); // ids whose surrounding text differs: a better match may still load
let activeId = null; // the last made or clicked highlight
let pageUrl = '';
let timer = null, cost = 0;

// Tracking parameters and plain #fragments do not change which page this is.
function currentUrl() {
  const url = new URL(location.href);
  for (const name of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/.test(name)) url.searchParams.delete(name);
  if (!/^#!?\//.test(url.hash)) url.hash = '';
  return url.href;
}

async function load() {
  const url = pageUrl = currentUrl();
  const all = await store.all();
  if (url !== pageUrl) return;
  marks = new Map([...all].filter(([, m]) => m.u === url));
  for (const id of ranges.keys()) if (!marks.has(id)) ranges.delete(id);
  render();
}

const settled = id => {
  const range = ranges.get(id);
  return range && !range.collapsed && range.startContainer.isConnected && !unsure.has(id);
};

function render() {
  const began = performance.now();
  const missing = [...marks.values()].filter(m => !settled(m.id));
  if (missing.length) {
    const index = anchor.index();
    for (const mark of missing) {
      const found = anchor.locate(index, mark);
      if (found) ranges.set(mark.id, found.range); else ranges.delete(mark.id);
      if (found && !found.exact) unsure.add(mark.id); else unsure.delete(mark.id);
    }
  }
  const groups = { note: [] };
  HIGHLIGHT_COLOURS.forEach((_, i) => { groups[i] = []; });
  for (const [id, range] of ranges) {
    const mark = marks.get(id);
    groups[mark.c ?? 0].push(range);
    if (mark.n) groups.note.push(range);
  }
  for (const [name, list] of Object.entries(groups)) {
    if (list.length) CSS.highlights.set('marginalia-' + name, new Highlight(...list));
    else CSS.highlights.delete('marginalia-' + name);
  }
  cost = performance.now() - began;
  if (marks.size) reveal();
}

// The side panel asks for a mark by writing its id to storage.
async function reveal() {
  const { goto } = await chrome.storage.local.get('goto');
  const range = ranges.get(goto);
  if (!range) return;
  await chrome.storage.local.remove('goto');
  activeId = goto;
  const { top } = range.getBoundingClientRect();
  scrollBy({ top: top - innerHeight / 3, behavior: 'smooth' });
}

// Pages change after loading: put highlights back, and notice in-page navigation.
new MutationObserver(() => {
  timer ??= setTimeout(() => {
    timer = null;
    if (!chrome.runtime?.id) return; // the extension was updated; this copy is dead
    if (currentUrl() !== pageUrl) { ui.close(); load(); }
    else if ([...marks.keys()].some(id => !settled(id))) render();
  }, Math.max(500, cost * 20));
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

function selectedRange() {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed || !selection.toString().trim()) return null;
  const range = selection.getRangeAt(0);
  const el = range.commonAncestorContainer;
  if ((el.nodeType === 1 ? el : el.parentElement)?.isContentEditable) return null;
  return range;
}

// Highlights that the selected text touches.
function touched(range) {
  return [...ranges].filter(([, r]) => range.compareBoundaryPoints(Range.START_TO_END, r) > 0
    && range.compareBoundaryPoints(Range.END_TO_START, r) < 0).map(([id]) => id);
}

function unhighlight(ids) {
  const gone = ids.map(id => marks.get(id)).filter(Boolean);
  ui.close();
  for (const id of ids) { marks.delete(id); ranges.delete(id); }
  if (ids.includes(activeId)) activeId = null;
  render();
  if (gone.length) ui.remove(gone);
}

function highlight(withNote) {
  if (!withNote && ui.editing()) return unhighlight([activeId]);
  const range = selectedRange();
  if (!range) {
    if (withNote && ranges.has(activeId)) return edit(activeId);
    return ui.toast('Select some text first.');
  }
  const ids = touched(range);
  if (ids.length) return withNote ? edit(ids[0]) : unhighlight(ids);
  const found = anchor.describe(range);
  if (!found) return ui.toast('This text cannot be highlighted.');
  const mark = { id: crypto.randomUUID().slice(0, 8), k: 'h', u: currentUrl(), T: document.title.slice(0, 80), ...found };
  activeId = mark.id;
  marks.set(mark.id, mark);
  ranges.set(mark.id, range.cloneRange());
  getSelection().removeAllRanges();
  ui.close();
  render();
  ui.saving(store.save(mark));
  if (withNote) edit(mark.id);
}

function edit(id) {
  activeId = id;
  ui.editor(ranges.get(id).getBoundingClientRect(), marks.get(id), {
    save: n => patch(id, { n }),
    colour: c => patch(id, { c }),
    remove: () => unhighlight([id]),
  });
}

function patch(id, change) {
  if (!marks.has(id)) return;
  marks.set(id, { ...marks.get(id), ...change });
  render();
  ui.saving(store.update(id, change));
}

function cycleColour() {
  const mark = marks.get(activeId);
  if (!mark) return ui.toast('Click a highlight first, then change its colour.');
  const c = ((mark.c ?? 0) + 1) % HIGHLIGHT_COLOURS.length;
  patch(activeId, { c });
  ui.setColour(c);
}

chrome.runtime.onMessage.addListener(command => {
  if (command === 'highlight') highlight(false);
  if (command === 'note') highlight(true);
  if (command === 'colour') cycleColour();
});

// The newest highlight under the pointer, as [id, range].
function under(e) {
  return [...ranges].reverse().find(([, r]) => [...r.getClientRects()].some(b =>
    e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom));
}

ui.hover(e => {
  const [id, range] = under(e) ?? [], text = marks.get(id)?.n;
  return text && { rect: range.getBoundingClientRect(), text };
});

document.addEventListener('mousedown', e => { if (e.target !== ui.host) ui.close(); }, true);
document.addEventListener('mouseup', e => {
  if (e.target === ui.host) return;
  setTimeout(() => { // the selection settles after mouseup
    const range = selectedRange();
    if (range) {
      const ids = touched(range);
      return ui.actions(range.getBoundingClientRect(), {
        highlight: () => highlight(false), note: () => highlight(true), unhighlight: ids.length ? () => unhighlight(ids) : null });
    }
    const hit = under(e);
    if (hit && !e.target.closest?.('a, button, input, textarea')) edit(hit[0]);
  });
}, true);

store.onChange(load);
load();
