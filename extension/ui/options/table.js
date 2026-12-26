// A sortable, filtered, paginated table. Cells are DOM nodes, so page text is never parsed as markup.
// options: { rows(): array, columns: [{ label, width, value(row), cell(row) }], noun, size, sizes, fit, empty(), test(row) }
import { el } from '../dom.js';

// 1 … 4 5 6 … 12
function pageList(page, last) {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, last - 4));
  const to = Math.min(last - 1, Math.max(page + 1, 5));
  const middle = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, from > 2 && '…', ...middle, to < last - 1 && '…', last].filter(Boolean);
}

export function createTable(options) {
  const sizes = options.sizes ?? [10, 25, 50, 100];
  const state = { page: 1, size: options.size ?? sizes[0], sort: null, down: false };
  const node = el('div', { class: 'card' });

  function draw() {
    const rows = options.rows().filter(options.test ?? (() => true));
    if (state.sort !== null) {
      const { value } = options.columns[state.sort];
      rows.sort((a, b) => {
        const x = value(a);
        const y = value(b);
        return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * (state.down ? -1 : 1);
      });
    }
    const last = Math.max(1, Math.ceil(rows.length / state.size));
    state.page = Math.min(state.page, last);
    const start = (state.page - 1) * state.size;
    const shown = rows.slice(start, start + state.size);
    const focused = node.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const noun = `${rows.length.toLocaleString('en')} ${options.noun[rows.length === 1 ? 0 : 1]}`;

    const header = options.columns.map((column, i) => {
      const sorted = state.sort === i;
      return el('th', {
        style: column.width ? `width:${column.width}px` : false,
        'aria-sort': sorted ? (state.down ? 'descending' : 'ascending') : false
      }, column.value
        ? el('button', {
          type: 'button',
          class: 'sort',
          'data-focus': `sort${i}`,
          onclick: () => {
            state.down = sorted ? !state.down : false;
            state.sort = i;
            state.page = 1;
            draw();
          }
        }, column.label, el('span', { 'aria-hidden': 'true' }, sorted ? (state.down ? '↓' : '↑') : '↕'))
        : column.label);
    });

    const body = shown.length
      ? el('div', { class: options.fit ? 'table-scroll fit' : 'table-scroll' },
        el('table', {},
          el('thead', {}, el('tr', {}, header)),
          el('tbody', {}, shown.map((row) => el('tr', {}, options.columns.map((column) => el('td', {}, column.cell(row))))))))
      : el('div', { class: 'empty' }, options.empty?.() ?? 'Nothing to show.');

    const pageButton = (label, page, key, props) =>
      el('button', {
        type: 'button',
        class: 'page',
        'data-focus': key,
        ...props,
        onclick: () => {
          state.page = page;
          draw();
          node.querySelector('.table-scroll')?.scrollTo(0, 0);
        }
      }, label);

    // Page controls only appear when there is more than the smallest page can hold.
    let pager = null;
    if (rows.length > sizes[0]) {
      const size = el('select', { class: 'select', 'data-focus': 'size' }, sizes.map((n) => el('option', { value: n }, String(n))));
      size.value = String(state.size);
      size.addEventListener('change', () => {
        state.size = Number(size.value);
        state.page = 1;
        draw();
      });
      pager = [
        el('label', { class: 'per' }, 'Rows per page', size),
        el('nav', { class: 'pages', 'aria-label': 'Pages' },
          pageButton('‹', state.page - 1, 'prev', { 'aria-label': 'Previous page', disabled: state.page === 1 }),
          pageList(state.page, last).map((n) =>
            n === '…' ? el('span', { class: 'gap' }, '…') : pageButton(String(n), n, `page${n}`, { 'aria-current': n === state.page ? 'page' : false })),
          pageButton('›', state.page + 1, 'next', { 'aria-label': 'Next page', disabled: state.page === last }))
      ];
    }

    node.replaceChildren(body, el('footer', { class: 'pager' },
      el('span', { class: 'range', role: 'status' }, rows.length > state.size ? `${start + 1}–${start + shown.length} of ${noun}` : noun),
      el('span', { class: 'grow' }),
      pager ?? ''));
    if (focused) node.querySelector(`[data-focus="${focused}"]`)?.focus();
  }

  draw();
  return {
    node,
    draw,
    first() {
      state.page = 1;
      draw();
    }
  };
}
