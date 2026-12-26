// The stored history, searchable and paged.
import { METHOD_LABELS } from '../../shared/constants.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { data, head, select, searchBox, confirmReset, when, daysAgo, say } from './common.js';
import { createTable } from './table.js';

export function activity(redraw) {
  const { history, settings } = data;
  const label = (h) => METHOD_LABELS[h.method] ?? h.method;
  const unique = (value) => [...new Set(history.map(value).filter(Boolean))].sort().map((v) => [v, v]);
  let table = null;
  const filter = () => {
    reset.hidden = !(search.input.value || range.value || kind.value || site.value);
    table.first();
  };

  const search = searchBox('Search addresses and sites', filter);
  const range = select('Time', [['', 'Any time'], ['0', 'Today'], ['1', 'Last 2 days'], ['6', 'Last 7 days']], '', filter);
  const kind = select('Type', [['', 'All types'], ...unique(label)], '', filter);
  const site = select('Site', [['', 'All sites'], ...unique((h) => h.site)], '', filter);
  const reset = el('button', {
    type: 'button',
    class: 'btn ghost',
    hidden: true,
    onclick: () => {
      search.input.value = range.value = kind.value = site.value = '';
      filter();
    }
  }, 'Clear filters');

  table = createTable({
    rows: () => data.history.slice(),
    noun: ['entry', 'entries'],
    size: 25,
    fit: true,
    empty: () => (data.history.length ? 'Nothing matches these filters.' : settings.keepHistory ? 'Nothing blocked yet.' : 'History is switched off in Settings.'),
    test: (h) => {
      const text = search.input.value.trim().toLowerCase();
      return (!text || `${h.url} ${h.site}`.toLowerCase().includes(text)) &&
        (!kind.value || label(h) === kind.value) && (!site.value || h.site === site.value) &&
        (range.value === '' || daysAgo(h.time) <= Number(range.value));
    },
    columns: [
      { label: 'When', width: 150, value: (h) => h.time, cell: (h) => el('span', { class: 'muted' }, when(h.time)) },
      { label: 'What was blocked', width: 170, value: label, cell: label },
      { label: 'Address', cell: (h) => el('div', { class: 'ellipsis mono', title: h.url }, h.url) },
      { label: 'On site', width: 170, value: (h) => h.site, cell: (h) => el('div', { class: 'ellipsis muted', title: h.site }, h.site) },
      {
        label: '',
        width: 52,
        // Never hand a hijacker's command back to the clipboard.
        cell: (h) => h.method !== 'clipboard' && el('button', {
          type: 'button',
          class: 'iconbtn',
          'aria-label': 'Copy address',
          title: 'Copy address',
          onclick: async () => {
            await navigator.clipboard.writeText(h.url);
            say('Address copied');
          }
        }, icon('copy'))
      }
    ]
  });

  return [
    head('Activity', el('button', { type: 'button', class: 'btn', onclick: () => confirmReset(redraw) }, 'Clear history')),
    el('div', { class: 'toolbar' }, search.node, range, kind, site, reset),
    table.node,
    el('p', { class: 'muted small' }, 'The last 300 blocked addresses, stored only on this device.')
  ];
}
