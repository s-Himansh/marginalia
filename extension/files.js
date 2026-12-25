// PDF files stay on this computer, in IndexedDB, keyed by their SHA-256.
const files = (() => {
  const db = new Promise((resolve, reject) => {
    const open = indexedDB.open('marginalia', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pdfs', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const run = async (mode, fn) => {
    const tx = (await db).transaction('pdfs', mode);
    const request = fn(tx.objectStore('pdfs'));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: id => run('readonly', s => s.get(id)),
    all: () => run('readonly', s => s.getAll()),
    remove: id => run('readwrite', s => s.delete(id)),
    async add(file) {
      const bytes = await file.arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const id = [...hash.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
      await run('readwrite', s => s.put({ id, name: file.name, blob: new Blob([bytes], { type: 'application/pdf' }) }));
      return id;
    },
  };
})();
