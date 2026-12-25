// The floating bubble shared by websites, the PDF viewer and the panel. A shadow root keeps page styles out.
const HIGHLIGHT_COLOURS = ['#ffe45c', '#a6ec9b', '#9fd3ff', '#ffb3d1', '#ffc078'];
const INK_COLOURS = ['#111111', '#c81e1e', '#1d4ed8', '#15803d', '#b45309'];
const HIGHLIGHT_NAMES = ['Yellow', 'Green', 'Blue', 'Pink', 'Orange'];
const INK_NAMES = ['Black', 'Red', 'Blue', 'Green', 'Brown'];

const ui = (() => {
  const host = document.createElement('marginalia-ui');
  host.style.cssText = 'all:initial;position:fixed;left:0;top:0;z-index:2147483647';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { color-scheme: light }
    .bubble, .toast { position: fixed; box-sizing: border-box; background: #fffdf8; color: #23201c; border: 1px solid #cfc8b8;
      border-radius: 10px; box-shadow: 0 6px 24px #00000040, 0 1px 3px #00000030; font: 13px/1.4 system-ui, sans-serif }
    .tip { position: fixed; box-sizing: border-box; pointer-events: none; max-width: min(320px, calc(100vw - 16px)); max-height: 240px; overflow: hidden;
      padding: 7px 11px; background: #fffdf8; color: #23201c; border: 1px solid #cfc8b8; border-radius: 8px; box-shadow: 0 4px 16px #00000038;
      font: 13px/1.45 system-ui, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere }
    .bubble { padding: 4px; max-width: calc(100vw - 16px); animation: show .12s ease-out }
    @keyframes show { from { opacity: 0; transform: translateY(4px) } }
    @media (prefers-reduced-motion: reduce) { .bubble { animation: none } }
    .row { display: flex; align-items: center; gap: 2px }
    .space { flex: 1; min-width: 12px }
    button { all: unset; box-sizing: border-box; cursor: pointer; padding: 6px 10px; border-radius: 7px; font: inherit; font-weight: 500; white-space: nowrap }
    button:hover { background: #0000000f }
    button:focus-visible { outline: 2px solid #1d4ed8; outline-offset: -2px }
    .danger { color: #a3260b }
    .danger:hover { background: #a3260b14 }
    kbd { font: inherit; font-weight: 400; color: #766f62; margin-left: 6px }
    .dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; border: 1px solid #0003; margin-right: 6px; vertical-align: -1px }
    .swatch { padding: 5px; border-radius: 50% }
    .swatch .dot { display: block; width: 16px; height: 16px; margin: 0 }
    .swatch[aria-checked=true] .dot { box-shadow: 0 0 0 2px #fffdf8, 0 0 0 4px #23201c }
    textarea { all: unset; display: block; box-sizing: border-box; width: 300px; max-width: 100%; min-height: 62px; max-height: 220px;
      field-sizing: content; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; padding: 8px 10px; font: 14px/1.45 system-ui, sans-serif; cursor: text }
    textarea::placeholder { color: #766f62 }
    .editor .row { border-top: 1px solid #e6e0d2; padding-top: 4px; margin-top: 2px }
    .toast { left: 50%; bottom: 24px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 5px 6px 5px 14px; min-height: 40px; max-width: 80vw }
    .toast button { color: #1d4ed8 }
    [hidden] { display: none }
  </style><div class="bubble" role="dialog" aria-label="Marginalia" hidden></div><div class="toast" role="status" hidden></div><div class="tip" role="tooltip" hidden></div>`;
  const [bubble, toast, tip] = root.querySelectorAll('div');
  let onClose = null, toastTimer, editing = false;

  // Stops site shortcuts from firing while a note is typed.
  for (const type of ['keydown', 'keyup', 'keypress'])
    host.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') close(); });

  function node(tag, className, ...children) {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...children);
    return el;
  }

  function button(label, onClick, { command, className = '', dot } = {}) {
    const el = node('button', className, label);
    if (dot) {
      const spot = node('span', 'dot');
      spot.style.background = dot;
      el.prepend(spot);
    }
    if (command) {
      const hint = node('kbd', '');
      hint.dataset.command = command;
      el.append(hint);
    }
    el.addEventListener('mousedown', e => e.preventDefault()); // keeps the text selected
    el.addEventListener('click', onClick);
    return el;
  }

  // Shows the keys Chrome really assigned: they can be changed, or missing if another extension took them.
  async function showKeys() {
    const keys = await chrome.runtime.sendMessage('keys').catch(() => null);
    for (const hint of bubble.querySelectorAll('kbd')) hint.textContent = keys?.[hint.dataset.command] ?? '';
  }

  function place(rect, above, el = bubble) {
    const { offsetWidth: width, offsetHeight: height } = el;
    const over = rect.top - height - 8, under = rect.bottom + 8;
    const top = above ? (over >= 8 ? over : under) : (under + height < innerHeight ? under : over);
    el.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + 'px';
  }

  async function open(rect, className, children, above) {
    close();
    hideTip();
    if (!host.isConnected) document.documentElement.append(host);
    bubble.className = 'bubble ' + className;
    bubble.replaceChildren(...children);
    bubble.hidden = false;
    place(rect, above);
    await showKeys();
    if (!bubble.hidden && bubble.contains(children[0])) place(rect, above); // the hints made it wider
  }

  function close() {
    if (bubble.hidden) return;
    bubble.hidden = true;
    editing = false;
    const fn = onClose;
    onClose = null;
    fn?.();
  }

  function hideTip() { tip.hidden = true; }

  // Calls find(event) at most once a frame; it returns the note under the pointer as { rect, text }, or nothing.
  function hover(find) {
    let frame = 0;
    document.addEventListener('mousemove', e => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const note = bubble.hidden && !e.buttons && e.target !== host && find(e);
        if (!note) return hideTip();
        if (!host.isConnected) document.documentElement.append(host);
        tip.textContent = note.text;
        tip.hidden = false;
        place(note.rect, true, tip);
      });
    }, { passive: true });
    document.addEventListener('mouseleave', hideTip);
    document.addEventListener('scroll', hideTip, { capture: true, passive: true });
  }

  function setColour(c) {
    root.querySelectorAll('.swatch').forEach((el, i) => { el.ariaChecked = String(i === c); });
  }

  // Runs a store write and tells the user when it did not reach sync. Resolves to false if nothing was saved.
  async function saving(promise) {
    try {
      if ((await promise) === false) showToast('Saved on this computer only. Chrome sync is full or busy.');
      return true;
    } catch (error) {
      console.error('Marginalia:', error);
      showToast('Not saved. Reload the page and try again.');
      return false;
    }
  }

  function showToast(text, action) {
    if (!host.isConnected) document.documentElement.append(host);
    toast.replaceChildren(node('span', '', text), action ? button(action.label, () => { toast.hidden = true; action.run(); }) : node('span', ''));
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, action ? 8000 : 4000);
  }

  return {
    host,
    close,
    saving,
    hover,
    setColour,
    toast: showToast,
    editing: () => editing,
    // unhighlight is given when the selection touches an existing highlight, and replaces Highlight.
    actions: (rect, { highlight, note, unhighlight }) => open(rect, 'row', unhighlight
      ? [button('Unhighlight', unhighlight, { command: 'highlight', className: 'danger' })]
      : [button('Highlight', highlight, { command: 'highlight', dot: HIGHLIGHT_COLOURS[0] }), button('Add note', note, { command: 'note' })], true),
    // save(text) runs shortly after typing stops, and again on close if anything is unsaved.
    editor(rect, mark, { save, colour, remove, closed }) {
      const area = document.createElement('textarea');
      area.value = mark.n ?? '';
      area.placeholder = area.ariaLabel = mark.k === 't' ? 'Text on the page' : 'Add a note…';
      let timer = null;
      const commit = () => { if (timer !== null) { clearTimeout(timer); timer = null; save(area.value); } };
      area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(commit, 600); });
      addEventListener('pagehide', commit);

      const paper = 'hn'.includes(mark.k);
      const swatches = node('div', 'row', ...(paper ? HIGHLIGHT_COLOURS : INK_COLOURS).map((dot, i) => {
        const el = button('', () => { colour(i); setColour(i); }, { className: 'swatch', dot });
        el.role = 'radio';
        el.ariaLabel = el.title = (paper ? HIGHLIGHT_NAMES : INK_NAMES)[i];
        return el;
      }));
      swatches.role = 'radiogroup';
      swatches.ariaLabel = 'Colour';
      swatches.style.cssText = 'border:0;padding:0;margin:0';

      open(rect, 'editor', [...(mark.k === 'i' ? [] : [area]), node('div', 'row', swatches, node('span', 'space'),
        button(mark.k === 'h' ? 'Unhighlight' : 'Delete', () => { commit(); onClose = null; close(); removeEventListener('pagehide', commit); remove(); },
          { command: 'highlight', className: 'danger' }),
        button('Done', close))]);
      onClose = () => {
        removeEventListener('pagehide', commit);
        commit();
        closed?.(area.value);
      };
      editing = true;
      setColour(mark.c ?? 0);
      if (area.isConnected) area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
    },
    // Deletes marks and offers to put them back, notes included.
    async remove(marks) {
      if (!await saving(store.remove(marks.map(m => m.id)))) return;
      const what = marks.length > 1 ? `${marks.length} highlights removed` : marks[0].k === 'h' ? 'Highlight removed' : 'Removed';
      showToast(what, { label: 'Undo', run: () => marks.forEach(m => saving(store.save(m))) });
    },
  };
})();
