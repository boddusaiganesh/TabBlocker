// Appearance, shortcuts, backup and the one destructive action.
import { api } from '../../shared/api.js';
import { exportProfile, importProfile } from '../../shared/store.js';
import { el, toggle } from '../dom.js';
import { data, load, applyTheme, head, section, list, item, segmented, setSetting, confirmReset, say } from './common.js';

const SHORTCUT_NAMES = {
  'toggle-lockdown': 'Lock or unlock this tab',
  'smart-bypass': 'Allow next click',
  'toggle-xray': 'X-Ray suspicious layers'
};

const flag = (key, label, hint) => item(label, hint, toggle(data.settings[key], label, (v) => setSetting(key, v)));

async function download() {
  const blob = new Blob([JSON.stringify(await exportProfile(), null, 2)], { type: 'application/json' });
  const link = el('a', { href: URL.createObjectURL(blob), download: 'tablock-shield-profile.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function settings(redraw) {
  const shortcuts = el('div', { class: 'card list' });
  api.commands.getAll().then((commands) =>
    shortcuts.append(...commands.filter((c) => !c.name.startsWith('_')).map((c) =>
      item(SHORTCUT_NAMES[c.name] ?? c.description, '', el('kbd', {}, c.shortcut || 'not set')))));
  const firefox = api.runtime.getURL('').startsWith('moz-');

  const file = el('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', tabindex: '-1', 'aria-label': 'Profile file' });
  file.addEventListener('change', async () => {
    try {
      const selected = file.files[0];
      if (!selected || selected.size > 2_000_000) throw new Error('File is missing or too large.');
      await importProfile(JSON.parse(await selected.text()));
      await load();
      applyTheme();
      redraw();
      say('Profile imported');
    } catch (error) {
      file.value = '';
      say(`Import failed: ${error.message}`);
    }
  });

  return [
    head('Settings'),
    section('Appearance and feedback', '', list(
      item('Theme', '', segmented('Theme', [['dark', 'Dark'], ['light', 'Light'], ['auto', 'System']], data.settings.theme, (v) => setSetting('theme', v))),
      flag('showToasts', 'Show a note on the page when something is blocked', 'The toolbar badge already counts blocks.'),
      flag('keepHistory', 'Keep history on this device', 'The last 300 blocked addresses.'))),
    section('Keyboard shortcuts', firefox
      ? 'Change them in about:addons → gear icon → Manage Extension Shortcuts.'
      : 'Change them at chrome://extensions/shortcuts (edge://, brave:// and so on).', shortcuts),
    section('Backup', '', list(
      item('Export', 'Settings, site rules, statistics and history in one file.',
        el('button', { type: 'button', class: 'btn', id: 'export', onclick: download }, 'Download file')),
      item('Import', 'Replaces your current settings and data. Works across browsers.',
        file, el('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'Choose file…')))),
    section('Danger zone', '', el('div', { class: 'card list danger-zone' },
      item('Reset statistics and history', 'Your settings and site rules are kept. This cannot be undone.',
        el('button', { type: 'button', class: 'btn danger', onclick: () => confirmReset(redraw) }, 'Reset…'))))
  ];
}
