// Every per-site choice in one place: rules, sign-in domains, hidden elements and patterns.
import { DEFAULT_AUTH_DOMAINS } from '../../shared/constants.js';
import { cleanDomain } from '../../shared/domain.js';
import { isValidPattern } from '../../shared/store.js';
import { el, toggle } from '../dom.js';
import { icon } from '../icons.js';
import { data, head, section, list, item, select, searchBox, removeButton, setLists, say } from './common.js';
import { createTable } from './table.js';

// Screen name of each rule, and the stored list behind it.
const RULES = [['locked', 'Always locked'], ['allowed', 'Protection off'], ['blocked', 'Blocked'], ['trusted', 'Always allowed']];
const NAMES = Object.fromEntries(RULES);

const rows = () => RULES.flatMap(([key]) =>
  data.lists[key].map((value) => ({ rule: key, domain: value.domain ?? value, domainLock: !!value.domainLock })));

const without = (key, domain) => data.lists[key].filter((value) => (value.domain ?? value) !== domain);
const entry = (rule, domain, domainLock) => (rule === 'locked' ? { domain, domainLock } : domain);
const place = (rule, domain, domainLock = true) => [...without(rule, domain), entry(rule, domain, domainLock)];

function siteRules() {
  let filter = 'all';
  let table = null;
  const search = searchBox('Search sites', () => table.first());
  const filters = el('div', { class: 'filters' });

  function paintFilters() {
    const all = rows();
    filters.replaceChildren(...[['all', 'All'], ...RULES].map(([key, name]) =>
      el('button', {
        type: 'button',
        class: 'filter',
        'aria-pressed': String(key === filter),
        onclick: () => {
          filter = key;
          paintFilters();
          table.first();
        }
      }, `${name} ${key === 'all' ? all.length : all.filter((r) => r.rule === key).length}`)));
  }

  async function change(patch) {
    await setLists(patch);
    paintFilters();
    table.draw();
  }

  table = createTable({
    rows,
    noun: ['site', 'sites'],
    sizes: [10, 25, 50],
    empty: () => (rows().length ? 'No site matches.' : 'No site rules yet.'),
    test: (r) => (filter === 'all' || r.rule === filter) && r.domain.includes(search.input.value.trim().toLowerCase()),
    columns: [
      { label: 'Site', value: (r) => r.domain, cell: (r) => el('div', { class: 'ellipsis domain', title: r.domain }, r.domain) },
      {
        label: 'Rule',
        width: 180,
        value: (r) => NAMES[r.rule],
        cell: (r) => select(`Rule for ${r.domain}`, RULES, r.rule, async (next) => {
          await change({ [r.rule]: without(r.rule, r.domain), [next]: place(next, r.domain) });
          say('Saved');
        })
      },
      {
        label: 'Block redirects',
        width: 150,
        cell: (r) => r.rule === 'locked'
          ? toggle(r.domainLock, `Block redirects for ${r.domain}`, async (on) => {
            await setLists({ locked: data.lists.locked.map((v) => (v.domain === r.domain ? { ...v, domainLock: on } : v)) });
            say('Saved');
          })
          : el('span', { class: 'muted' }, '–')
      },
      {
        label: '',
        width: 56,
        cell: (r) => removeButton(r.domain, async () => {
          await change({ [r.rule]: without(r.rule, r.domain) });
          say(`Removed ${r.domain}`, () => change({ [r.rule]: place(r.rule, r.domain, r.domainLock) }));
        })
      }
    ]
  });
  paintFilters();

  const input = el('input', { class: 'input grow', placeholder: 'Add a site, e.g. example.com', 'aria-label': 'Site to add' });
  const rule = select('Rule', RULES, 'locked');
  const add = el('form', { class: 'toolbar' }, input, rule, el('button', { class: 'btn primary' }, 'Add rule'));
  add.addEventListener('submit', async (event) => {
    event.preventDefault();
    const domain = cleanDomain(input.value);
    if (!domain) return say('Enter a valid domain');
    // One rule per site from this form: the new choice replaces any older one.
    const patch = Object.fromEntries(RULES.map(([key]) => [key, without(key, domain)]));
    patch[rule.value] = [entry(rule.value, domain, true), ...patch[rule.value]];
    input.value = '';
    filter = 'all';
    await change(patch);
    table.first();
    say(`Added ${domain}`);
  });

  return section('Your site rules',
    'Always locked and Protection off apply to pages you visit. Blocked and Always allowed apply to where popups and redirects point. Rules cover subdomains.',
    [add, el('div', { class: 'toolbar' }, filters, el('span', { class: 'grow' }), search.node), table.node]);
}

function signIn() {
  const chips = el('div', { class: 'chips' });
  const paint = () => chips.replaceChildren(...data.lists.auth.map((domain) =>
    el('span', { class: 'chip' }, domain, removeButton(domain, async () => {
      await change(data.lists.auth.filter((d) => d !== domain));
      say(`Removed ${domain}`, () => change([...data.lists.auth, domain]));
    }))));
  async function change(auth) {
    await setLists({ auth });
    paint();
  }
  paint();

  const input = el('input', { class: 'input grow', placeholder: 'Add a sign-in or payment domain', 'aria-label': 'Sign-in or payment domain' });
  const add = el('form', { class: 'item' }, input, el('button', { class: 'btn' }, 'Add'));
  add.addEventListener('submit', async (event) => {
    event.preventDefault();
    const domain = cleanDomain(input.value);
    if (!domain) return say('Enter a valid domain');
    input.value = '';
    await change([...data.lists.auth, domain]);
    say(`Added ${domain}`);
  });

  return section('Sign-in and payment services', 'Popups and redirects to these always work, over HTTPS only.',
    el('div', { class: 'card list' }, chips, add),
    el('button', {
      type: 'button',
      class: 'btn sm ghost',
      onclick: async () => {
        const before = data.lists.auth;
        await change([...DEFAULT_AUTH_DOMAINS]);
        say('Defaults restored', () => change(before));
      }
    }, 'Restore defaults'));
}

function hiddenElements() {
  let table = null;
  table = createTable({
    rows: () => data.lists.hidden.slice(),
    noun: ['hidden element', 'hidden elements'],
    sizes: [5, 25, 50],
    empty: () => 'Nothing hidden yet.',
    columns: [
      { label: 'Site', width: 220, value: (h) => h.domain, cell: (h) => el('div', { class: 'ellipsis' }, h.domain) },
      { label: 'Element', cell: (h) => el('div', { class: h.label ? 'ellipsis' : 'ellipsis mono', title: h.selector }, h.label || h.selector) },
      {
        label: '',
        width: 120,
        cell: (h) => el('button', {
          type: 'button',
          class: 'btn sm',
          onclick: async () => {
            const before = data.lists.hidden;
            await setLists({ hidden: before.filter((x) => x.domain !== h.domain || x.selector !== h.selector) });
            table.draw();
            say('Element is visible again', async () => {
              await setLists({ hidden: before });
              table.draw();
            });
          }
        }, 'Unhide')
      }
    ]
  });
  return section('Hidden page elements', 'Added with “Hide” in the toolbar popup.', table.node);
}

function patternRules(open) {
  const TYPES = [['lock', 'Lock matching pages'], ['allow', 'Turn protection off on'], ['block', 'Block destinations']];
  const BADGES = { lock: ['Lock', 'lock'], allow: ['Off', 'warn'], block: ['Block', 'lock'] };
  const details = el('details', { open });
  async function change(rules) {
    await setLists({ rules });
    paint();
  }
  function paint() {
    const { rules } = data.lists;
    const type = select('Rule action', TYPES, 'lock');
    const pattern = el('input', { class: 'input grow mono', placeholder: '^https://[^/]*stream', 'aria-label': 'URL pattern' });
    const add = el('form', { class: 'item' }, type, pattern, el('button', { class: 'btn' }, 'Add'));
    add.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!isValidPattern(pattern.value)) return say('That is not a valid regular expression');
      await change([...rules, { id: crypto.randomUUID(), type: type.value, pattern: pattern.value, enabled: true }]);
      say('Rule added');
    });
    details.replaceChildren(
      el('summary', {}, el('span', { class: 'chev' }, icon('chev')), `Pattern rules (regular expressions) · ${rules.length}`),
      ...rules.map((r) => el('div', { class: 'item' },
        el('span', { class: `badge ${BADGES[r.type][1]}` }, BADGES[r.type][0]),
        el('span', { class: 'grow ellipsis mono', title: r.pattern }, r.pattern),
        toggle(r.enabled, `Rule ${r.pattern} enabled`, async (enabled) => {
          await setLists({ rules: data.lists.rules.map((x) => (x.id === r.id ? { ...x, enabled } : x)) });
          say('Saved');
        }),
        removeButton(r.pattern, async () => {
          const before = data.lists.rules;
          await change(before.filter((x) => x.id !== r.id));
          say('Rule removed', () => change(before));
        }))),
      add);
  }
  paint();
  return section('For experts', 'Patterns are case-insensitive and tested against the full address.', el('div', { class: 'card' }, details));
}

export const sites = () => [head('Sites'), siteRules(), signIn(), hiddenElements(), patternRules(false)];
