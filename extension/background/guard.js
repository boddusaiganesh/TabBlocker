// Layer 2: background tab-killer, panic storm cleanup and same-tab redirect bounce-back.
import { api, safe } from '../shared/api.js';
import { isWebUrl, hostOf, rootOf, inList, parseUrl } from '../shared/domain.js';
import { buildPolicy, siteStatus, bypassActive, isAuthDestination, isBlockedDestination } from '../shared/policy.js';
import { config, getTab, persist, ready } from './state.js';
import { record } from './recorder.js';
import { refresh, updateBadge } from './hub.js';
import { syncTabGuard } from './network.js';
import { consumeBypass } from './actions.js';
import '../main/popup-list.js';

const judged = new Set();
const NEW_TAB = /^(chrome|edge|brave|opera|vivaldi):\/\/(newtab|new-tab-page|startpage)|^about:(newtab|home|privatebrowsing)/i;
// How long a script-opened tab in Guard mode must stay on the site that opened it.
const LEASH_MS = 15000;
// "null" is the initiator Chromium reports for sandboxed frames.
const PAGE_INITIATOR = /^(https?:\/\/|null$)/i;

export function addGrant(tabId, url, { menu = false, strict = false } = {}) {
  const tab = getTab(tabId);
  const now = Date.now();
  tab.grants = tab.grants.filter((g) => g.expires > now).slice(-10);
  tab.grants.push({ url: String(url), strict: !!strict, expires: now + (menu ? 30000 : 4000) });
}

function takeGrant(tab, url) {
  const host = hostOf(url);
  const index = tab.grants.findIndex(
    (g) => g.expires > Date.now() && (g.url === url || g.url === '*' || url === 'about:blank' || (host && hostOf(g.url) === host))
  );
  return index < 0 ? null : tab.grants.splice(index, 1)[0];
}

/** Same page, ignoring query and fragment (a GET form adds its fields to the query). */
function sameTarget(a, b) {
  const x = parseUrl(a);
  const y = parseUrl(b);
  return !!x && !!y && x.origin === y.origin && x.pathname === y.pathname;
}

const intended = (tab) => !!tab.intent && tab.intent.until > Date.now() && sameTarget(tab.intent.url, tab.request?.url);

/** Close a script-opened tab that wandered off to another site. Returns true when it did. */
async function enforceLeash(tabId, url) {
  const tab = getTab(tabId);
  const { leash } = tab;
  if (!leash || !isWebUrl(url)) return false;
  if (Date.now() > leash.until) {
    tab.leash = null;
    return false;
  }
  if (rootOf(url) === leash.home || isAuthDestination(config, url)) return false;
  if (bypassActive(getTab(leash.opener)) || intended(tab)) return false;
  tab.leash = null;
  await safe(() => api.tabs.remove(tabId));
  record(leash.opener, { method: 'tab-kill', url, site: leash.home });
  // It opened on this site and then left: from now on this tab's scripts get no new windows at all.
  getTab(leash.opener).repeat = true;
  await refresh(leash.opener);
  return true;
}

async function watch(sourceTabId, newTabId, url, home) {
  const tab = getTab(sourceTabId);
  tab.children = [...tab.children.filter((c) => Date.now() - c.time < 60000), { id: newTabId, url, time: Date.now() }];
  getTab(newTabId).leash = { opener: sourceTabId, home, until: Date.now() + LEASH_MS };
  persist();
  // The new tab may already have loaded while we were deciding.
  const child = await safe(() => api.tabs.get(newTabId));
  if (child) await enforceLeash(newTabId, child.url);
}

/** A destination on the bundled popup list, seen from some other site. */
function isListedPopup(url, home) {
  if (!config.settings.popupList || rootOf(url) === home) return false;
  const labels = hostOf(url).split('.');
  return labels.slice(0, -1).some((_, i) => globalThis.tablockPopups.includes(` ${labels.slice(i).join('.')} `));
}

/**
 * fromPage: the event that only fires when a page asked for the tab, not for bookmarks, the address
 * bar or browser menus.
 */
async function judge(newTabId, sourceTabId, url, fromPage = false) {
  await ready;
  if (judged.has(newTabId) || !url || NEW_TAB.test(url)) return;
  const source = await safe(() => api.tabs.get(sourceTabId));
  if (!source || !isWebUrl(source.url) || judged.has(newTabId)) return;
  judged.add(newTabId);

  const tab = getTab(sourceTabId);
  const policy = buildPolicy(config, tab, source.url);
  const blocked = isBlockedDestination(config, url);
  if (!blocked) {
    const grant = takeGrant(tab, url);
    if (policy.mode === 'off') return;
    if (grant) {
      if (grant.strict) await watch(sourceTabId, newTabId, url, policy.siteRoot);
      return;
    }
    if (bypassActive(tab)) return consumeBypass(sourceTabId);
    if (isAuthDestination(config, url)) return;
    if (policy.mode === 'watch' && !isListedPopup(url, policy.siteRoot)) {
      // Staying on this site: let it be, but close it if it then wanders off.
      if (!isWebUrl(url) || rootOf(url) === policy.siteRoot) return watch(sourceTabId, newTabId, url, policy.siteRoot);
      // Leave the verdict to the event that says whether the page asked for this tab.
      if (!fromPage) return void judged.delete(newTabId);
      // The page layer approves everything a user or a page may open; its message can trail the tab.
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (takeGrant(tab, url)) return;
      // Nothing approved it, so a script found a way round the page layer.
      tab.repeat = true;
      await refresh(sourceTabId);
    }
  }

  await safe(() => api.tabs.remove(newTabId));
  await safe(() => api.tabs.update(sourceTabId, { active: true }));
  const listed = blocked || isListedPopup(url, policy.siteRoot);
  record(sourceTabId, { method: listed ? 'blocklist' : 'tab-kill', url, site: policy.siteRoot });
  updateBadge(sourceTabId, policy);
}

/** Close tabs that scripts managed to open just before Panic Auto-Shield tripped. */
export async function killStorm(tabId) {
  const tab = getTab(tabId);
  const since = Date.now() - config.settings.panicSeconds * 1000;
  const key = (url) => hostOf(url) || 'about:blank';
  const hosts = new Set(tab.suspects.filter((s) => s.time > since).map((s) => key(s.url)));
  for (const child of tab.children) {
    if (child.time <= since) continue;
    // Firefox announces a popup as about:blank, so go by where the tab is now.
    const current = await safe(() => api.tabs.get(child.id));
    const url = isWebUrl(current?.url) ? current.url : child.url;
    if (!hosts.has(key(url)) || isAuthDestination(config, url)) continue;
    // remove() fails when the tab is already gone; only report the ones we closed.
    if ((await safe(() => api.tabs.remove(child.id), false)) !== false) record(tabId, { method: 'tab-kill', url });
  }
  tab.children = [];
  tab.suspects = [];
  await safe(() => api.tabs.update(tabId, { active: true }));
}

/**
 * Every top-level request, noted before anything can change: who asked for it and whether the tab
 * was locked at that moment. Redirect hops keep the same requestId.
 */
async function onRequest({ tabId, frameId, requestId, url, initiator, originUrl }) {
  if (tabId < 0 || frameId !== 0) return;
  await ready;
  const tab = getTab(tabId);
  if (tab.request?.id === requestId) return;
  // Have the frame rule in place before the new page starts loading its frames.
  const status = siteStatus(config, tab, url);
  tab.frameHome = status.mode === 'off' ? '' : status.root;
  tab.framesFree = status.mode === 'off';
  syncTabGuard(tabId);
  tab.request = {
    id: requestId,
    url,
    initiator: initiator ?? originUrl ?? '',
    home: tab.activeLockRoot,
    locked: tab.locked,
    from: tab.committedUrl
  };
}

/** Did a page move a locked tab somewhere the user did not ask to go? */
function escaped(tab, url, transitionType, qualifiers) {
  const { request } = tab;
  if (!request || transitionType === 'reload' || qualifiers.includes('forward_back')) return false;
  // The address bar, bookmarks and this extension have no web page as initiator.
  if (!PAGE_INITIATOR.test(request.initiator)) return false;
  const home = request.home || (request.locked ? rootOf(request.from) : '');
  if (!home || rootOf(url) === home) return false;
  // Sign-in and payment pages may move the tab on.
  const passingThrough = (other) => rootOf(other) !== home && isAuthDestination(config, other);
  if (isAuthDestination(config, url) || passingThrough(request.from) || passingThrough(request.initiator)) return false;
  if (bypassActive(tab) || tab.allowUntil >= Date.now()) return false;
  // Domain Lock never leaves. Plain Lockdown accepts wherever the user's own link or form leads.
  return !!request.home || !intended(tab);
}

/** Remember which other domains are framed in the tab, for the network guard. */
async function onFrame(tabId, url) {
  await ready;
  if (!isWebUrl(url) || isAuthDestination(config, url)) return;
  const tab = getTab(tabId);
  const root = rootOf(url);
  if (root === tab.committedRoot || tab.frameRoots.includes(root)) return;
  tab.frameRoots = [...tab.frameRoots.slice(-19), root];
  if (tab.activeLockRoot) await syncTabGuard(tabId);
  persist();
}

const USER_TRANSITIONS = ['typed', 'auto_bookmark', 'generated', 'keyword', 'keyword_generated'];

async function onCommitted({ tabId, frameId, url, transitionType, transitionQualifiers = [] }) {
  if (frameId !== 0) return onFrame(tabId, url);
  await ready;
  const tab = getTab(tabId);

  const blockedPage = api.runtime.getURL('ui/blocked/blocked.html');
  if (url.startsWith(blockedPage + '#')) {
    if (tab.activeLockRoot) record(tabId, { method: 'network', url: url.slice(blockedPage.length + 1) });
    return updateBadge(tabId, buildPolicy(config, tab, 'https://' + (tab.activeLockRoot || tab.root)));
  }
  if (!isWebUrl(url)) return refresh(tabId);
  if (await enforceLeash(tabId, url)) return;

  const root = rootOf(url);
  const userDriven = transitionQualifiers.includes('from_address_bar') || USER_TRANSITIONS.includes(transitionType);
  const { request } = tab;

  if (userDriven) {
    if (root !== tab.root) Object.assign(tab, { panic: false, repeat: false, count: 0, score: 0, strikes: [], unlocked: '' });
    if (tab.tabLock) tab.tabLock.root = root;
    tab.activeLockRoot = null;
  } else if (escaped(tab, url, transitionType, transitionQualifiers)) {
    // Anything that slipped past the page and network layers is sent straight back.
    tab.request = null;
    record(tabId, { method: 'redirect', url, site: request.home || rootOf(request.from) });
    const wentBack = await safe(() => api.tabs.goBack(tabId), false);
    if (wentBack === false && request.from) await safe(() => api.tabs.update(tabId, { url: request.from }));
    return;
  }
  // A server-side redirect never passes through the page script, so spend a one-click bypass here.
  const hopped = !userDriven && tab.committedRoot && root !== tab.committedRoot && !inList(hostOf(url), config.lists.auth);
  tab.root = tab.committedRoot = root;
  tab.committedUrl = url;
  // The first page of a checked link is where it really leads; typing elsewhere ends the report.
  if (tab.check && !tab.check.final) tab.check.final = url;
  else if (tab.check && userDriven && root !== rootOf(tab.check.final)) tab.check = null;
  tab.frameRoots = [];
  tab.request = null;
  tab.intent = null;
  if (hopped && bypassActive(tab) && tab.bypass.oneClick) return consumeBypass(tabId);
  await refresh(tabId);
}

async function onSettled({ tabId, frameId }) {
  if (frameId !== 0) return;
  await ready;
  const tab = getTab(tabId);
  if (!tab.allowUntil) return;
  tab.allowUntil = 0;
  await refresh(tabId);
}

export function installGuards() {
  // openerTabId alone proves nothing: browsers also set it on a link opened from another app. So this
  // backs up the listener below only when a web page made the request.
  api.tabs.onCreated.addListener(async (tab) => {
    if (tab.openerTabId === undefined) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
    const { request } = getTab(tab.id);
    if (request && PAGE_INITIATOR.test(request.initiator)) judge(tab.id, tab.openerTabId, request.url);
  });
  // window.open('') reports an empty address here.
  api.webNavigation.onCreatedNavigationTarget.addListener((d) => judge(d.tabId, d.sourceTabId, d.url || 'about:blank', true));
  api.webRequest.onBeforeRequest.addListener(onRequest, { urls: ['<all_urls>'], types: ['main_frame'] });
  api.webNavigation.onCommitted.addListener(onCommitted);
  api.webNavigation.onCompleted.addListener(onSettled);
  api.webNavigation.onErrorOccurred.addListener(onSettled);
}

export const forgetJudged = (tabId) => judged.delete(tabId);
