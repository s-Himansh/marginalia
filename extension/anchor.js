// Finds a saved quote in a page again. Offsets ignore whitespace, so reflowed HTML still matches.
const anchor = (() => {
  const strip = s => s.replace(/\s+/g, '');
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'SVG']);
  const HEAD = 200, TAIL = 60, CONTEXT = 32;

  function index() {
    const nodes = [], parts = [];
    let length = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, n =>
      n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT
        : SKIP.has(n.nodeName.toUpperCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
    while (walker.nextNode()) {
      const text = strip(walker.currentNode.data);
      if (!text) continue;
      nodes.push({ node: walker.currentNode, start: length });
      parts.push(text);
      length += text.length;
    }
    return { nodes, text: parts.join('') };
  }

  // Turns a selected range into the part of a mark that finds it again.
  function describe(range) {
    const { nodes, text } = index();
    let start = -1, end = -1, raw = '';
    for (const { node, start: base } of nodes) {
      if (!range.intersectsNode(node)) continue;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.data.length;
      if (start < 0) start = base + strip(node.data.slice(0, from)).length;
      end = base + strip(node.data.slice(0, to)).length;
      raw += node.data.slice(from, to);
    }
    if (end <= start) return null;
    const quote = raw.replace(/\s+/g, ' ').trim();
    return {
      t: quote.slice(0, HEAD),
      ...(quote.length > HEAD && { e: quote.slice(-TAIL), l: end - start }),
      p: text.slice(Math.max(0, start - CONTEXT), start),
      s: text.slice(end, end + CONTEXT),
      o: start,
    };
  }

  const shared = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
  const reverse = s => [...s].reverse().join('');

  function point({ nodes }, offset) {
    let lo = 0, hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (nodes[mid].start <= offset) lo = mid; else hi = mid - 1;
    }
    const { node, start } = nodes[lo];
    let left = offset - start;
    for (let i = 0; i < node.data.length; i++) if (/\S/.test(node.data[i]) && left-- === 0) return [node, i];
  }

  function locate(idx, mark) {
    const head = strip(mark.t), tail = mark.e && strip(mark.e);
    if (!head) return null;
    let best = null;
    for (let at = idx.text.indexOf(head); at >= 0; at = idx.text.indexOf(head, at + 1)) {
      let end = at + head.length;
      if (tail) {
        const expected = at + mark.l - tail.length;
        const after = idx.text.indexOf(tail, Math.max(end - tail.length, expected));
        const before = idx.text.lastIndexOf(tail, expected);
        const hits = [after, before].filter(i => i >= at).sort((a, b) => Math.abs(a - expected) - Math.abs(b - expected));
        if (!hits.length) continue;
        end = hits[0] + tail.length;
      }
      const context = shared(reverse(mark.p), reverse(idx.text.slice(Math.max(0, at - CONTEXT), at)))
        + shared(mark.s, idx.text.slice(end, end + CONTEXT));
      const distance = Math.abs(at - mark.o);
      if (!best || context > best.context || (context === best.context && distance < best.distance))
        best = { at, end, context, distance };
    }
    if (!best) return null;
    const range = document.createRange();
    range.setStart(...point(idx, best.at));
    const [node, i] = point(idx, best.end - 1);
    range.setEnd(node, i + 1);
    return { range, exact: best.context === mark.p.length + mark.s.length };
  }

  return { index, describe, locate };
})();
