// Pure decision logic: turns settings + rules + tab state into the policy a page enforces.
import { hostOf, rootDomain, inList, isWebUrl, parseUrl } from './domain.js';

const ruleMatches = (lists, type, url) =>
  lists.rules.some((r) => r.enabled && r.type === type && new RegExp(r.pattern, 'i').test(url));

export function siteStatus({ settings, lists }, tab, url) {
  const host = hostOf(url);
  const root = rootDomain(host);
  const entry = lists.locked.find((e) => inList(host, [e.domain]));
  const paused = inList(host, lists.allowed) || ruleMatches(lists, 'allow', url);
  let mode = 'watch';
  let reason = 'guard';
  if (!settings.enabled) [mode, reason] = ['off', 'disabled'];
  else if (tab?.tabLock) [mode, reason] = ['lock', 'tab'];
  else if (tab?.panic) [mode, reason] = ['lock', 'panic'];
  else if (paused) [mode, reason] = ['off', 'allowed'];
  // Unlocking applies to this tab only; a saved "always lock" entry stays for next time.
  else if (tab?.unlocked === root) reason = 'unlocked';
  else if (entry) [mode, reason] = ['lock', 'site'];
  else if (ruleMatches(lists, 'lock', url)) [mode, reason] = ['lock', 'rule'];
  else if (settings.lockEverything) [mode, reason] = ['lock', 'global'];

  let lockRoot = null;
  if (mode === 'lock') {
    if (tab?.tabLock) lockRoot = tab.tabLock.domainLock ? tab.tabLock.root : null;
    else if (entry) lockRoot = entry.domainLock ? root : null;
    else if (reason !== 'panic') lockRoot = settings.domainLockByDefault ? root : null;
  }
  return { host, root, mode, reason, lockRoot, paused, siteEntry: entry ?? null };
}

export const bypassActive = (tab) => !!tab?.bypass && tab.bypass.until > Date.now();

export function buildPolicy(config, tab, url) {
  const { settings, lists } = config;
  const status = siteStatus(config, tab, url);
  return {
    mode: isWebUrl(url) ? status.mode : 'off',
    siteRoot: status.root,
    lockRoot: status.lockRoot,
    bypass: bypassActive(tab) ? { ...tab.bypass } : null,
    auth: lists.auth,
    trusted: lists.trusted,
    blocked: lists.blocked,
    blockedPatterns: lists.rules.filter((r) => r.enabled && r.type === 'block').map((r) => r.pattern),
    decoy: settings.decoyWindows,
    unload: settings.blockUnloadTraps,
    redirects: settings.guardRedirects,
    // A tab that has already been caught loses the benefit of the doubt.
    strict: settings.strictPopups || !!tab?.repeat,
    list: settings.popupList,
    skip: settings.skipRedirects,
    clipboard: settings.clipboardGuard,
    history: settings.historyGuard,
    notify: settings.notificationGuard,
    trap: settings.trapGuard,
    download: settings.downloadGuard,
    noisy: (tab?.count ?? 0) > 0,
    hidden: lists.hidden.filter((h) => inList(status.host, [h.domain])).map((h) => h.selector),
    overlays: settings.blockOverlays,
    modifierClicks: settings.allowModifierClicks,
    toasts: settings.showToasts,
    hover: settings.hoverPreview,
    panic: settings.panicShield,
    panicThreshold: settings.panicThreshold,
    panicMs: settings.panicSeconds * 1000
  };
}

export function isBlockedDestination(config, url) {
  return inList(hostOf(url), config.lists.blocked) || ruleMatches(config.lists, 'block', url);
}

/** Sign-in and payment hosts (HTTPS only), plus destinations the user marked "always allow". */
export function isAuthDestination(config, url) {
  const host = hostOf(url);
  return (parseUrl(url)?.protocol === 'https:' && inList(host, config.lists.auth)) || inList(host, config.lists.trusted);
}
