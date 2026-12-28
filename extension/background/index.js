// Background orchestrator. All listeners are registered synchronously so that a suspended
// service worker (or Firefox event page) is woken for every one of them.
import { api, safe } from '../shared/api.js';
import { ready, absorb, dropTab, persist, getTab } from './state.js';
import { syncGlobalRules, removeTabGuard } from './network.js';
import { refresh, refreshAll } from './hub.js';
import { installGuards, forgetJudged } from './guard.js';
import { installDownloadGuard } from './downloads.js';
import { installLinkCheck } from './check.js';
import { handleMessage } from './messages.js';
import { toggleLockdown, toggleBypass, setXray } from './actions.js';

installGuards();
installDownloadGuard();
installLinkCheck();

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  ready
    .then(() => handleMessage(message, sender))
    .then(sendResponse, (error) => {
      console.error('TabLock Shield:', error);
      sendResponse(null);
    });
  return true;
});

api.commands.onCommand.addListener(async (command, commandTab) => {
  await ready;
  const tab = commandTab ?? (await api.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab) return;
  if (command === 'toggle-lockdown') await toggleLockdown(tab.id);
  else if (command === 'smart-bypass') await toggleBypass(tab.id);
  else if (command === 'toggle-xray') await setXray(tab.id);
});

api.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  await ready;
  if (absorb(changes)) {
    await syncGlobalRules();
    await refreshAll();
  }
});

api.tabs.onRemoved.addListener(async (tabId) => {
  await ready;
  removeTabGuard(tabId);
  dropTab(tabId);
  forgetJudged(tabId);
  persist();
});

api.tabs.onUpdated.addListener(async (tabId, change) => {
  // Browsers clear per-tab badges on navigation, so repaint once loading finishes.
  if (change.status !== 'complete') return;
  await ready;
  if (getTab(tabId)) await refresh(tabId);
});

async function injectExistingTabs() {
  const manifest = api.runtime.getManifest();
  const tabs = await api.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const tab of tabs) {
    for (const script of manifest.content_scripts) {
      await safe(() =>
        api.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: script.js,
          world: script.world ?? 'ISOLATED',
          injectImmediately: true
        })
      );
    }
  }
}

api.runtime.onInstalled.addListener(async ({ reason }) => {
  await ready;
  await syncGlobalRules();
  if (reason === 'install') {
    await injectExistingTabs();
    // First run: let the user pick how strict to be.
    await safe(() => api.tabs.create({ url: api.runtime.getURL('ui/options/options.html#welcome') }));
  }
});

api.runtime.onStartup.addListener(async () => {
  await ready;
  await syncGlobalRules();
});
