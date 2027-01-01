// "How strict": the level first, then every switch grouped by what it protects against.
import { el, toggle } from '../dom.js';
import { icon } from '../icons.js';
import { data, head, section, list, item, segmented, setSetting } from './common.js';

const flag = (key, label, hint) => item(label, hint, toggle(data.settings[key], label, (v) => setSetting(key, v)));

const advanced = (...rows) =>
  el('details', {}, el('summary', {}, el('span', { class: 'chev' }, icon('chev')), `Advanced (${rows.length})`), rows);

function numberInput(key, label, min, max) {
  const input = el('input', { class: 'input num', type: 'number', min, max, value: data.settings[key], 'aria-label': label });
  input.addEventListener('change', () => {
    const next = Math.min(max, Math.max(min, Math.round(Number(input.value)) || data.settings[key]));
    input.value = String(next);
    setSetting(key, next);
  });
  return input;
}

const LEVELS = [
  [false, 'Balanced', 'Your clicks work normally. Script popups and forced redirects are blocked.'],
  [true, 'Strict', 'Lockdown everywhere: no new tabs unless you Ctrl or middle click. Sign-in and payments still work.']
];

export function levels() {
  const cards = LEVELS.map(([strict, name, text]) =>
    el('button', {
      type: 'button',
      class: 'level',
      'aria-pressed': String(data.settings.lockEverything === strict),
      onclick: () => {
        cards.forEach((card, i) => card.setAttribute('aria-pressed', String(LEVELS[i][0] === strict)));
        setSetting('lockEverything', strict);
      }
    },
    el('strong', {}, el('span', { class: 'radio' }), name, !strict && el('span', { class: 'badge accent' }, 'Recommended')),
    el('span', { class: 'muted' }, text)));
  return el('div', { class: 'levels' }, cards);
}

export function protection() {
  return [
    head('Protection', el('label', { class: 'switch-row' }, 'TabLock is on',
      toggle(data.settings.enabled, 'TabLock enabled', (v) => setSetting('enabled', v)))),
    section('Protection level', 'Start here. Most people never need to change anything below.', levels()),
    section('Popups and new tabs', '', list(
      flag('blockOverlays', 'Disarm click layers and floating adverts', 'Transparent layers that steal your click, and ad boxes laid over the page.'),
      flag('popupList', 'Block listed popup addresses', 'About 2,500 addresses from EasyList, kept on this device.'),
      flag('adNetworkRules', 'Block known popunder networks', 'A small offline filter list.'),
      advanced(
        flag('strictPopups', 'No script-opened windows at all', 'So none can flash. Breaks print and some payment windows.'),
        flag('allowModifierClicks', 'Allow my Ctrl, Shift and middle clicks', 'Your own new-tab clicks work even when locked.'),
        flag('decoyWindows', 'Decoy windows', 'Hands blocked popups a fake window so the site does not notice.')))),
    section('Redirects', '', list(
      flag('guardRedirects', 'Stop redirects to other sites', 'Scripts and embedded frames cannot move your tab on their own.'),
      flag('skipRedirects', 'Skip “you are leaving” pages', 'Go straight to the address inside a redirect link.'),
      flag('historyGuard', 'Keep the Back button working', 'No history entries you did not click for.'),
      advanced(
        flag('domainLockByDefault', 'New locks also block redirects', 'Turns on domain lock whenever you lock a tab or site.'),
        flag('networkGuard', 'Catch server redirects', 'Applies to tabs with domain lock.'),
        flag('blockUnloadTraps', 'Remove leave-page traps', 'Hides “Are you sure you want to leave?” on locked pages.')))),
    section('Scams and page traps', '', list(
      flag('clipboardGuard', 'Guard the clipboard', 'Stops fake “prove you are human” checks planting a command.'),
      flag('lockDownloads', 'Block every download in Lockdown', 'Any file, however it starts. “Allow next click” lets one through.'),
      flag('downloadGuard', 'Block forced downloads', 'Programs and installers that start downloading by themselves.'),
      flag('notificationGuard', 'Block notification nagging', 'Prompts on page load, or from a page that already had something blocked.'),
      flag('trapGuard', 'Block screen take-over', 'Full screen and cursor capture from a stray click, and endless dialog loops.'))),
    section('Privacy and links', '', list(
      flag('stripTracking', 'Remove tracking from addresses', 'Drops utm_…, fbclid, gclid and similar.'),
      flag('hoverPreview', 'Show where links really go', 'A small preview when you hover a link to another site.'))),
    section('Automatic responses', '', list(
      item('Panic Auto-Shield',
        el('span', {}, 'Lock a tab after ', numberInput('panicThreshold', 'Attempts', 2, 10), ' attempts within ',
          numberInput('panicSeconds', 'Seconds', 1, 60), ' seconds.'),
        toggle(data.settings.panicShield, 'Panic Auto-Shield', (v) => setSetting('panicShield', v))),
      item('“Allow next click” lets through',
        el('span', {}, 'Ends after ', numberInput('bypassSeconds', 'Bypass seconds', 3, 25), ' seconds.'),
        segmented('Allow next click lets through', [['oneclick', 'One popup or redirect'], ['timed', 'Everything']],
          data.settings.bypassMode, (v) => setSetting('bypassMode', v)))))
  ];
}
