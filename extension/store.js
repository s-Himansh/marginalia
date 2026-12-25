// Marks live in chrome.storage.sync, one entry each. A mark that sync refuses goes to storage.local until it fits.
// Mark: u url or "pdf:<hash>", T title, k kind (h highlight, t text, n note, i ink), c colour index, n note, d modified time.
const store = (() => {
  const key = id => 'm:' + id;
  let queue = Promise.resolve();
  const serial = fn => (queue = queue.catch(() => {}).then(fn));

  async function all() {
    const [synced, local] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get(null)]);
    const marks = new Map();
    for (const [area, items] of [['sync', synced], ['local', local]])
      for (const [k, v] of Object.entries(items)) {
        if (!k.startsWith('m:')) continue;
        const id = k.slice(2);
        if (!marks.has(id) || v.d > marks.get(id).d) marks.set(id, { ...v, id, unsynced: area === 'local' });
      }
    return marks;
  }

  // Resolves to true if synced, false if kept on this computer only.
  async function write({ id, unsynced, ...value }) {
    try {
      await chrome.storage.sync.set({ [key(id)]: value });
    } catch {
      await chrome.storage.local.set({ [key(id)]: value });
      return false;
    }
    await chrome.storage.local.remove(key(id));
    return true;
  }

  return {
    all,
    save: mark => serial(() => write({ ...mark, d: Date.now() })),
    // A mark deleted elsewhere stays deleted.
    update: (id, patch) => serial(async () => {
      const mark = (await all()).get(id);
      return mark ? write({ ...mark, ...patch, d: Date.now() }) : true;
    }),
    remove: ids => serial(async () => {
      const keys = [ids].flat().map(key);
      await chrome.storage.sync.remove(keys);
      await chrome.storage.local.remove(keys);
    }),
    flush: () => serial(async () => {
      for (const mark of (await all()).values()) if (mark.unsynced && !(await write(mark))) break;
    }),
    // Waits for our own queued writes, so a reload never brings back an older version of a mark.
    onChange: fn => chrome.storage.onChanged.addListener(changes => {
      if (Object.keys(changes).some(k => k.startsWith('m:') || k === 'goto')) serial(() => {}).then(fn);
    }),
  };
})();
