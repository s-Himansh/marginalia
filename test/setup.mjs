// Shared setup: a throwaway Chromium profile with the real extension loaded.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const shots = path.join(root, 'test/screenshots');
mkdirSync(shots, { recursive: true });
export const temp = mkdtempSync(path.join(tmpdir(), 'marginalia-'));

const ext = path.join(root, 'extension');
export const context = await chromium.launchPersistentContext(path.join(temp, 'profile'), {
  channel: 'chromium', headless: true, viewport: { width: 1100, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
context.setDefaultTimeout(6000);
export const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
export const base = worker.url().replace('background.js', '');
export const errors = [];
context.on('page', p => {
  p.on('pageerror', e => errors.push(`${p.url()}: ${e.stack}`));
  p.on('console', m => m.type() === 'error' && errors.push(`${p.url()}: ${m.text()}`));
});

export const saved = () => worker.evaluate(async () => [...(await store.all()).values()]);
// Real shortcuts are handled by the browser window, which automation cannot press; this fires the same event.
export const command = name => worker.evaluate(async n => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  chrome.commands.onCommand.dispatch(n, tab);
}, name);
export const until = async (what, fn) => {
  for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); }
  assert.fail('Timed out: ' + what + '\n' + errors.join('\n'));
};
export const painted = page => page.evaluate(() => Object.fromEntries([...CSS.highlights].map(([k, v]) => [k, [...v].map(String)])));
export const step = name => console.log('ok  ' + name);
export const select = (page, from, to = from) => page.evaluate(([a, b]) => {
  const range = document.createRange();
  range.setStart(document.querySelector(a), 0);
  const end = document.querySelector(b);
  range.setEnd(end, end.childNodes.length);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
}, [from, to]);

