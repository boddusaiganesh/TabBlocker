// First run: one question, two answers.
import { api } from '../../shared/api.js';
import { el } from '../dom.js';
import { icon, brand } from '../icons.js';
import { data, setSetting } from './common.js';

const OPTIONS = [
  [false, 'Balanced', [
    'Blocks popups and popunders from scripts',
    'Stops forced redirects to other sites',
    'Links you click still open normally',
    'A burst of popups locks that tab'
  ], []],
  [true, 'Strict', [
    'Everything Balanced does',
    'No new tabs or windows from any page',
    'Sign-in and payment services still work'
  ], ['New-tab links need Ctrl or middle click']]
];

export function welcome() {
  let strict = data.settings.lockEverything;
  const point = (text, good) => el('li', { class: good ? '' : 'no' }, icon(good ? 'check' : 'minus'), el('span', {}, text));
  const cards = OPTIONS.map(([value, name, gains, costs]) =>
    el('button', {
      type: 'button',
      class: 'level',
      'aria-pressed': String(value === strict),
      onclick: () => {
        strict = value;
        cards.forEach((card, i) => card.setAttribute('aria-pressed', String(OPTIONS[i][0] === strict)));
      }
    },
    el('strong', {}, el('span', { class: 'radio' }), name, !value && el('span', { class: 'badge accent' }, 'Recommended')),
    el('ul', { class: 'checks' }, gains.map((t) => point(t, true)), costs.map((t) => point(t, false)))));

  const finish = el('button', {
    type: 'button',
    class: 'btn primary finish',
    onclick: async () => {
      await setSetting('lockEverything', strict);
      const tab = await api.tabs.getCurrent();
      if (tab) await api.tabs.remove(tab.id);
    }
  }, 'Start browsing');

  return [el('div', { class: 'center' }, el('div', { class: 'welcome' },
    brand(),
    el('div', {}, el('h1', {}, 'How strict should TabLock be?'),
      el('p', { class: 'muted' }, 'Pick one to finish setting up. You can change it at any time under Protection.')),
    el('div', { class: 'levels' }, cards),
    finish,
    el('p', { class: 'muted small' }, icon('device'), ' Everything runs on this device. Nothing is sent anywhere.')))];
}
