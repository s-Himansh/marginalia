importScripts('store.js');

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.runtime.onStartup.addListener(store.flush);
chrome.runtime.onInstalled.addListener(store.flush);

chrome.commands.onCommand.addListener((command, tab) => {
  // Fails on pages without the content script (chrome:// pages, tabs opened before install); viewer.js listens itself.
  if (tab?.id) chrome.tabs.sendMessage(tab.id, command).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message !== 'keys') return;
  chrome.commands.getAll().then(all => reply(Object.fromEntries(all.map(c => [c.name, c.shortcut]))));
  return true; // reply comes later
});
