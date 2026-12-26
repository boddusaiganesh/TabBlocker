import { api } from '../../shared/api.js';
import { loadAll, saveSettings, saveLists, exportProfile, importProfile, isValidPattern } from '../../shared/store.js';
import { METHOD_LABELS, DEFAULT_AUTH_DOMAINS } from '../../shared/constants.js';
import { cleanDomain } from '../../shared/domain.js';
import { el } from '../dom.js';
import { settingRow, numberRow, selectRow } from './fields.js';

let data = await loadAll();
let current = location.hash.slice(1) || 'overview';
const panel = document.getElementById('panel');

function say(text) {
  const toast = document.getElementById('toast');
  toast.textContent = text;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => (toast.textContent = ''), 2500);
}

async function setSetting(key, value) {
  data.settings = { ...data.settings, [key]: value };
  await saveSettings(data.settings);
  document.body.dataset.theme = data.settings.theme;
  say('Saved');
}

async function setLists(patch) {
  data.lists = { ...data.lists, ...patch };
  await saveLists(data.lists);
  render();
  say('Saved');
}

const card = (...rows) => el('section', { class: 'card' }, rows);
const box = (title, hint, ...content) =>
  el('section', { class: 'card pad' }, el('h2', {}, title), hint && el('p', { class: 'muted' }, hint), content);
const flag = (key, label, hint) => settingRow(label, hint, data.settings[key], (v) => setSetting(key, v));
const num = (key, label, hint, min, max) => numberRow(label, hint, data.settings[key], min, max, (v) => setSetting(key, v));
const removeButton = (label, onclick) => el('button', { type: 'button', 'aria-label': `Remove ${label}`, onclick }, 'Remove');

function domainList(key, title, hint) {
  const input = el('input', { type: 'text', placeholder: 'example.com', 'aria-label': `Add to ${title}` });
  const values = data.lists[key];
  return box(title, hint,
    el('form', {
      class: 'add',
      onsubmit: (e) => {
        e.preventDefault();
        const domain = cleanDomain(input.value);
        if (!domain) return say('Enter a valid domain');
        const item = key === 'locked' ? { domain, domainLock: true } : domain;
        setLists({ [key]: [...values.filter((v) => (v.domain ?? v) !== domain), item] });
      }
    }, input, el('button', {}, 'Add')),
    el('ul', { class: 'items' }, values.map((value) => {
      const name = value.domain ?? value;
      return el('li', {},
        el('span', {}, name),
        key === 'locked' && el('button', {
          type: 'button',
          onclick: () => setLists({ locked: values.map((v) => (v === value ? { ...v, domainLock: !v.domainLock } : v)) })
        }, value.domainLock ? 'Domain lock: on' : 'Domain lock: off'),
        removeButton(name, () => setLists({ [key]: values.filter((v) => v !== value) }))
      );
    }))
  );
}

function ruleList() {
  const pattern = el('input', { type: 'text', placeholder: 'Regex, e.g. ^https://[^/]*stream', 'aria-label': 'URL pattern' });
  const type = el('select', { 'aria-label': 'Rule action' },
    el('option', { value: 'lock' }, 'Auto-lock matching pages'),
    el('option', { value: 'allow' }, 'Pause shield on matching pages'),
    el('option', { value: 'block' }, 'Block matching destinations')
  );
  const { rules } = data.lists;
  return box('Regex URL rules', 'Patterns are case-insensitive and tested against the full URL.',
    el('form', {
      class: 'add',
      onsubmit: (e) => {
        e.preventDefault();
        if (!isValidPattern(pattern.value)) return say('That is not a valid regular expression');
        setLists({ rules: [...rules, { id: crypto.randomUUID(), type: type.value, pattern: pattern.value, enabled: true }] });
      }
    }, type, pattern, el('button', {}, 'Add rule')),
    el('ul', { class: 'items' }, rules.map((rule) =>
      el('li', {},
        el('span', {}, `${rule.type.toUpperCase()}  ${rule.pattern}`),
        el('button', { type: 'button', onclick: () => setLists({ rules: rules.map((r) => (r === rule ? { ...r, enabled: !r.enabled } : r)) }) }, rule.enabled ? 'Enabled' : 'Disabled'),
        removeButton(rule.pattern, () => setLists({ rules: rules.filter((r) => r !== rule) }))
      )
    ))
  );
}

function hiddenList() {
  const { hidden } = data.lists;
  return box('Hidden elements', 'Picked with “Hide element” in the toolbar popup.',
    hidden.length
      ? el('ul', { class: 'items' }, hidden.map((h) =>
          el('li', {},
            el('span', { title: h.selector }, `${h.domain}  ${h.selector}`),
            removeButton(h.selector, () => setLists({ hidden: hidden.filter((x) => x !== h) })))))
      : el('p', { class: 'muted' }, 'Nothing hidden yet.'));
}

function bars(record, label = (k) => k) {
  const entries = Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!entries.length) return el('p', { class: 'muted' }, 'No data yet.');
  const max = entries[0][1];
  return entries.map(([key, value]) =>
    el('div', { class: 'bar' }, el('span', {}, label(key)), el('i', { style: `width:${(value / max) * 100}%` }), el('span', {}, String(value)))
  );
}

async function choose(lockEverything) {
  await setSetting('lockEverything', lockEverything);
  current = location.hash = 'overview';
  render();
}

const SECTIONS = {
  welcome: ['Choose your protection', () => [
    box('Balanced (recommended)',
      'Your own clicks on links still work. Popups that scripts aim at other sites are blocked, and a burst locks the tab.',
      el('div', {}, el('button', { type: 'button', onclick: () => choose(false) }, 'Use Balanced'))),
    box('Strict',
      'Lockdown on every site: no new tabs or script redirects, except your Ctrl/Cmd/middle clicks and trusted sign-in or payment domains.',
      el('div', {}, el('button', { type: 'button', onclick: () => choose(true) }, 'Use Strict'))),
    el('p', { class: 'muted' }, 'You can change this at any time under Protection → “Lock down every site”.')
  ]],
  overview: ['Overview', () => {
    const { stats, history, lists } = data;
    const metric = (value, label) => el('div', { class: 'card pad' }, el('strong', {}, String(value)), el('span', { class: 'muted' }, label));
    return [
      el('div', { class: 'grid' },
        metric(stats.total, 'threats blocked'),
        metric(stats.byDay[new Date().toISOString().slice(0, 10)] ?? 0, 'blocked today'),
        metric(lists.locked.length, 'always-locked sites')),
      box('By method', '', bars(stats.byMethod, (k) => METHOD_LABELS[k] ?? k)),
      box('Noisiest sites', '', bars(stats.bySite)),
      box('Recent history', 'Stored only on this device.',
        el('ul', { class: 'items' }, history.slice(0, 50).map((h) =>
          el('li', {}, el('span', { title: h.url }, h.url), el('span', { class: 'muted' }, `${METHOD_LABELS[h.method] ?? h.method} · ${h.site}`)))),
        el('div', {}, el('button', {
          type: 'button',
          onclick: async () => {
            await api.storage.local.set({ history: [], stats: { total: 0, byMethod: {}, byDay: {}, bySite: {} } });
            data = await loadAll();
            render();
          }
        }, 'Reset statistics and history')))
    ];
  }],
  protection: ['Protection', () => [
    card(
      flag('enabled', 'TabLock Shield enabled', 'Master switch for every layer.'),
      flag('lockEverything', 'Lock down every site', 'Block all new tabs everywhere unless the site is paused.'),
      flag('domainLockByDefault', 'Domain lock by default', 'New locks also block same-tab redirects to other domains.'),
      flag('blockOverlays', 'Neutralize invisible overlays', 'Disarm transparent click-hijacking layers.'),
      flag('blockUnloadTraps', 'Kill leave-page traps', 'Suppress “Are you sure you want to leave?” on locked pages.'),
      flag('allowModifierClicks', 'Honour Ctrl/Cmd/Shift/middle clicks', 'Your own explicit new-tab clicks still work when locked.'),
      flag('decoyWindows', 'Stealth decoy windows', 'Blocked popups receive a fake window so sites do not notice.'),
      flag('networkGuard', 'Network-level redirect guard', 'Catches server redirects on domain-locked tabs.'),
      flag('adNetworkRules', 'Block known popunder networks', 'A small offline filter list.'),
      flag('popupList', 'Block listed popup destinations', 'About 2,500 addresses from EasyList, kept on this device.'),
      flag('guardRedirects', 'Stop redirects to other sites', 'Scripts and embedded frames may not move the tab away on their own.'),
      flag('strictPopups', 'No script-opened windows at all', 'Stops even same-site and blank popups, so none can flash. Breaks print and some payment windows.')
    ),
    card(
      flag('clipboardGuard', 'Clipboard hijack guard', 'Stops pages putting a command on your clipboard (fake “prove you are human” checks).'),
      flag('downloadGuard', 'Block forced downloads', 'Programs and installers that a script starts downloading by itself.'),
      flag('notificationGuard', 'Block notification nagging', 'Prompts on page load, or from a page that already had something blocked.'),
      flag('trapGuard', 'Block screen take-over', 'Full-screen and cursor capture from a stray click, and endless dialog loops.'),
      flag('historyGuard', 'Keep the Back button working', 'Stops pages adding history entries you did not click for.'),
      flag('skipRedirects', 'Skip “you are leaving” pages', 'Go straight to the address inside a redirect link.'),
      flag('stripTracking', 'Remove tracking parameters', 'Drops utm_…, fbclid, gclid and similar from addresses.')
    ),
    card(
      selectRow('Theme', 'Appearance of extension pages.', data.settings.theme, [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Match system']], (v) => setSetting('theme', v)),
      flag('showToasts', 'On-page toasts', 'Off by default: the toolbar badge is usually enough.'),
      flag('hoverPreview', 'Link destination preview', 'Show where external links really go, including redirectors.'),
      flag('keepHistory', 'Keep local history', 'Remember the last 300 blocked URLs on this device.')
    )
  ]],
  sites: ['Sites & rules', () => [
    domainList('locked', 'Always-locked sites', 'Lockdown engages automatically on these domains and their subdomains.'),
    domainList('allowed', 'Paused sites (whitelist)', 'TabLock stays out of the way here.'),
    domainList('blocked', 'Blocked destinations (blacklist)', 'Never opened or navigated to, even during a bypass.'),
    ruleList(),
    hiddenList()
  ]],
  exceptions: ['Sign-in & payments', () => [
    domainList('auth', 'Trusted OAuth and payment domains', 'HTTPS popups and redirects to these hosts are always permitted.'),
    el('div', {}, el('button', { type: 'button', onclick: () => setLists({ auth: [...DEFAULT_AUTH_DOMAINS] }) }, 'Restore defaults')),
    domainList('trusted', 'Always-allowed destinations', 'Added with “Always allow” in the blocked feed. Popups and redirects to them are never blocked.')
  ]],
  automation: ['Automation', () => [
    card(
      flag('panicShield', 'Panic Auto-Shield', 'Auto-lock a tab that fires a burst of popups or redirects.'),
      num('panicThreshold', 'Attempts that trigger it', '', 2, 10),
      num('panicSeconds', 'Within this many seconds', '', 1, 60)
    ),
    card(
      selectRow('Smart Bypass style', 'What “Allow next click” permits.', data.settings.bypassMode,
        [['oneclick', 'One popup or redirect'], ['timed', 'Everything until the timer ends']], (v) => setSetting('bypassMode', v)),
      num('bypassSeconds', 'Bypass duration (seconds)', '', 3, 25)
    )
  ]],
  shortcuts: ['Shortcuts', () => {
    const list = el('section', { class: 'card' });
    api.commands.getAll().then((commands) =>
      list.append(...commands.filter((c) => !c.name.startsWith('_')).map((c) =>
        el('div', { class: 'setting' }, el('span', {}, c.description), el('kbd', {}, c.shortcut || 'not set')))));
    const firefox = api.runtime.getURL('').startsWith('moz-');
    return [list, el('p', { class: 'muted' }, firefox
      ? 'Change these in about:addons → gear icon → Manage Extension Shortcuts.'
      : 'Change these at chrome://extensions/shortcuts (brave://, edge://, etc.).')];
  }],
  backup: ['Backup', () => {
    const file = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Profile file' });
    file.addEventListener('change', async () => {
      try {
        const selected = file.files[0];
        if (!selected || selected.size > 2_000_000) throw new Error('File is missing or too large.');
        await importProfile(JSON.parse(await selected.text()));
        data = await loadAll();
        render();
        say('Profile imported');
      } catch (error) {
        say(`Import failed: ${error.message}`);
      }
    });
    return [
      box('Export profile', 'Settings, site rules, statistics and history as one JSON file.',
        el('div', {}, el('button', {
          type: 'button',
          onclick: async () => {
            const blob = new Blob([JSON.stringify(await exportProfile(), null, 2)], { type: 'application/json' });
            const link = el('a', { href: URL.createObjectURL(blob), download: 'tablock-shield-profile.json' });
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }
        }, 'Download .json'))),
      box('Import profile', 'Works across Chrome, Brave, Edge, Firefox and friends. Replaces current data.', file)
    ];
  }]
};

function render() {
  if (!SECTIONS[current]) current = 'overview';
  document.body.dataset.theme = data.settings.theme;
  document.getElementById('nav').replaceChildren(
    el('div', { class: 'brand' }, 'TabLock Shield'),
    // The first-run page is reached once, after installing; it has no tab of its own.
    ...Object.entries(SECTIONS).filter(([id]) => id !== 'welcome').map(([id, [title]]) =>
      el('button', {
        type: 'button',
        'aria-current': id === current ? 'page' : false,
        onclick: () => {
          current = id;
          location.hash = id;
          render();
        }
      }, title))
  );
  panel.replaceChildren(el('h1', {}, SECTIONS[current][0]), ...SECTIONS[current][1]().flat());
}

render();
