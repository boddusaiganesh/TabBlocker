// In-memory cache of configuration and per-tab state, mirrored to storage so it survives
// service-worker suspension (session) and browser restarts (local).
import { api, safe } from '../shared/api.js';
import { loadAll, normalizeSettings, normalizeLists, normalizeStats, normalizeHistory } from '../shared/store.js';

export const config = { settings: null, lists: null, stats: null, history: null };
const tabs = new Map();
let written = { stats: '', history: '' };
let timer = 0;

export const ready = (async () => {
  Object.assign(config, await loadAll());
  const session = await safe(() => api.storage.session.get('tabs'));
  for (const [id, value] of Object.entries(session?.tabs ?? {})) tabs.set(Number(id), { ...freshTab(), ...value });
})();

function freshTab() {
  return {
    tabLock: null, unlocked: '', panic: false, bypass: null, xray: false,
    root: '', committedRoot: '', committedUrl: '', activeLockRoot: null, locked: false, allowUntil: 0, downloadUntil: 0,
    request: null, intent: null, leash: null, check: null, frameRoots: [], rule: 0, frameHome: '', framesFree: false, repeat: false,
    count: 0, score: 0, feed: [], strikes: [], grants: [], suspects: [], children: []
  };
}

export function getTab(tabId) {
  if (!tabs.has(tabId)) tabs.set(tabId, freshTab());
  return tabs.get(tabId);
}

/** First of the three session-rule ids this tab owns. Tab ids are too large to build ids from. */
export function ruleBase(tab) {
  if (!tab.rule) tab.rule = Math.max(0, ...[...tabs.values()].map((t) => t.rule)) + 3;
  return tab.rule;
}

export const dropTab = (tabId) => tabs.delete(tabId);
export const tabIds = () => [...tabs.keys()];

export function persist() {
  if (timer) return;
  timer = setTimeout(async () => {
    timer = 0;
    written = { stats: JSON.stringify(config.stats), history: JSON.stringify(config.history) };
    await safe(() => api.storage.local.set({ stats: config.stats, history: config.history }));
    await safe(() => api.storage.session.set({ tabs: Object.fromEntries(tabs) }));
  }, 150);
}

/** Apply external edits (options page, import). Returns true when rules or settings changed. */
export function absorb(changes) {
  if (changes.settings) config.settings = normalizeSettings(changes.settings.newValue);
  if (changes.lists) config.lists = normalizeLists(changes.lists.newValue);
  for (const [key, normalize] of [['stats', normalizeStats], ['history', normalizeHistory]]) {
    if (changes[key] && JSON.stringify(changes[key].newValue) !== written[key]) config[key] = normalize(changes[key].newValue);
  }
  return !!(changes.settings || changes.lists);
}
