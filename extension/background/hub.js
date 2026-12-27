// Distributes policy to pages and keeps the toolbar badge in step.
import { api, safe } from '../shared/api.js';
import { buildPolicy, isAuthDestination, bypassActive } from '../shared/policy.js';
import { isWebUrl } from '../shared/domain.js';
import { config, getTab, persist } from './state.js';
import { syncTabGuard } from './network.js';

export function policyFor(tabId, url) {
  const tab = getTab(tabId);
  const policy = buildPolicy(config, tab, url);
  if (isWebUrl(url)) {
    // Keep guarding the home domain while the tab passes through a sign-in or payment page.
    const passing = tab.activeLockRoot && tab.activeLockRoot !== policy.siteRoot && isAuthDestination(config, url);
    if (!passing) {
      tab.activeLockRoot = policy.lockRoot;
      tab.locked = policy.mode === 'lock';
      tab.frameHome = policy.mode === 'off' ? '' : policy.siteRoot;
      tab.framesFree = policy.mode === 'off';
    }
  }
  return policy;
}

// Absolute paths: relative ones would resolve against the background folder.
const icons = (prefix) => Object.fromEntries([16, 32, 48].map((size) => [size, `/icons/${prefix}${size}.png`]));
const MODE_ICONS = { off: icons('off-'), watch: icons(''), lock: icons('lock-') };

export function updateBadge(tabId, policy) {
  const tab = getTab(tabId);
  const bypass = bypassActive(tab);
  const text = bypass ? 'GO' : policy.mode === 'off' ? 'OFF' : tab.count ? String(Math.min(tab.count, 999)) : '';
  const color = bypass ? '#d97706' : policy.mode === 'off' ? '#52525b' : policy.mode === 'lock' ? '#e11d48' : '#6352e8';
  safe(() => api.action.setIcon({ tabId, path: MODE_ICONS[policy.mode] }));
  safe(() => api.action.setBadgeText({ tabId, text }));
  safe(() => api.action.setBadgeBackgroundColor({ tabId, color }));
  safe(() => api.action.setBadgeTextColor?.({ tabId, color: '#ffffff' }));
  const label = { off: 'Off', watch: 'Guarding', lock: 'Locked' }[policy.mode];
  safe(() => api.action.setTitle({ tabId, title: `TabLock Shield: ${bypass ? 'Bypass active' : label} · ${tab.count} blocked` }));
}

export async function refresh(tabId) {
  const info = await safe(() => api.tabs.get(tabId));
  if (!info) return;
  const url = info.url || info.pendingUrl || '';
  const policy = policyFor(tabId, url);
  // Apply the network guard before the page learns about the change.
  await syncTabGuard(tabId);
  if (isWebUrl(url)) await safe(() => api.tabs.sendMessage(tabId, { type: 'policy:update', policy }));
  updateBadge(tabId, policy);
  persist();
}

export async function refreshAll() {
  const open = (await safe(() => api.tabs.query({}))) ?? [];
  await Promise.all(open.map((t) => refresh(t.id)));
}
