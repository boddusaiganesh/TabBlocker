import { el, toggle } from '../dom.js';

const row = (label, hint, control) =>
  el('div', { class: 'setting' }, el('span', {}, label, hint && el('small', {}, hint)), control);

export const settingRow = (label, hint, value, onChange) => row(label, hint, toggle(value, label, onChange));

export const numberRow = (label, hint, value, min, max, onChange) => {
  const input = el('input', { type: 'number', min, max, value: String(value), 'aria-label': label });
  input.addEventListener('change', () => {
    const next = Math.min(max, Math.max(min, Math.round(Number(input.value)) || value));
    input.value = String(next);
    onChange(next);
  });
  return row(label, hint, input);
};

export const selectRow = (label, hint, value, options, onChange) => {
  const select = el('select', { 'aria-label': label }, options.map(([v, text]) => el('option', { value: v }, text)));
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return row(label, hint, select);
};
