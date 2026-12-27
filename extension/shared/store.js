// Persistent state (storage.local) with validation, so corrupted or imported data is always safe.
import { api } from './api.js';
import { DEFAULT_SETTINGS, DEFAULT_LISTS, DEFAULT_STATS } from './constants.js';
import { cleanDomain } from './domain.js';

const clamp = (n, min, max, fallback) => (Number.isFinite(+n) ? Math.min(max, Math.max(min, Math.round(+n))) : fallback);

export function normalizeSettings(input = {}) {
  const out = { ...DEFAULT_SETTINGS };
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof input?.[key] === typeof fallback) out[key] = input[key];
  }
  out.panicThreshold = clamp(out.panicThreshold, 2, 10, 2);
  out.panicSeconds = clamp(out.panicSeconds, 1, 60, 5);
  out.bypassSeconds = clamp(out.bypassSeconds, 3, 25, 10);
  if (!['oneclick', 'timed'].includes(out.bypassMode)) out.bypassMode = 'oneclick';
  if (!['dark', 'light', 'auto'].includes(out.theme)) out.theme = 'dark';
  return out;
}

export function isValidPattern(pattern) {
  if (typeof pattern !== 'string' || !pattern || pattern.length > 300) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

/** A CSS selector that cannot break out of the style rule it is placed in. */
export const isSafeSelector = (selector) =>
  typeof selector === 'string' && !!selector && selector.length <= 500 && !/[{}<;@]|\/\*/.test(selector);

const domains = (value, fallback = []) =>
  Array.isArray(value) ? [...new Set(value.map(cleanDomain).filter(Boolean))] : [...fallback];

export function normalizeLists(input = {}) {
  const locked = new Map();
  for (const entry of Array.isArray(input?.locked) ? input.locked : []) {
    const domain = cleanDomain(entry?.domain ?? entry);
    if (domain) locked.set(domain, { domain, domainLock: !!entry?.domainLock });
  }
  const rules = (Array.isArray(input?.rules) ? input.rules : [])
    .filter((r) => r && ['lock', 'allow', 'block'].includes(r.type) && isValidPattern(r.pattern))
    .map((r, i) => ({ id: String(r.id || `r${Date.now()}${i}`), type: r.type, pattern: r.pattern, enabled: r.enabled !== false }));
  return {
    locked: [...locked.values()],
    allowed: domains(input?.allowed),
    blocked: domains(input?.blocked),
    auth: domains(input?.auth, DEFAULT_LISTS.auth),
    trusted: domains(input?.trusted),
    rules,
    hidden: (Array.isArray(input?.hidden) ? input.hidden : [])
      .map((h) => ({
        domain: cleanDomain(h?.domain),
        selector: h?.selector,
        label: typeof h?.label === 'string' ? h.label.slice(0, 60) : ''
      }))
      .filter((h) => h.domain && isSafeSelector(h.selector))
      .slice(0, 500)
  };
}

export function normalizeStats(input = {}) {
  const counters = (obj) =>
    Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([, v]) => Number.isFinite(v)));
  return {
    total: Number.isFinite(input?.total) ? input.total : DEFAULT_STATS.total,
    byMethod: counters(input?.byMethod),
    byDay: counters(input?.byDay),
    bySite: counters(input?.bySite)
  };
}

export function normalizeHistory(input) {
  return (Array.isArray(input) ? input : [])
    .filter((e) => e && typeof e.url === 'string' && typeof e.method === 'string')
    .slice(0, 300)
    .map((e) => ({
      id: String(e.id),
      url: e.url.slice(0, 2000),
      method: e.method,
      site: String(e.site || ''),
      time: Number(e.time) || 0
    }));
}

export async function loadAll() {
  const data = await api.storage.local.get(['settings', 'lists', 'stats', 'history']);
  return {
    settings: normalizeSettings(data.settings),
    lists: normalizeLists(data.lists),
    stats: normalizeStats(data.stats),
    history: normalizeHistory(data.history)
  };
}

export const saveSettings = (settings) => api.storage.local.set({ settings: normalizeSettings(settings) });
export const saveLists = (lists) => api.storage.local.set({ lists: normalizeLists(lists) });

export async function exportProfile() {
  return { app: 'tablock-shield', schema: 1, exportedAt: new Date().toISOString(), ...(await loadAll()) };
}

export async function importProfile(data) {
  if (!data || data.app !== 'tablock-shield') throw new Error('This file is not a TabLock Shield profile.');
  await api.storage.local.set({
    settings: normalizeSettings(data.settings),
    lists: normalizeLists(data.lists),
    stats: normalizeStats(data.stats),
    history: normalizeHistory(data.history)
  });
}
