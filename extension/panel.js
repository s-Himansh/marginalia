const el = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const viewerUrl = id => chrome.runtime.getURL('viewer.html') + (id ? '?id=' + id : '');
const tabUrl = u => u.startsWith('pdf:') ? viewerUrl(u.slice(4)) : u;

async function go(mark) {
  await chrome.storage.local.set({ goto: mark.id });
  chrome.tabs.create({ url: tabUrl(mark.u) });
}

function removeButton(label, onClick) {
  const button = el('button', '', '✕');
  button.ariaLabel = button.title = label;
  button.onclick = onClick;
  return button;
}

async function render() {
  const [marks, pdfs, used] = await Promise.all([store.all(), files.all(), chrome.storage.sync.getBytesInUse(null)]);
  const groups = new Map(pdfs.map(p => ['pdf:' + p.id, { title: p.name, marks: [] }]));
  for (const mark of [...marks.values()].sort((a, b) => b.d - a.d)) {
    if (!groups.has(mark.u)) groups.set(mark.u, { title: mark.T || mark.u, marks: [] });
    groups.get(mark.u).marks.push(mark);
  }
  document.getElementById('usage').textContent = `Sync space used: ${Math.ceil(used / chrome.storage.sync.QUOTA_BYTES * 100)}%`;

  const sections = [...groups].map(([u, group]) => {
    const section = el('section', ''), head = el('div', 'row');
    const title = el('button', 'title', group.title);
    title.onclick = () => chrome.tabs.create({ url: tabUrl(u) });
    head.append(title, removeButton(`Delete everything for ${group.title}`, async () => {
      if (!confirm(`Delete “${group.title}” and its ${group.marks.length} marks from all your computers?`)) return;
      await ui.saving(store.remove(group.marks.map(m => m.id)));
      if (u.startsWith('pdf:')) await files.remove(u.slice(4));
      render();
    }));
    section.append(head);
    for (const mark of group.marks) {
      const row = el('div', 'row'), open = el('button', '');
      const quote = el('span', 'quote', mark.t ? mark.t + (mark.e ? '…' : '') : { t: 'Text', n: 'Note', i: 'Drawing' }[mark.k]);
      quote.style.borderColor = ('hn'.includes(mark.k) ? HIGHLIGHT_COLOURS : INK_COLOURS)[mark.c ?? 0];
      open.append(quote);
      if (mark.n) open.append(el('span', 'note', mark.n));
      if (mark.unsynced) open.append(el('span', 'unsynced', 'Not synced'));
      open.onclick = () => go(mark);
      row.append(open, removeButton('Delete this mark', () => ui.remove([mark])));
      section.append(row);
    }
    return section;
  });
  document.getElementById('list').replaceChildren(...(sections.length ? sections
    : [el('p', 'empty', 'Nothing saved yet. Select text on any page to highlight it.')]));
}

document.getElementById('import').onclick = () => chrome.tabs.create({ url: viewerUrl() });
store.onChange(render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
render();
store.flush();
