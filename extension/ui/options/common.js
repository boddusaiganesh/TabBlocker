// State and small building blocks shared by the settings pages.
import { api } from '../../shared/api.js';
import { loadAll, saveSettings, saveLists, normalizeLists } from '../../shared/store.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';

export const data = {};
export const load = async () => Object.assign(data, await loadAll());
export const applyTheme = () => (document.documentElement.dataset.theme = data.settings.theme);
export const number = (n) => n.toLocaleString('en');

/** A short message at the bottom of the page, with Undo when something was removed. */
export function say(text, undo) {
  const toast = document.getElementById('toast');
  clearTimeout(say.timer);
  toast.replaceChildren(text);
  if (undo) {
    toast.append(el('button', {
      type: 'button',
      class: 'btn sm',
      onclick: () => {
        toast.replaceChildren();
        undo();
      }
    }, 'Undo'));
  }
  say.timer = setTimeout(() => toast.replaceChildren(), undo ? 6000 : 2500);
}

export async function setSetting(key, value) {
  data.settings = { ...data.settings, [key]: value };
  applyTheme();
  await saveSettings(data.settings);
  say('Saved');
}

export async function setLists(patch) {
  data.lists = normalizeLists({ ...data.lists, ...patch });
  await saveLists(data.lists);
}

export const head = (title, extra) => el('header', { class: 'page-head' }, el('h1', {}, title), extra);

export const section = (title, hint, body, extra) =>
  el('section', { class: 'section' },
    el('header', {}, el('div', {}, el('h2', {}, title), hint && el('p', {}, hint)), extra),
    body);

export const list = (...rows) => el('div', { class: 'card list' }, rows);

export const item = (label, hint, ...controls) =>
  el('div', { class: 'item' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, label), hint && el('div', { class: 'hint' }, hint)),
    controls);

/** A dropdown from [value, text] pairs. */
export function select(label, options, value, onChange, props = {}) {
  const node = el('select', { class: 'select', 'aria-label': label, ...props }, options.map(([v, text]) => el('option', { value: v }, text)));
  node.value = value;
  if (onChange) node.addEventListener('change', () => onChange(node.value));
  return node;
}

/** Mutually exclusive buttons. */
export function segmented(label, options, value, onChange) {
  const buttons = options.map(([v, text]) =>
    el('button', {
      type: 'button',
      'aria-pressed': String(v === value),
      onclick: () => {
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v)));
        onChange(v);
      }
    }, text));
  return el('div', { class: 'seg', role: 'group', 'aria-label': label }, buttons);
}

export const searchBox = (label, onInput) => {
  const input = el('input', { class: 'input', type: 'search', placeholder: label, 'aria-label': label });
  input.addEventListener('input', () => onInput(input.value.trim().toLowerCase()));
  return { input, node: el('span', { class: 'search' }, icon('search'), input) };
};

export const removeButton = (label, onclick) =>
  el('button', { type: 'button', class: 'iconbtn', 'aria-label': `Remove ${label}`, title: 'Remove', onclick }, icon('x'));

export async function resetActivity() {
  await api.storage.local.set({ history: [], stats: { total: 0, byMethod: {}, byDay: {}, bySite: {} } });
  await load();
}

export function confirmReset(done) {
  const dialog = el('dialog', {},
    el('h2', {}, 'Clear statistics and history?'),
    el('p', { class: 'muted' }, 'Your settings and site rules are kept. This cannot be undone.'),
    el('form', { method: 'dialog', class: 'row actions' },
      el('button', { class: 'btn', value: 'cancel' }, 'Cancel'),
      el('button', { class: 'btn danger', value: 'clear' }, 'Clear everything')));
  dialog.addEventListener('close', async () => {
    const clear = dialog.returnValue === 'clear';
    dialog.remove();
    if (!clear) return;
    await resetActivity();
    done();
  });
  document.body.append(dialog);
  dialog.showModal();
}

// Blocked addresses are stored with a UTC day; history is shown in local time.
export function when(time) {
  const date = new Date(time);
  const days = daysAgo(time);
  const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `${day}, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export const daysAgo = (time) => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
