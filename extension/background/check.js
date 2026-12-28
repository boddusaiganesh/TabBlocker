// "Check a link": opens it in a locked tab and keeps the verdict on it current.
import { api, safe } from '../shared/api.js';
import { parseLink, linkReport } from '../shared/linkcheck.js';
import { config, getTab, persist, ready } from './state.js';
import { openLocked } from './actions.js';

/** What can be said before the link is opened, or null if the text holds no web address. */
export function inspectLink(text) {
  const url = parseLink(text);
  return url ? linkReport(config, { url, time: 0 }) : null;
}

export async function openChecked(text) {
  const url = parseLink(text);
  if (url) await openLocked(url);
}

/** Only when the person asks: this is the one place a link leaves this computer. */
export async function openVirusTotal(text) {
  const url = parseLink(text);
  // Its search page wants the address encoded twice.
  if (url) await safe(() => api.tabs.create({ url: 'https://www.virustotal.com/gui/search/' + encodeURIComponent(encodeURIComponent(url)) }));
}

/** The report for a tab that was opened by "Check a link", else null. */
export async function checkReport(tabId) {
  const tab = tabId === undefined ? null : getTab(tabId);
  if (!tab?.check) return null;
  const scan = await safe(() => api.tabs.sendMessage(tabId, { type: 'check:scan' }, { frameId: 0 }));
  if (scan) tab.check.scan = scan;
  return linkReport(config, tab.check, tab.feed, tab.check.scan);
}

export function installLinkCheck() {
  // Once the page has had a moment to show its hand, say the verdict on the page itself.
  api.webNavigation.onCompleted.addListener(async ({ tabId, frameId }) => {
    if (frameId !== 0) return;
    await ready;
    const tab = getTab(tabId);
    if (!tab.check || tab.check.told) return;
    tab.check.told = true;
    persist();
    setTimeout(async () => {
      const report = await checkReport(tabId);
      if (!report) return;
      await safe(() =>
        api.tabs.sendMessage(tabId, { type: 'note', title: 'Link check: ' + report.title, detail: 'Open TabLock to see why' }, { frameId: 0 }));
    }, 2500);
  });
}
