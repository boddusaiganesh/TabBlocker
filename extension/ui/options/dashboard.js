// "What has been happening": status, counters, the last seven days and the noisiest sources.
import { METHOD_LABELS } from '../../shared/constants.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { data, head, section, number, when } from './common.js';

let tip = null;
function hover(node, text) {
  const move = (event) => {
    if (!tip) document.body.append((tip = el('div', { class: 'tooltip' })));
    tip.textContent = text;
    tip.style.left = `${Math.min(event.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${event.clientY + 14}px`;
  };
  node.addEventListener('mousemove', move);
  node.addEventListener('mouseleave', hideTip);
  return node;
}
export function hideTip() {
  tip?.remove();
  tip = null;
}

const nothing = () => el('div', { class: 'card' }, el('p', { class: 'empty' }, 'No data yet.'));

function bars(entries) {
  if (!entries.length) return nothing();
  const top = Math.max(...entries.map(([, n]) => n));
  return el('div', { class: 'card' }, el('div', { class: 'hbars' }, entries.map(([name, n]) =>
    hover(el('div', { class: 'hbar' },
      el('span', { class: 'ellipsis' }, name),
      el('span', {}, el('i', { style: `width:${(n / top) * 100}%` })),
      el('b', {}, number(n))), `${name}: ${number(n)} blocked`))));
}

/** The five largest, with the remainder folded into "Other" when asked. */
function largest(record, label, other) {
  const all = Object.entries(record).sort((a, b) => b[1] - a[1]);
  const top = all.slice(0, 5).map(([key, n]) => [label(key), n]);
  const rest = all.slice(5).reduce((sum, [, n]) => sum + n, 0);
  return other && rest ? [...top, ['Other', rest]] : top;
}

function week(byDay) {
  // The same UTC day keys the recorder writes.
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.now() - (6 - i) * 864e5);
    const key = date.toISOString().slice(0, 10);
    return { name: i === 6 ? 'Today' : date.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }), n: byDay[key] ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.n));
  return {
    today: days[6].n,
    average: Math.round(days.reduce((sum, d) => sum + d.n, 0) / 7),
    chart: el('div', { class: 'card' },
      el('div', { class: 'week' }, days.map((d) =>
        hover(el('div', { class: 'col' },
          el('span', { class: 'val' }, number(d.n)),
          el('div', { class: 'bar', style: `height:${(d.n / max) * 100}%` })), `${d.name}: ${number(d.n)} blocked`))),
      el('div', { class: 'axis' }, days.map((d) => el('span', {}, d.name))))
  };
}

const tile = (label, value, note) =>
  el('div', { class: 'card tile' }, el('span', { class: 'label' }, label), el('strong', {}, value), note);

export function dashboard() {
  const { settings, lists, stats, history } = data;
  const rules = lists.locked.length + lists.allowed.length + lists.blocked.length + lists.trusted.length;
  const days = week(stats.byDay);
  const level = settings.lockEverything ? 'Strict level: every site is locked down' : 'Balanced level on all sites';
  const locked = lists.locked.length ? ` · ${lists.locked.length} ${lists.locked.length === 1 ? 'site' : 'sites'} always locked` : '';

  const status = el('div', { class: 'card hero-status' + (settings.enabled ? '' : ' off') },
    el('span', { class: 'state-icon' }, icon(settings.enabled ? 'shieldCheck' : 'shieldOff')),
    el('div', { class: 'grow' },
      el('b', {}, settings.enabled ? 'Protection is on' : 'Protection is off'),
      el('div', { class: 'muted' }, settings.enabled ? level + locked : 'No site is protected.')),
    el('a', { class: 'btn', href: '#protection' }, settings.enabled ? 'Change level' : 'Turn on'));

  const latest = history.slice(0, 4);
  return [
    head('Dashboard'),
    status,
    el('div', { class: 'tiles' },
      tile('Blocked today', number(days.today), el('span', { class: 'muted small' }, `Daily average this week: ${number(days.average)}`)),
      tile('Blocked all time', number(stats.total), el('span', { class: 'muted small' }, 'Stored only on this device')),
      tile('Sites with your own rules', number(rules), el('a', { class: 'small', href: '#sites' }, 'Manage sites'))),
    section('Last 7 days', 'Popups, redirects and traps blocked each day', days.chart),
    el('div', { class: 'cols' },
      section('What was blocked', '', bars(largest(stats.byMethod, (k) => METHOD_LABELS[k] ?? k, true))),
      section('Noisiest sites', '', bars(largest(stats.bySite, (k) => k)))),
    section('Latest', '',
      latest.length
        ? el('div', { class: 'card' }, el('div', { class: 'table-scroll' }, el('table', {},
          el('thead', {}, el('tr', {},
            el('th', { style: 'width:150px' }, 'When'), el('th', { style: 'width:150px' }, 'What was blocked'),
            el('th', {}, 'Address'), el('th', { style: 'width:170px' }, 'On site'))),
          el('tbody', {}, latest.map((h) => el('tr', {},
            el('td', { class: 'muted' }, when(h.time)),
            el('td', {}, METHOD_LABELS[h.method] ?? h.method),
            el('td', {}, el('div', { class: 'ellipsis mono', title: h.url }, h.url)),
            el('td', {}, el('div', { class: 'ellipsis muted' }, h.site))))))))
        : nothing(),
      el('a', { class: 'btn sm ghost', href: '#activity' }, 'View all'))
  ];
}
