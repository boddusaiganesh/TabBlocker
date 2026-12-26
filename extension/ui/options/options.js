// The settings app: a sidebar and one page at a time, chosen by the address hash.
import { api } from '../../shared/api.js';
import { el } from '../dom.js';
import { icon, brand } from '../icons.js';
import { data, load, applyTheme } from './common.js';
import { dashboard, hideTip } from './dashboard.js';
import { protection } from './protection.js';
import { sites } from './sites.js';
import { activity } from './activity.js';
import { settings } from './settings.js';
import { welcome } from './welcome.js';

const PAGES = {
  dashboard: ['Dashboard', 'home', dashboard],
  protection: ['Protection', 'shield', protection],
  sites: ['Sites', 'globe', sites],
  activity: ['Activity', 'list', activity],
  settings: ['Settings', 'sliders', settings]
};
// Older links keep working.
const ALIASES = { overview: 'dashboard', exceptions: 'sites', automation: 'protection', shortcuts: 'settings', backup: 'settings' };

const nav = document.getElementById('nav');
const panel = document.getElementById('panel');

const currentPage = () => {
  const hash = location.hash.slice(1);
  if (hash === 'welcome') return hash;
  return PAGES[hash] ? hash : ALIASES[hash] ?? 'dashboard';
};

function render() {
  const current = currentPage();
  applyTheme();
  hideTip();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  document.body.classList.toggle('bare', current === 'welcome');
  nav.replaceChildren(
    brand(),
    ...Object.entries(PAGES).map(([id, [title, image]]) =>
      el('a', { href: '#' + id, 'aria-current': id === current ? 'page' : false }, icon(image), title)),
    el('div', { class: 'note' }, icon('device'), el('span', {}, 'Everything stays on this device. No account, no tracking.'))
  );
  const page = current === 'welcome' ? welcome : PAGES[current][2];
  panel.replaceChildren(...page(render).flat());
  scrollTo(0, 0);
}

await load();
addEventListener('hashchange', render);
// The popup and the background write to storage too: keep this copy current so a save here does not undo theirs.
api.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ['settings', 'lists', 'stats', 'history'].some((key) => key in changes)) load().then(() => data.settings && applyTheme());
});
render();
