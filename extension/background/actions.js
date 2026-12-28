// User intents from the popup, keyboard shortcuts and blocked page.
import { api, safe } from '../shared/api.js';
import { saveLists, isSafeSelector } from '../shared/store.js';
import { siteStatus, bypassActive } from '../shared/policy.js';
import { isWebUrl, inList, cleanDomain, rootOf } from '../shared/domain.js';
import { config, getTab, persist } from './state.js';
import { refresh, refreshAll } from './hub.js';

async function context(tabId) {
  const info = await safe(() => api.tabs.get(tabId));
  if (!info || !isWebUrl(info.url)) return null;
  const tab = getTab(tabId);
  return { tab, url: info.url, status: siteStatus(config, tab, info.url) };
}

async function commitLists() {
  await saveLists(config.lists);
  await refreshAll();
}

export async function setLock(tabId, { on, scope = 'tab', domainLock }) {
  const ctx = await context(tabId);
  if (!ctx) return;
  const { tab, status } = ctx;
  const { lists, settings } = config;
  const lockDomain = domainLock ?? (status.mode === 'lock' ? status.lockRoot !== null : settings.domainLockByDefault);
  const others = lists.locked.filter((e) => !inList(status.host, [e.domain]));

  tab.tabLock = null;
  tab.panic = false;
  tab.unlocked = '';
  tab.downloadUntil = 0;
  if (on) {
    lists.allowed = lists.allowed.filter((d) => !inList(status.host, [d]));
    if (scope === 'site') lists.locked = [...others, { domain: status.root, domainLock: lockDomain }];
    else {
      lists.locked = others;
      tab.tabLock = { root: status.root, domainLock: lockDomain };
    }
  } else {
    tab.unlocked = status.root;
    tab.activeLockRoot = null;
    tab.strikes = [];
  }
  await commitLists();
}

export async function setPaused(tabId, paused) {
  const ctx = await context(tabId);
  if (!ctx) return;
  const { tab, status } = ctx;
  const { lists } = config;
  lists.allowed = lists.allowed.filter((d) => !inList(status.host, [d]));
  if (paused) {
    lists.allowed.push(status.root);
    Object.assign(tab, { tabLock: null, panic: false, activeLockRoot: null });
  }
  await commitLists();
}

export async function startBypass(tabId) {
  const tab = getTab(tabId);
  const { bypassSeconds, bypassMode } = config.settings;
  const ms = bypassSeconds * 1000;
  tab.bypass = { until: Date.now() + ms, oneClick: bypassMode === 'oneclick' };
  await refresh(tabId);
  setTimeout(() => {
    if (!bypassActive(tab)) {
      tab.bypass = null;
      refresh(tabId);
    }
  }, ms + 50);
}

export async function cancelBypass(tabId) {
  getTab(tabId).bypass = null;
  await refresh(tabId);
}

export const toggleBypass = (tabId) => (bypassActive(getTab(tabId)) ? cancelBypass(tabId) : startBypass(tabId));

export async function consumeBypass(tabId) {
  const tab = getTab(tabId);
  if (!tab.bypass?.oneClick) return;
  tab.bypass = null;
  // Let the one permitted navigation finish its redirect chain before the network guard returns.
  tab.allowUntil = Date.now() + 8000;
  // The same click may be what fetches a file; a slow server takes a while to send it.
  tab.downloadUntil = Date.now() + 15000;
  persist();
  await refresh(tabId);
}

export async function toggleLockdown(tabId) {
  const ctx = await context(tabId);
  if (ctx) await setLock(tabId, { on: ctx.status.mode !== 'lock', scope: 'tab' });
}

export async function setXray(tabId, on) {
  const tab = getTab(tabId);
  tab.xray = on ?? !tab.xray;
  persist();
  await safe(() => api.tabs.sendMessage(tabId, { type: 'xray:state', on: tab.xray }));
}

export const nukeOverlays = (tabId) => safe(() => api.tabs.sendMessage(tabId, { type: 'xray:nuke' }));

const askPicker = async (tabId, type) => !!(await safe(() => api.tabs.sendMessage(tabId, { type }, { frameId: 0 })))?.picking;
export const togglePicker = (tabId) => askPicker(tabId, 'pick:toggle');
export const isPicking = (tabId) => askPicker(tabId, 'pick:status');

export async function hideElement(tabId, selector, label) {
  const ctx = await context(tabId);
  if (!ctx || !isSafeSelector(selector)) return;
  const domain = ctx.status.root;
  const others = config.lists.hidden.filter((h) => h.domain !== domain || h.selector !== selector);
  config.lists.hidden = [...others, { domain, selector, label: String(label ?? '') }];
  await commitLists();
}

/** Shows one hidden element of this tab's site again, or all of them. */
export async function unhide(tabId, selector) {
  const ctx = await context(tabId);
  if (!ctx) return;
  config.lists.hidden = config.lists.hidden.filter(
    (h) => !inList(ctx.status.host, [h.domain]) || (selector && h.selector !== selector)
  );
  await commitLists();
}

/**
 * A fresh tab that starts in Lockdown; the lock follows whatever site is opened in it. With `url`, the
 * tab is locked before that page starts to load, and keeps a link-check report on it.
 */
export async function openLocked(url) {
  const opened = await safe(() => api.tabs.create(url ? { url: 'about:blank' } : {}));
  if (!opened) return;
  const tab = getTab(opened.id);
  // A link being checked may move on to another site, so that the report can say where it ended up.
  tab.tabLock = { root: rootOf(url), domainLock: !url && config.settings.domainLockByDefault };
  if (url) tab.check = { url, time: Date.now() };
  await refresh(opened.id);
  if (url) await safe(() => api.tabs.update(opened.id, { url }));
}

export async function openBlocked(url, active) {
  if (isWebUrl(url) || url === 'about:blank') await safe(() => api.tabs.create({ url, active }));
}

export async function proceed(tabId, url) {
  if (!isWebUrl(url)) return;
  getTab(tabId).allowUntil = Date.now() + 8000;
  await refresh(tabId);
  await safe(() => api.tabs.update(tabId, { url }));
}

/** "Always allow" or "Always block" a destination from the blocked feed. */
export async function remember(url, verdict) {
  const domain = cleanDomain(url);
  if (!domain) return;
  const [add, remove] = verdict === 'trust' ? ['trusted', 'blocked'] : ['blocked', 'trusted'];
  config.lists[add] = [...new Set([...config.lists[add], domain])];
  config.lists[remove] = config.lists[remove].filter((d) => d !== domain);
  await commitLists();
}
