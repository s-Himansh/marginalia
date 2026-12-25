// PDF import, marking and export.
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { shots, temp, context, base, errors, saved, until, step } from './setup.mjs';

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (const turn of [0, 90]) {
  const page = doc.addPage([400, 500]);
  page.setRotation(degrees(turn));
  page.drawText('Hello highlight world', { x: 50, y: 400, size: 20, font });
  page.drawText('Second line of text', { x: 50, y: 370, size: 20, font });
}
const pdfPath = path.join(temp, 'sample.pdf');
writeFileSync(pdfPath, await doc.save());

test('PDFs', async t => {
  t.after(() => context.close());
  const pdf = await context.newPage();
  await pdf.goto(base + 'viewer.html');
  await pdf.setInputFiles('#file', pdfPath);
  await pdf.waitForSelector('.page[data-page-number="1"] .textLayer span');
  await pdf.waitForSelector('.page[data-page-number="1"] .marks');
  const marksOf = async () => (await saved()).filter(m => m.u.startsWith('pdf:'));
  const first = pdf.locator('.page[data-page-number="1"]');
  const line = await first.locator('.textLayer span', { hasText: 'Hello' }).boundingBox();
  await pdf.mouse.move(line.x + 2, line.y + line.height / 2);
  await pdf.mouse.down();
  await pdf.mouse.move(line.x + line.width - 1, line.y + line.height / 2, { steps: 5 });
  await pdf.mouse.up();
  await pdf.getByRole('button', { name: /^Highlight/ }).click();
  await until('pdf highlight', async () => (await marksOf()).length === 1);
  const [mark] = await marksOf();
  assert.match(mark.t, /highlight/);
  assert.ok(Math.abs(mark.r[0][0] - 50) < 15 && mark.r[0][1] > 385 && mark.r[0][3] < 430, 'box is over the text: ' + mark.r);
  step('PDF text can be highlighted, at the right place');

  await pdf.mouse.click(line.x + 20, line.y + line.height / 2);
  await pdf.getByRole('radio', { name: 'Blue' }).click();
  await until('swatch colour', async () => (await marksOf())[0].c === 2);
  await pdf.screenshot({ path: path.join(shots, 'pdf-editor.png') });
  await pdf.getByRole('radio', { name: 'Yellow' }).click();
  await pdf.getByRole('button', { name: /^Unhighlight/ }).click();
  await until('pdf unhighlight', async () => (await marksOf()).length === 0);
  await pdf.getByRole('button', { name: 'Undo' }).click();
  await until('pdf undo', async () => (await marksOf()).length === 1);
  step('PDF highlights can be recoloured, removed and restored');

  const at = await first.boundingBox();
  await pdf.getByRole('button', { name: 'Text', exact: true }).click();
  await pdf.mouse.click(at.x + 100, at.y + 350);
  await pdf.locator('textarea').fill('Typed नमस्ते');
  await pdf.getByRole('button', { name: 'Done' }).click();
  await pdf.getByRole('button', { name: 'Note', exact: true }).click();
  await pdf.mouse.click(at.x + 300, at.y + 300);
  await pdf.locator('textarea').fill('Pinned');
  await pdf.getByRole('button', { name: 'Done' }).click();
  await pdf.getByRole('button', { name: 'Draw' }).click();
  for (const dy of [0, 40]) {
    await pdf.mouse.move(at.x + 100, at.y + 420 + dy);
    await pdf.mouse.down();
    await pdf.mouse.move(at.x + 260, at.y + 440 + dy, { steps: 12 });
    await pdf.mouse.up();
  }
  await until('text, note, ink', async () => (await marksOf()).length === 4 && (await marksOf()).find(m => m.k === 'i').i.length === 2);
  await pdf.getByRole('button', { name: 'Select' }).click();
  step('text, notes and drawing are saved; quick strokes join up');

  const pin = await pdf.locator('.pin').boundingBox(), before = (await marksOf()).find(m => m.k === 'n').x;
  await pdf.mouse.move(pin.x + 5, pin.y + 5);
  await pdf.mouse.down();
  await pdf.mouse.move(pin.x - 60, pin.y + 5, { steps: 4 });
  await pdf.mouse.up();
  await until('note moved', async () => (await marksOf()).find(m => m.k === 'n').x < before - 20);
  step('notes can be dragged');

  await pdf.locator('.pin').hover();
  await pdf.getByRole('tooltip').getByText('Pinned').waitFor();
  await pdf.mouse.move(line.x + 20, line.y + line.height / 2);
  await pdf.getByRole('tooltip').waitFor({ state: 'hidden' }); // this highlight has no note
  await pdf.mouse.click(line.x + 20, line.y + line.height / 2);
  await pdf.locator('textarea').fill('On the highlight');
  await pdf.getByRole('button', { name: 'Done' }).click();
  await pdf.mouse.move(line.x + 40, line.y + line.height / 2);
  await pdf.getByRole('tooltip').getByText('On the highlight').waitFor();
  step('pointing at a PDF note or highlight shows its note');

  await pdf.locator('.page[data-page-number="2"]').scrollIntoViewIfNeeded();
  await pdf.waitForSelector('.page[data-page-number="2"] .marks');
  const second = await pdf.locator('.page[data-page-number="2"]').boundingBox();
  await pdf.getByRole('button', { name: 'Text', exact: true }).click();
  await pdf.mouse.click(second.x + 60, second.y + 60);
  await pdf.locator('textarea').fill('On a turned page');
  await pdf.getByRole('button', { name: 'Done' }).click();
  // The viewer listens for shortcuts itself, so fire the event there.
  await pdf.evaluate(async () => chrome.commands.onCommand.dispatch('colour', await chrome.tabs.getCurrent()));
  await until('text colour', async () => (await marksOf()).find(m => m.pg === 2)?.c === 1);

  await pdf.reload();
  await pdf.waitForSelector('.page[data-page-number="1"] .marks .text');
  assert.equal(await pdf.locator('.page[data-page-number="1"] .highlights div').count(), 1);
  await pdf.screenshot({ path: path.join(shots, 'pdf.png') });
  step('PDF marks return after a reload');

  const [download] = await Promise.all([pdf.waitForEvent('download'), pdf.getByRole('button', { name: 'Export copy' }).click()]);
  assert.equal(download.suggestedFilename(), 'sample (marked).pdf');
  const exported = path.join(shots, 'exported.pdf');
  await download.saveAs(exported);
  const result = await PDFDocument.load(readFileSync(exported));
  assert.equal(result.getPageCount(), 2);
  assert.equal(result.getPage(0).node.Annots().size(), 2);
  step('export writes a marked copy');

  // The same file on a computer that only has the synced marks.
  await pdf.evaluate(() => files.remove(new URLSearchParams(location.search).get('id')));
  await pdf.reload();
  await pdf.getByText('is not on this computer yet').waitFor();
  await pdf.setInputFiles('#file', pdfPath);
  await pdf.waitForSelector('.page[data-page-number="1"] .marks .text');
  step('importing the same PDF elsewhere brings its marks back');

  // View the exported file in the viewer for a visual check.
  const check = await context.newPage();
  await check.goto(base + 'viewer.html');
  await check.setInputFiles('#file', exported);
  await check.waitForSelector('.page[data-page-number="2"] canvas');
  await check.waitForTimeout(500);
  await check.locator('.page[data-page-number="1"]').screenshot({ path: path.join(shots, 'exported-1.png') });
  await check.locator('.page[data-page-number="2"]').screenshot({ path: path.join(shots, 'exported-2.png') });

  assert.deepEqual(errors, []);
});
