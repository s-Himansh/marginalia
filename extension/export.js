// Draws the marks into a copy of the PDF. All mark coordinates are already in PDF page units.
const LINE = 1.2, TEXT_SIZE = 12;

async function textImage(text, colour) {
  const scale = 4, lines = text.split('\n');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${TEXT_SIZE * scale}px Helvetica, Arial, sans-serif`;
  ctx.font = font;
  canvas.width = Math.ceil(Math.max(1, ...lines.map(l => ctx.measureText(l).width)));
  canvas.height = Math.ceil(lines.length * TEXT_SIZE * LINE * scale);
  ctx.font = font; // resizing resets it
  ctx.fillStyle = colour;
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, 0, (i + 0.5) * TEXT_SIZE * LINE * scale));
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  return { png: await blob.arrayBuffer(), width: canvas.width / scale, height: canvas.height / scale };
}

export async function exportPdf(bytes, marks) {
  const { PDFDocument, PDFHexString, BlendMode, LineCapStyle, rgb, degrees } = PDFLib;
  const doc = await PDFDocument.load(bytes);
  const colour = hex => rgb(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));

  for (const mark of marks) {
    const page = doc.getPage(mark.pg - 1);
    const c = mark.c ?? 0;
    const noteAt = (x, y) => page.node.addAnnot(doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Text', Name: 'Comment', Rect: [x, y - 20, x + 20, y], F: 28,
      C: [1, 3, 5].map(i => parseInt(HIGHLIGHT_COLOURS[c].slice(i, i + 2), 16) / 255),
      Contents: PDFHexString.fromText(mark.n),
    })));

    if (mark.k === 'h') {
      for (const [x1, y1, x2, y2] of mark.r)
        page.drawRectangle({ x: x1, y: y1, width: x2 - x1, height: y2 - y1, color: colour(HIGHLIGHT_COLOURS[c]), blendMode: BlendMode.Multiply });
      if (mark.n) noteAt(mark.r[0][2], mark.r[0][3]);
    } else if (mark.k === 'n') {
      if (mark.n) noteAt(mark.x, mark.y);
    } else if (mark.k === 'i') {
      for (const s of mark.i)
        for (let i = 0; i + 3 < s.length; i += 2)
          page.drawLine({ start: { x: s[i], y: s[i + 1] }, end: { x: s[i + 2], y: s[i + 3] }, thickness: 2, color: colour(INK_COLOURS[c]), lineCap: LineCapStyle.Round });
    } else if (mark.k === 't' && mark.n) {
      // An image, so every script exports correctly; the built-in PDF fonts only cover Latin.
      const { png, width, height } = await textImage(mark.n, INK_COLOURS[c]);
      // The mark is the top-left corner as displayed; PDF images are placed by their bottom-left.
      const turn = page.getRotation().angle, a = turn * Math.PI / 180;
      page.drawImage(await doc.embedPng(png), {
        x: mark.x + height * Math.sin(a), y: mark.y - height * Math.cos(a), width, height, rotate: degrees(turn),
      });
    }
  }
  return doc.save();
}
