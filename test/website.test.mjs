// Websites, sync fallback and the side panel.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { shots, context, worker, base, errors, saved, command, until, painted, step, select } from './setup.mjs';

const long = Array.from({ length: 60 }, (_, i) => `sentence ${i} of a long passage`).join(', ');
const html = `<!doctype html><title>Test page</title><body>
<p id=a>The same words appear here first.</p><p id=b>Then the same <b>words appear</b> here again, last.</p>
<p id=long>${long}</p><div id=late></div>`;
const server = http.createServer((req, res) => {
  // A strict policy, as on GitHub: our bubble must still render.
  res.setHeader('Content-Security-Policy', "default-src 'none'; require-trusted-types-for 'script'");
  res.setHeader('Content-Type', 'text/html');
  res.end(html);
}).listen(0);
await new Promise(r => server.once('listening', r));
const site = `http://localhost:${server.address().port}/`;

test('websites', async t => {
  t.after(async () => { await context.close(); server.close(); });
  // ---- Websites ----
  const page = await context.newPage();
  await page.goto(site);
  const box = await page.locator('#b b').boundingBox();
  await page.mouse.move(box.x + 1, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 1, box.y + 8, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: /^Highlight/ }).click();
  await until('yellow highlight', async () => (await painted(page))['marginalia-0']?.[0] === 'words appear');
  step('dragging over text and clicking Highlight makes it yellow');

  await command('colour');
  await until('colour change', async () => (await painted(page))['marginalia-1']?.[0] === 'words appear');
  await until('colour saved', async () => (await saved())[0].c === 1);
  step('the colour shortcut changes the last highlight');

  await page.mouse.click(box.x + 20, box.y + 8);
  await page.locator('textarea').fill('my note');
  await page.waitForTimeout(250); // the bubble fades in
  await page.screenshot({ path: path.join(shots, 'website.png') });
  await page.getByRole('button', { name: 'Done' }).click();
  await until('note saved', async () => (await saved())[0].n === 'my note');
  step('clicking a highlight edits its note');

  await page.mouse.move(5, 700);
  await page.mouse.move(box.x + 20, box.y + 8);
  const tip = page.getByRole('tooltip');
  await tip.waitFor();
  assert.equal(await tip.textContent(), 'my note');
  await page.screenshot({ path: path.join(shots, 'hover.png'), clip: { x: 0, y: 0, width: 600, height: 220 } });
  await page.mouse.move(5, 700);
  await tip.waitFor({ state: 'hidden' });
  step('pointing at a highlight shows its note');

  await page.getByRole('radio', { name: 'Pink' }).waitFor({ state: 'hidden' });
  await page.mouse.click(box.x + 20, box.y + 8);
  await page.getByRole('button', { name: /^Unhighlight/ }).click();
  await until('unhighlighted', async () => (await saved()).length === 0 && !(await painted(page))['marginalia-1']);
  await page.screenshot({ path: path.join(shots, 'undo.png') });
  await page.getByRole('button', { name: 'Undo' }).click();
  await until('undo', async () => (await saved())[0]?.n === 'my note' && (await painted(page))['marginalia-1']);
  await select(page, '#b b');
  await command('highlight');
  await until('toggled off', async () => (await saved()).length === 0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await until('undo again', async () => (await painted(page))['marginalia-1']);
  await page.evaluate(() => getSelection().removeAllRanges()); // dragging selected text would move it
  await page.mouse.move(box.x + 1, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 1, box.y + 8, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: /^Unhighlight/ }).waitFor();
  await page.waitForTimeout(250);
  await page.evaluate(() => { document.body.style.cssText = 'background:#222;color:#eee'; });
  await page.screenshot({ path: path.join(shots, 'unhighlight.png'), clip: { x: 0, y: 0, width: 600, height: 220 } });
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 700);
  step('unhighlight works from the bubble and the shortcut, and undo restores the note');

  await select(page, '#long');
  await command('highlight');
  await until('long highlight', async () => (await saved()).length === 2);
  assert.equal((await saved()).find(m => m.e).c, undefined, 'new highlights go back to yellow');

  await page.goto(site + '?utm_source=x#part');
  await until('restored', async () => {
    const p = await painted(page);
    return p['marginalia-1']?.[0] === 'words appear' && p['marginalia-0']?.[0] === long;
  });
  assert.equal(await page.evaluate(() => [...CSS.highlights.get('marginalia-1')][0].startContainer.parentElement.closest('p').id), 'b');
  step('highlights return after a reload, on the right copy of repeated text');

  await page.evaluate(() => { const b = document.querySelector('#b'); const copy = b.cloneNode(true); b.remove(); setTimeout(() => late.append(copy), 700); });
  await until('re-anchored', async () => page.evaluate(() => [...CSS.highlights.get('marginalia-1') ?? []][0]?.startContainer.parentElement.closest('#late') != null));
  step('highlights return when the page rebuilds its content');

  await page.evaluate(() => history.pushState({}, '', '/other'));
  await page.evaluate(() => late.append('x'));
  await until('cleared on navigation', async () => Object.keys(await painted(page)).length === 0);
  step('in-page navigation does not carry highlights to another URL');

  // ---- Sync fallback ----
  await worker.evaluate(async () => {
    for (let i = 0; i < 12; i++) await chrome.storage.sync.set({ ['fill' + i]: 'x'.repeat(8100) }).catch(() => {});
    for (let i = 0; i < 60; i++) await chrome.storage.sync.set({ ['pad' + i]: 'x'.repeat(100) }).catch(() => {});
  });
  await page.goto(site);
  await until('page loaded', async () => (await painted(page))['marginalia-0']);
  await select(page, '#a');
  await command('note');
  await page.getByText('Saved on this computer only').waitFor();
  assert.equal((await saved()).filter(m => m.unsynced).length, 1);
  await worker.evaluate(async () => {
    await chrome.storage.sync.remove(Object.keys(await chrome.storage.sync.get(null)).filter(k => !k.startsWith('m:')));
    await store.flush();
  });
  assert.equal((await saved()).filter(m => m.unsynced).length, 0);
  assert.equal((await saved()).length, 3);
  step('a full sync store keeps marks locally, then syncs them when there is room');

  // ---- Side panel ----
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 360, height: 800 });
  await panel.goto(base + 'panel.html');
  await panel.getByText('my note').waitFor();
  await panel.screenshot({ path: path.join(shots, 'panel.png') });
  const [opened] = await Promise.all([context.waitForEvent('page'), panel.getByText('my note').click()]);
  await opened.waitForURL(site);
  await until('goto consumed', () => worker.evaluate(async () => !(await chrome.storage.local.get('goto')).goto));
  await panel.bringToFront();
  const count = (await saved()).length;
  await panel.locator('.row', { hasText: 'my note' }).getByRole('button', { name: 'Delete this mark' }).click();
  await until('deleted', async () => (await saved()).length === count - 1);
  await until('removed from open page', async () => !(await painted(opened))['marginalia-1']);
  step('the side panel lists, opens and deletes marks');

  const commands = await worker.evaluate(() => chrome.commands.getAll());
  assert.deepEqual(commands.filter(c => c.name !== '_execute_action').map(c => !!c.shortcut), [true, true, true]);
  step('shortcuts are registered: ' + commands.map(c => c.shortcut).filter(Boolean).join(' '));

  assert.deepEqual(errors, []);
});
