// Lockdown's download gate. Whatever the browser is about to save passes through here, however it was
// started: a link, a script, a server header, "Save as", a blob or a data address. The downloads API
// does not say which tab asked, so that is worked out from the addresses.
import { api, safe } from '../shared/api.js';
import { isWebUrl, rootOf } from '../shared/domain.js';
import { siteStatus, bypassActive } from '../shared/policy.js';
import { config, getTab, persist, ready } from './state.js';
import { record } from './recorder.js';
import { refresh } from './hub.js';

const requests = new Map(); // address -> tab, for page loads that turn into downloads
const openers = new Map(); // tab -> the tab whose page opened it, kept in case it closes at once
const verdicts = new Map(); // download id -> the one decision both browser events share
const chosen = new Set(); // addresses the user asked for on TabLock's own page

const keep = (map, key, value, size) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > size) map.delete(map.keys().next().value);
};

const isExtensionUrl = (url) => /^(blob:)?(chrome-extension|moz-extension|extension):/i.test(url);
const siteOf = (url) => {
  const address = String(url ?? '').replace(/^blob:/i, '');
  return isWebUrl(address) ? rootOf(address) : '';
};

/**
 * The tabs this download most likely belongs to, and the tab in front. `outside` is set instead when
 * no page asked for it: a link from another app, or an address typed into a fresh tab.
 */
async function askers(item) {
  const all = (await safe(() => api.tabs.query({}))) ?? [];
  const web = all.filter((t) => isWebUrl(t.url));
  const [front] = (await safe(() => api.tabs.query({ active: true, lastFocusedWindow: true }))) ?? [];
  const addresses = [item.url, item.finalUrl].filter(Boolean);
  const match = (test) => {
    const found = web.filter(test);
    const inFront = found.filter((t) => t.id === front?.id);
    return inFront.length ? inFront : found;
  };

  // The tab that requested the file, or that had this very address blocked.
  const requester = addresses.map((url) => requests.get(url)).find((id) => id !== undefined);
  let tabs = match((t) => t.id === requester);
  if (!tabs.length) tabs = match((t) => getTab(t.id).feed.some((e) => addresses.includes(e.url)));
  if (!tabs.length && requester !== undefined) {
    const asker = all.find((t) => t.id === requester);
    // Not tab.openerTabId: browsers also set that on tabs opened by typing or from outside.
    const opener = openers.get(requester);
    if (opener !== undefined) tabs = match((t) => t.id === opener);
    else if (!item.referrer) return { tabs, outside: { asker } };
  }
  // Else a tab on the site (or framing the site) the file was asked from.
  if (!tabs.length) {
    const sources = [item.referrer, item.url].map(siteOf).filter(Boolean);
    tabs = match((t) => sources.includes(rootOf(t.url)) || getTab(t.id).frameRoots.some((r) => sources.includes(r)));
  }
  const active = web.find((t) => t.id === front?.id);
  if (!tabs.length && active) tabs = [active];
  return { tabs, active };
}

/** The "Download this file" button. The browser does not always say in time that an extension asked. */
export async function fetchChosen(url) {
  if (!api.downloads || !isWebUrl(url)) return false;
  chosen.add(url);
  const id = await safe(() => api.downloads.download({ url }));
  if (id === undefined) chosen.delete(url);
  return id !== undefined;
}

async function judge(item) {
  await ready;
  const { settings } = config;
  if (chosen.delete(item.url) || !settings.enabled || !settings.lockDownloads) return;
  // Another extension's own download, or a file exported from an extension page.
  if (item.byExtensionId || [item.url, item.finalUrl, item.referrer].some((url) => url && isExtensionUrl(url))) return;

  const { tabs, active, outside } = await askers(item);
  // With no page behind it, the file's own site decides.
  const locked = outside
    ? siteStatus(config, outside.asker && getTab(outside.asker.id), item.url).mode === 'lock'
    : tabs.length
      ? tabs.some((t) => siteStatus(config, getTab(t.id), t.url).mode === 'lock')
      : settings.lockEverything;
  if (!locked) return;

  // "Allow next click" is the one way through. A click that was already spent on the page load or
  // popup leading to the file still counts, for a few seconds.
  const pass = [...tabs, active].filter(Boolean).find((t) => {
    const tab = getTab(t.id);
    return bypassActive(tab) || tab.downloadUntil > Date.now();
  });
  if (pass) {
    const tab = getTab(pass.id);
    tab.downloadUntil = 0;
    if (tab.bypass?.oneClick) tab.bypass = null;
    persist();
    await refresh(pass.id);
    return;
  }

  await safe(() => api.downloads.cancel(item.id));
  // A tiny file can be complete before the verdict; then it is deleted from disk.
  const [current] = (await safe(() => api.downloads.search({ id: item.id }))) ?? [];
  if (current?.state === 'complete') await safe(() => api.downloads.removeFile(item.id));
  await safe(() => api.downloads.erase({ id: item.id })); // leaves no "Retry" behind

  if (outside) return explain(item, outside.asker);
  const from = tabs[0];
  if (!from) return;
  // A data: address can be the whole file, so only its start is kept.
  record(from.id, { method: 'download', url: String(item.finalUrl || item.url).slice(0, 2000), site: rootOf(from.url) });
  await refresh(from.id);
  await safe(() =>
    api.tabs.sendMessage(from.id, { type: 'note', title: 'Download blocked by Lockdown', detail: 'To get it: Allow next click, then download again' }, { frameId: 0 }));
}

/** There is no page to put a note on, so TabLock's own page says what happened and offers the file. */
async function explain(item, asker) {
  const url = item.finalUrl || item.url;
  const page = api.runtime.getURL('ui/blocked/download.html') + '#' + url;
  const shown = (asker && (await safe(() => api.tabs.update(asker.id, { url: page, active: true })))) ||
    (await safe(() => api.tabs.create({ url: page })));
  if (shown) record(shown.id, { method: 'download', url: url.slice(0, 2000), site: rootOf(url) });
}

function decide(item) {
  // Only what is being saved now: browsers can also announce old entries.
  if (Date.now() - Date.parse(item.startTime) > 60000) return Promise.resolve();
  if (!verdicts.has(item.id)) {
    keep(verdicts, item.id, judge(item).catch((error) => console.error('TabLock Shield:', error)), 100);
  }
  return verdicts.get(item.id);
}

export function installDownloadGuard() {
  if (!api.downloads) return;
  api.webRequest.onBeforeRequest.addListener(
    ({ tabId, url }) => {
      if (tabId >= 0) keep(requests, url, tabId, 200);
    },
    { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] }
  );
  // Fires only when a page opens a tab.
  api.webNavigation.onCreatedNavigationTarget.addListener(({ tabId, sourceTabId }) => keep(openers, tabId, sourceTabId, 200));
  api.downloads.onCreated.addListener((item) => void decide(item));
  // Chromium only: the download cannot finish until suggest() is called, so the verdict comes first.
  api.downloads.onDeterminingFilename?.addListener((item, suggest) => {
    decide(item).finally(() => {
      try {
        suggest();
      } catch {
        // The download is already gone.
      }
    });
    return true;
  });
}
