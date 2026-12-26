// Blocked-event feed, statistics, threat score. Everything stays in local storage.
import { METHOD_WEIGHTS, METHOD_LABELS } from '../shared/constants.js';
import { unwrapUrl } from '../shared/domain.js';
import { config, getTab, persist } from './state.js';

const bump = (obj, key) => (obj[key] = (obj[key] || 0) + 1);

export function record(tabId, { method, url, allowed = false, site = '' }) {
  if (!METHOD_LABELS[method]) return;
  const tab = getTab(tabId);
  const now = Date.now();
  const seen = tab.feed.findIndex((e) => e.url === url && e.method === method && e.allowed === allowed);
  // The same event reported by two layers at once is one event.
  if (seen >= 0 && now - tab.feed[seen].time < 300) return;

  const previous = seen >= 0 ? tab.feed.splice(seen, 1)[0] : null;
  const real = unwrapUrl(url);
  const entry = {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    url,
    real: real !== url ? real : '',
    method,
    allowed,
    site: site || tab.root,
    time: now,
    count: (previous?.count ?? 0) + 1
  };
  tab.feed.unshift(entry);
  tab.feed.length = Math.min(tab.feed.length, 40);

  if (!allowed) {
    tab.count += 1;
    tab.score = Math.min(100, tab.score + (METHOD_WEIGHTS[method] ?? 10));
    const { stats } = config;
    stats.total += 1;
    bump(stats.byMethod, method);
    bump(stats.byDay, new Date(now).toISOString().slice(0, 10));
    if (entry.site) bump(stats.bySite, entry.site);
    const days = Object.keys(stats.byDay).sort();
    days.slice(0, Math.max(0, days.length - 60)).forEach((d) => delete stats.byDay[d]);
    const sites = Object.entries(stats.bySite).sort((a, b) => b[1] - a[1]);
    if (sites.length > 100) stats.bySite = Object.fromEntries(sites.slice(0, 100));
    if (config.settings.keepHistory) {
      config.history.unshift({ id: entry.id, url, method, site: entry.site, time: now });
      config.history.length = Math.min(config.history.length, 300);
    }
  }
  persist();
}
