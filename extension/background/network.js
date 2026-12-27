// declarativeNetRequest layer: ad-network ruleset, user blocklist, and per-tab domain-lock guards.
import { api, safe } from '../shared/api.js';
import { config, getTab, ruleBase } from './state.js';
import { bypassActive } from '../shared/policy.js';

const DNR = api.declarativeNetRequest;

// Everything a normal embed needs. What is missing is permission to move the whole tab.
const FRAME_SANDBOX =
  'sandbox allow-downloads allow-forms allow-modals allow-orientation-lock allow-pointer-lock allow-popups ' +
  'allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts ' +
  'allow-storage-access-by-user-activation allow-top-navigation-to-custom-protocols';
const SANDBOX_FRAME = {
  type: 'modifyHeaders',
  responseHeaders: [{ header: 'content-security-policy', operation: 'append', value: FRAME_SANDBOX }]
};

export async function syncGlobalRules() {
  const { settings, lists } = config;
  const rulesets = {
    popunder_networks: settings.adNetworkRules,
    popup_list: settings.popupList,
    tracking: settings.stripTracking
  };
  const on = Object.keys(rulesets).filter((id) => settings.enabled && rulesets[id]);
  await safe(() =>
    DNR.updateEnabledRulesets({ enableRulesetIds: on, disableRulesetIds: Object.keys(rulesets).filter((id) => !on.includes(id)) })
  );

  const conditions = [];
  if (settings.enabled) {
    if (lists.blocked.length) conditions.push({ requestDomains: lists.blocked });
    for (const rule of lists.rules.filter((r) => r.enabled && r.type === 'block')) {
      // DNR uses RE2; unsupported patterns are still enforced by the page and tab layers.
      const check = await safe(() => DNR.isRegexSupported({ regex: rule.pattern }));
      if (check?.isSupported) conditions.push({ regexFilter: rule.pattern });
    }
  }
  const resourceTypes = ['main_frame', 'sub_frame', 'script'];
  const addRules = conditions.map((condition, i) => ({
    id: i + 1,
    priority: 2,
    action: { type: 'block' },
    condition: { ...condition, resourceTypes }
  }));
  // "Always allow" outranks the bundled lists.
  if (settings.enabled && lists.trusted.length) {
    addRules.push({ id: addRules.length + 1, priority: 3, action: { type: 'allow' }, condition: { requestDomains: lists.trusted, resourceTypes } });
  }
  // Frames from other sites may not move the whole tab. This rule is stored by the browser, so it is in
  // place before any page loads: a busy computer cannot let a frame in ahead of the per-tab rule below.
  if (settings.enabled && settings.guardRedirects) {
    const trusted = [...lists.auth, ...lists.trusted];
    addRules.push({
      id: addRules.length + 1,
      priority: 1,
      action: SANDBOX_FRAME,
      condition: {
        resourceTypes: ['sub_frame'],
        domainType: 'thirdParty',
        ...(trusted.length && { excludedRequestDomains: trusted }),
        ...(lists.allowed.length && { excludedInitiatorDomains: lists.allowed })
      }
    });
  }
  const existing = await DNR.getDynamicRules();
  await safe(() => DNR.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules }));
}

const queue = new Map();

/** Serialised per tab so rapid relock/unlock calls apply in order. */
export function syncTabGuard(tabId) {
  const run = async () => {
    const tab = getTab(tabId);
    const root = tab.activeLockRoot;
    const on = config.settings.enabled && config.settings.networkGuard && root && !bypassActive(tab) && tab.allowUntil < Date.now();
    // Frames from other domains can move the whole tab, so their navigations are guarded too.
    const frames = tab.committedRoot === root ? tab.frameRoots.filter((d) => d !== root) : [];
    const base = ruleBase(tab);
    const addRules = on
      ? [{
          id: base,
          priority: 2,
          action: { type: 'redirect', redirect: { regexSubstitution: api.runtime.getURL('ui/blocked/blocked.html') + '#\\0' } },
          condition: {
            tabIds: [tabId],
            resourceTypes: ['main_frame'],
            regexFilter: '^https?://.*',
            // Only page-initiated navigations: the address bar and bookmarks have no initiator.
            initiatorDomains: [root, ...frames],
            excludedRequestDomains: [root, ...config.lists.auth, ...config.lists.trusted]
          }
        }]
      : [];
    const { frameHome, framesFree } = tab;
    if (config.settings.enabled && config.settings.guardRedirects) {
      // The tab is set to Off, or "Allow next click" is running.
      const free = framesFree || bypassActive(tab);
      // The browser itself then refuses top.location from a third-party frame: no request, no flash.
      // This also catches what the stored rule does not, such as a frame moving on within its own site.
      if (!free && frameHome) {
        addRules.push({
          id: base + 1,
          priority: 1,
          action: SANDBOX_FRAME,
          condition: {
            tabIds: [tabId],
            resourceTypes: ['sub_frame'],
            excludedRequestDomains: [frameHome, ...config.lists.auth, ...config.lists.trusted]
          }
        });
      }
      // Lifts the stored rule where frames may move the tab: all of them in a free tab, otherwise the
      // site's own pages, such as a bank's frame returning to the shop.
      if (free || frameHome) {
        addRules.push({
          id: base + 2,
          priority: 1,
          action: { type: 'allow' },
          condition: { tabIds: [tabId], resourceTypes: ['sub_frame'], ...(!free && { requestDomains: [frameHome] }) }
        });
      }
    }
    await safe(() => DNR.updateSessionRules({ removeRuleIds: [base, base + 1, base + 2], addRules }));
  };
  const next = (queue.get(tabId) ?? Promise.resolve()).then(run, run);
  queue.set(tabId, next);
  return next;
}

export const removeTabGuard = (tabId) => {
  queue.delete(tabId);
  const { rule } = getTab(tabId);
  return rule ? safe(() => DNR.updateSessionRules({ removeRuleIds: [rule, rule + 1, rule + 2] })) : Promise.resolve();
};
