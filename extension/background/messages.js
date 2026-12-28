// Message router. Page messages may only affect their own tab; control messages
// are accepted exclusively from this extension's own pages.
import { api, safe } from '../shared/api.js';
import { isWebUrl, hostOf, rootDomain, inList } from '../shared/domain.js';
import { siteStatus, bypassActive } from '../shared/policy.js';
import { config, getTab, persist } from './state.js';
import { record } from './recorder.js';
import { policyFor, updateBadge, refresh } from './hub.js';
import { syncTabGuard } from './network.js';
import { addGrant, killStorm } from './guard.js';
import * as actions from './actions.js';
import { fetchChosen } from './downloads.js';
import { inspectLink, openChecked, checkReport, openVirusTotal } from './check.js';

const SCRIPTED = ['window.open', 'modal', 'script-click', 'form'];

async function fromPage(message, sender) {
  const tabId = sender.tab.id;
  const pageUrl = sender.frameId === 0 ? sender.url : sender.tab.url;
  const tab = getTab(tabId);

  switch (message.type) {
    case 'policy:get': {
      if (sender.frameId === 0 && isWebUrl(pageUrl)) tab.root = rootDomain(hostOf(pageUrl));
      const policy = policyFor(tabId, pageUrl);
      await syncTabGuard(tabId);
      updateBadge(tabId, policy);
      persist();
      return { policy, xray: tab.xray };
    }
    case 'page:event': {
      const { method, url, allowed, bypass } = message;
      // A popup the user let through with Smart Bypass is not an attack.
      const scripted = SCRIPTED.includes(method) && !bypass;
      if (allowed && scripted) tab.suspects = [...tab.suspects.slice(-10), { url, time: Date.now() }];
      record(tabId, { method, url: String(url), allowed: !!allowed, site: rootDomain(hostOf(pageUrl)) });
      // Panic across frames: each frame counts its own, the background counts the whole tab.
      if (scripted && config.settings.panicShield && siteStatus(config, tab, pageUrl).mode === 'watch') {
        const since = Date.now() - config.settings.panicSeconds * 1000;
        tab.strikes = [...tab.strikes.filter((t) => t > since), Date.now()];
        if (tab.strikes.length >= config.settings.panicThreshold) return panic(tabId);
      }
      updateBadge(tabId, policyFor(tabId, sender.tab.url));
      return {};
    }
    case 'page:panic':
      return panic(tabId);
    case 'page:grant':
      addGrant(tabId, message.url, { menu: message.menu, strict: message.strict });
      return {};
    case 'page:nav':
      tab.intent = { url: String(message.url), until: Date.now() + 15000 };
      return {};
    case 'page:hide':
      if (sender.frameId === 0) await actions.hideElement(tabId, message.selector, message.label);
      return {};
    case 'page:consume-bypass':
      await actions.consumeBypass(tabId);
      return {};
    case 'xray:set':
      await actions.setXray(tabId, !!message.on);
      return {};
    case 'xray:nuke':
      await actions.nukeOverlays(tabId);
      return {};
    default:
      return {};
  }
}

async function panic(tabId) {
  const tab = getTab(tabId);
  if (!tab.panic && config.settings.panicShield) {
    tab.panic = true;
    await killStorm(tabId);
    await refresh(tabId);
  }
  return {};
}

async function popupState(tabId) {
  const info = tabId === undefined ? null : await safe(() => api.tabs.get(tabId));
  const url = info?.url ?? '';
  const tab = getTab(tabId ?? -1);
  const status = siteStatus(config, tab, url);
  return {
    supported: isWebUrl(url),
    permitted: (await safe(() => api.permissions.contains({ origins: ['<all_urls>'] }), true)) !== false,
    host: status.host,
    root: status.root,
    mode: status.mode,
    reason: status.reason,
    domainLock: status.lockRoot !== null,
    scope: status.siteEntry ? 'site' : 'tab',
    paused: status.paused,
    bypass: bypassActive(tab) ? tab.bypass : null,
    xray: tab.xray,
    count: tab.count,
    score: tab.score,
    total: config.stats.total,
    feed: tab.feed,
    picking: isWebUrl(url) && (await actions.isPicking(tabId)),
    hidden: config.lists.hidden.filter((h) => inList(status.host, [h.domain])),
    settings: config.settings,
    check: await checkReport(tabId)
  };
}

async function fromExtension(message) {
  const { tabId } = message;
  switch (message.type) {
    case 'ui:state':
      return popupState(tabId);
    case 'ui:lock':
      await actions.setLock(tabId, message);
      break;
    case 'ui:pause':
      await actions.setPaused(tabId, message.paused);
      break;
    case 'ui:bypass':
      await actions.toggleBypass(tabId);
      break;
    case 'ui:xray':
      await actions.setXray(tabId);
      break;
    case 'ui:nuke':
      await actions.nukeOverlays(tabId);
      break;
    case 'ui:pick':
      await actions.togglePicker(tabId);
      break;
    case 'ui:unhide':
      await actions.unhide(tabId, message.selector);
      break;
    case 'ui:download':
      return { ok: await fetchChosen(String(message.url)) };
    case 'ui:check':
      return { report: inspectLink(message.url) };
    case 'ui:check-open':
      await openChecked(message.url);
      return {};
    case 'ui:virustotal':
      await openVirusTotal(message.url);
      return {};
    case 'ui:locked-tab':
      await actions.openLocked();
      return {};
    case 'ui:open':
      await actions.openBlocked(message.url, message.active);
      break;
    case 'ui:clear': {
      Object.assign(getTab(tabId), { feed: [], count: 0, score: 0 });
      persist();
      await refresh(tabId);
      break;
    }
    case 'ui:enable':
      config.settings.enabled = !!message.enabled;
      await api.storage.local.set({ settings: config.settings });
      break;
    case 'ui:proceed':
    case 'ui:here':
      await actions.proceed(tabId, message.url);
      break;
    case 'ui:trust':
      await actions.remember(message.url, 'trust');
      break;
    case 'ui:block':
      await actions.remember(message.url, 'block');
      break;
    case 'ui:canProceed':
      // Any website can link to the blocked page, so "Open once" needs a tab that is really guarded.
      return { ok: !!(getTab(tabId).activeLockRoot && config.settings.enabled && config.settings.networkGuard) };
    default:
      return {};
  }
  return popupState(tabId);
}

export function handleMessage(message, sender) {
  const type = String(message?.type ?? '');
  if (type.startsWith('ui:')) {
    return sender.url?.startsWith(api.runtime.getURL('')) ? fromExtension(message) : Promise.resolve({});
  }
  return sender.tab ? fromPage(message, sender) : Promise.resolve({});
}
