// The popup interface. It talks to the world only through `bridge`, so it can be hosted anywhere.
import { el, toggle } from '../dom.js';
import { icon, brand } from '../icons.js';
import { METHOD_LABELS } from '../../shared/constants.js';

const KIND_ICONS = {
  'window.open': 'popup', modal: 'popup', blank: 'popup', link: 'popup', 'tab-kill': 'popup', 'script-click': 'cursor',
  form: 'redirect', redirect: 'redirect', network: 'redirect', unload: 'redirect', 'history-trap': 'redirect',
  overlay: 'layers', advert: 'layers', blocklist: 'ban', clipboard: 'clipboard', download: 'download'
};

const LOCK_STATUS = {
  tab: 'Locked down · this tab', site: 'Locked down · always on this site', rule: 'Locked by your pattern rule',
  global: 'Locked down · on every site', panic: 'Locked by Panic Auto-Shield'
};

export function mountPopup(root, bridge) {
  let state = null;
  let scope = null;
  let ruleOff = false; // "Guard" was chosen but a pattern rule keeps the site off
  let drawn = {};
  const act = async (message) => {
    const next = await bridge.send(message);
    if (next?.settings) render(next);
    return next;
  };

  /* ---------- Header ---------- */
  const settings = el('button', { type: 'button', class: 'iconbtn', title: 'Settings', 'aria-label': 'Settings', onclick: () => bridge.openOptions() }, icon('gear'));
  const power = el('button', { type: 'button', class: 'iconbtn', onclick: () => act({ type: 'ui:enable', enabled: !state.settings.enabled }) }, icon('power'));
  const head = el('header', { class: 'pop-head' }, brand(), el('span', { class: 'grow' }), settings, power);

  /* ---------- Site card ---------- */
  async function setMode(mode) {
    ruleOff = false;
    if (mode === 'off') return act({ type: 'ui:pause', paused: true });
    if (mode === 'lock') return act({ type: 'ui:lock', on: true, scope: scope ?? state.scope });
    let next = state;
    if (state.paused) next = (await act({ type: 'ui:pause', paused: false })) ?? state;
    if (next.mode === 'lock') next = (await act({ type: 'ui:lock', on: false })) ?? next;
    if (next.mode === 'off') {
      ruleOff = true;
      render(next);
    }
  }

  const stateIcon = el('span', { class: 'state-icon' });
  const hostName = el('h1', { class: 'ellipsis' });
  const status = el('div', { class: 'status' });
  const risk = el('span', { class: 'badge' });
  const modes = [['off', 'Off'], ['watch', 'Guard'], ['lock', 'Lockdown']].map(([mode, text]) =>
    el('button', { type: 'button', 'data-mode': mode, onclick: () => setMode(mode) }, text)
  );
  const help = el('p', { class: 'mode-help' });
  const scopes = [['tab', 'This tab'], ['site', 'Always on this site']].map(([value, text]) =>
    el('button', {
      type: 'button',
      'data-scope': value,
      onclick: () => {
        scope = value;
        act({ type: 'ui:lock', on: true, scope: value });
      }
    }, text)
  );
  const domainSwitch = toggle(false, 'Also block redirects to other sites', (domainLock) =>
    act({ type: 'ui:lock', on: true, scope: scope ?? state.scope, domainLock })
  );
  const lockOptions = el('div', { class: 'lock-opts' },
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Lock applies to' }, scopes),
    el('label', {}, 'Also block redirects to other sites', domainSwitch)
  );
  const site = el('section', { class: 'card site' },
    el('div', { class: 'site-top' }, stateIcon, el('div', { class: 'grow' }, hostName, status), risk),
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Protection for this site' }, modes),
    help,
    lockOptions
  );

  /* ---------- Tools ---------- */
  const bypassText = el('span');
  const bypass = el('button', { type: 'button', class: 'btn primary', title: 'Alt+Shift+Y', onclick: () => act({ type: 'ui:bypass' }) }, icon('cursor'), bypassText);
  const pickText = el('span');
  const pick = el('button', {
    type: 'button',
    class: 'btn',
    onclick: async () => {
      const next = await act({ type: 'ui:pick' });
      if (next?.picking) bridge.close?.(); // the picker needs the page
    }
  }, icon('eyeOff'), pickText);
  const xray = el('button', { type: 'button', class: 'btn', title: 'Highlight suspicious layers (Alt+Shift+U)', onclick: () => act({ type: 'ui:xray' }) }, icon('scan'), 'X-Ray');
  const tools = el('div', { class: 'tools' }, bypass, pick, xray);

  /* ---------- Hidden elements ---------- */
  const hiddenText = el('span', { class: 'grow' });
  const hiddenList = el('ul');
  const hidden = el('details', { class: 'card hidden-list' },
    el('summary', {}, icon('eyeOff'), hiddenText, el('span', { class: 'muted' }, 'Unhide')),
    hiddenList,
    el('button', { type: 'button', class: 'btn sm ghost', onclick: () => act({ type: 'ui:unhide' }) }, 'Unhide all')
  );

  /* ---------- Blocked list ---------- */
  const count = el('span', { class: 'badge' });
  const clear = el('button', { type: 'button', class: 'btn sm ghost', onclick: () => act({ type: 'ui:clear' }) }, 'Clear');
  const feedHead = el('div', { class: 'feed-head' }, el('h2', {}, 'Blocked on this page'), count, el('span', { class: 'grow' }), clear);
  const feed = el('ul', { class: 'feed card' });
  const empty = el('div', { class: 'empty card' }, icon('shieldCheck'),
    el('strong', {}, 'Nothing blocked yet'), el('span', {}, 'Blocked popups and redirects show up here.'));

  /* ---------- Check a link ---------- */
  const tone = { danger: 'lock', warn: 'warn', none: '' };
  const virusTotal = (url) => el('button', {
    type: 'button',
    class: 'btn sm',
    title: 'Opens virustotal.com and sends this address to it',
    onclick: () => bridge.send({ type: 'ui:virustotal', url })
  }, 'Check on VirusTotal');
  const verdict = (report) => [
    el('span', { class: 'badge ' + tone[report.level] }, report.title),
    report.findings.length > 0 && el('ul', {}, report.findings.map((f) => el('li', { class: f.level }, f.text)))
  ];

  const linkInput = el('input', {
    class: 'input grow',
    type: 'text',
    placeholder: 'Paste a suspicious link',
    'aria-label': 'Link to check',
    spellcheck: 'false',
    oninput: () => (linkResult.hidden = true)
  });
  const linkResult = el('div', { class: 'verdict', role: 'status', hidden: true });
  async function checkLink(event) {
    event.preventDefault();
    const report = (await bridge.send({ type: 'ui:check', url: linkInput.value }))?.report;
    const open = report && el('button', {
      type: 'button',
      class: 'btn sm' + (report.level === 'danger' ? ' danger' : ' primary'),
      onclick: async () => {
        await bridge.send({ type: 'ui:check-open', url: report.url });
        bridge.close?.();
      }
    }, report.level === 'danger' ? 'Open anyway' : 'Open in locked tab');
    linkResult.replaceChildren(...(report
      ? [...verdict(report), el('div', { class: 'row' }, open, virusTotal(report.url))].filter(Boolean)
      : [el('span', { class: 'muted' }, 'That is not a web link.')]));
    linkResult.hidden = false;
  }
  const checker = el('section', { class: 'checker' },
    el('form', { onsubmit: checkLink }, linkInput, el('button', { type: 'submit', class: 'btn' }, 'Check')),
    linkResult
  );

  // What became of a checked link, shown on the tab it was opened in.
  const checked = el('section', { class: 'card verdict checked', hidden: true });
  function paintChecked() {
    const report = state.check;
    checked.hidden = !report;
    redraw('checked', JSON.stringify(report ?? null), () => report && checked.replaceChildren(...[
      el('div', { class: 'row' }, el('strong', { class: 'grow' }, 'Link check'), virusTotal(report.url)),
      ...verdict(report)
    ].filter(Boolean)));
  }

  const banners = el('div', { class: 'banners' });
  const body = el('div', { class: 'pop-body' }, banners, site, tools, hidden, feedHead, feed, empty);
  const pageName = el('strong');
  const pageHelp = el('span');
  const browserPage = el('div', { class: 'empty' }, icon('globe'), pageName, pageHelp);

  const total = el('span');
  const lockedTab = el('button', {
    type: 'button',
    class: 'btn sm',
    title: 'Open a new tab that is already in Lockdown',
    onclick: async () => {
      await bridge.send({ type: 'ui:locked-tab' });
      bridge.close?.();
    }
  }, icon('lock'), 'New locked tab');
  const foot = el('footer', { class: 'pop-foot' }, total, el('span', { class: 'grow' }), lockedTab,
    el('button', { type: 'button', class: 'btn sm ghost', onclick: () => bridge.openOptions() }, 'Dashboard'));
  const app = el('main', { class: 'popup' }, head, checked, body, browserPage, checker, foot);
  root.append(app);

  /* ---------- ⋯ menu ---------- */
  let menu = null;
  function closeMenu(refocus) {
    if (!menu) return;
    menu.node.remove();
    menu.button.setAttribute('aria-expanded', 'false');
    if (refocus) menu.button.focus();
    menu = null;
  }

  function openMenu(button, actions) {
    const node = el('div', { class: 'menu', role: 'menu' }, actions.map((action) =>
      action
        ? el('button', {
          type: 'button',
          role: 'menuitem',
          class: action.danger ? 'danger' : '',
          onclick: () => {
            closeMenu(true);
            action.run();
          }
        }, icon(action.icon), action.label)
        : el('hr')
    ));
    app.append(node);
    const box = button.getBoundingClientRect();
    const frame = app.getBoundingClientRect();
    const below = box.bottom - frame.top + 4;
    node.style.top = `${below + node.offsetHeight < frame.height ? below : box.top - frame.top - node.offsetHeight - 4}px`;
    button.setAttribute('aria-expanded', 'true');
    menu = { node, button };
    node.querySelector('button')?.focus();
  }

  app.addEventListener('keydown', (event) => {
    if (!menu) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const items = [...menu.node.querySelectorAll('button')];
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length]?.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (menu && !menu.node.contains(event.target) && !menu.button.contains(event.target)) closeMenu();
  });

  function address(target) {
    let url = null;
    try {
      url = new URL(target);
    } catch {
      // Not an address (a clipboard command, for example): show it as it is.
    }
    const parts = url && /^https?:$/.test(url.protocol) ? [url.host, el('span', { class: 'addr' }, url.pathname + url.search + url.hash)] : [target];
    return el('div', { class: 'ellipsis mono', title: target }, parts);
  }

  function entry(item) {
    const target = item.real || item.url;
    // A removed advert has no address of its own: the entry names the page it was on.
    const web = item.method !== 'advert' && /^https?:/.test(target);
    // A blocked file is fetched one way only: "Allow next click", then the page's own link.
    const openable = item.method !== 'download' && item.method !== 'advert' && /^(https?:|about:blank)/.test(target);
    const actions = [
      openable && { icon: 'background', label: 'Open in background', run: () => act({ type: 'ui:open', url: target, active: false }) },
      web && openable && { icon: 'here', label: 'Open in this tab', run: () => act({ type: 'ui:here', url: target }) },
      // Never hand a hijacker's command back to the clipboard.
      item.method !== 'clipboard' && { icon: 'copy', label: 'Copy address', run: () => bridge.copy(target) }
    ].filter(Boolean);
    if (web) {
      actions.push(null,
        { icon: 'check', label: 'Always allow this site', run: () => act({ type: 'ui:trust', url: target }) },
        { icon: 'ban', label: 'Always block this site', danger: true, run: () => act({ type: 'ui:block', url: target }) });
    }
    const more = actions.length
      ? el('button', {
        type: 'button',
        class: 'iconbtn more',
        'aria-label': 'More actions',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        onclick: (event) => {
          const button = event.currentTarget;
          const same = menu?.button === button;
          closeMenu();
          if (!same) openMenu(button, actions);
        }
      }, icon('more'))
      : null;

    return el('li', {},
      el('span', { class: 'kind' }, icon(KIND_ICONS[item.method] ?? 'alert')),
      el('div', { class: 'grow' },
        el('div', { class: 'row', style: 'gap:6px' },
          el('span', { class: 'title ellipsis' }, METHOD_LABELS[item.method] ?? item.method),
          item.count > 1 && el('span', { class: 'badge' }, `×${item.count}`),
          item.allowed && el('span', { class: 'badge ok' }, 'allowed'),
          item.real && el('span', { class: 'badge warn', title: 'The real address was inside a redirect link' }, 'unwrapped'),
          el('span', { class: 'grow' }),
          el('time', { class: 'muted small' }, new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
        ),
        address(target)
      ),
      openable && el('button', { type: 'button', class: 'btn sm', onclick: () => act({ type: 'ui:open', url: target, active: true }) }, 'Open'),
      more
    );
  }

  /* ---------- Painting ---------- */
  // Replace a region only when its content changes, so focus and scroll survive the 1 s refresh.
  function redraw(name, key, paint) {
    if (drawn[name] === key) return;
    drawn[name] = key;
    paint();
  }

  const banner = (kind, image, text, action) =>
    el('div', { class: `banner ${kind}` }, icon(image), el('span', { class: 'grow' }, text), action);
  const bannerButton = (text, onclick, primary) => el('button', { type: 'button', class: 'btn sm' + (primary ? ' primary' : ''), onclick }, text);

  function paintBanners() {
    const { permitted, supported, settings: s, reason, xray: scanning } = state;
    const show = [
      permitted === false && 'access',
      !s.enabled && 'disabled',
      supported && reason === 'panic' && 'panic',
      supported && scanning && 'xray',
      supported && ruleOff && 'rule'
    ].filter(Boolean);
    redraw('banners', show.join(), () => banners.replaceChildren(...show.map((kind) => {
      if (kind === 'access') return banner('warn', 'alert', 'TabLock cannot see sites yet.', bannerButton('Grant access', () => bridge.requestAccess(), true));
      if (kind === 'disabled') return banner('warn', 'alert', 'TabLock is off. No site is protected.', bannerButton('Turn on', () => act({ type: 'ui:enable', enabled: true }), true));
      if (kind === 'panic') return banner('lock', 'alert', 'Locked automatically: this page tried several popups at once.', bannerButton('Unlock', () => setMode('watch')));
      if (kind === 'xray') return banner('warn', 'scan', 'X-Ray is highlighting suspicious layers.', bannerButton('Remove all', () => act({ type: 'ui:nuke' })));
      return banner('warn', 'alert', 'One of your pattern rules turns protection off here.', bannerButton('Edit rules', () => bridge.openOptions()));
    })));
    banners.hidden = !show.length;
  }

  function tick() {
    if (!state) return;
    const left = state.bypass ? Math.max(0, Math.ceil((state.bypass.until - Date.now()) / 1000)) : 0;
    bypassText.textContent = left ? `Cancel · ${left}s` : state.settings.bypassMode === 'oneclick' ? 'Allow next click' : `Allow ${state.settings.bypassSeconds}s`;
    bypass.className = left ? 'btn on' : 'btn primary';
  }

  function render(next) {
    state = next;
    const { supported, settings: s, reason } = state;
    const mode = state.mode;
    const view = !supported || mode === 'off' ? 'off' : mode === 'lock' ? 'lock' : 'guard';
    document.documentElement.dataset.theme = s.theme;
    app.dataset.mode = view;

    const powerLabel = s.enabled ? 'Turn TabLock off everywhere' : 'Turn TabLock on';
    power.title = powerLabel;
    power.setAttribute('aria-label', powerLabel);

    body.hidden = !supported;
    browserPage.hidden = supported;
    total.textContent = `${state.total.toLocaleString('en')} blocked`;
    total.title = 'Blocked all time';
    lockedTab.disabled = !s.enabled;
    const blank = !supported && mode === 'lock';
    pageName.textContent = blank ? 'Locked tab' : 'Browser page';
    pageHelp.textContent = blank
      ? 'Type an address here. Whatever opens in this tab stays in Lockdown.'
      : 'Browsers do not let extensions run here. Open a website to see its protection.';
    paintChecked();
    paintBanners();
    if (!supported) return;

    hostName.textContent = state.host;
    hostName.title = state.host;
    redraw('icon', view, () => stateIcon.replaceChildren(icon({ off: 'shieldOff', guard: 'shieldCheck', lock: 'lock' }[view])));
    status.textContent = !s.enabled ? 'TabLock is switched off'
      : mode === 'off' ? 'Protection off for this site'
        : mode === 'lock' ? LOCK_STATUS[reason] ?? 'Locked down'
          : reason === 'unlocked' ? 'Guarding · unlocked for this tab' : 'Guarding';

    risk.hidden = !state.score;
    risk.textContent = state.score >= 60 ? 'High risk' : state.score >= 25 ? 'Medium risk' : 'Low risk';
    risk.className = 'badge ' + (state.score >= 60 ? 'lock' : state.score >= 25 ? 'warn' : 'ok');
    risk.title = `Threat score ${state.score} of 100`;

    modes.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
      b.disabled = !s.enabled;
    });
    help.hidden = reason === 'panic';
    help.textContent = mode === 'off' ? 'Nothing is blocked here until you switch it on.'
      : mode === 'lock' ? (s.allowModifierClicks ? 'No new tabs, except your Ctrl or middle clicks.' : 'No new tabs or windows at all.') +
        (s.lockDownloads ? ' No downloads.' : '')
        : 'Blocks popups and forced redirects. Clicks work.';

    // A panic lock is automatic: the banner's Unlock is the only choice that matters.
    lockOptions.hidden = mode !== 'lock' || reason === 'panic';
    const selected = reason === 'tab' || reason === 'site' ? reason : scope ?? state.scope;
    scopes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === selected)));
    domainSwitch.setAttribute('aria-checked', String(state.domainLock));

    bypass.disabled = !s.enabled || (mode === 'off' && !state.bypass);
    pick.disabled = mode === 'off' && !state.picking;
    pick.classList.toggle('on', state.picking);
    pick.setAttribute('aria-pressed', String(state.picking));
    pick.title = state.picking ? 'Stop picking and leave the page as it is' : 'Click something on the page to hide it on this site';
    pickText.textContent = state.picking ? 'Stop hiding' : 'Hide';
    hidden.hidden = !state.hidden.length;
    hiddenText.textContent = `${state.hidden.length} hidden on this site`;
    redraw('hidden', state.hidden.map((h) => h.selector).join('\n'), () => hiddenList.replaceChildren(...state.hidden.map((h) =>
      el('li', {},
        el('span', { class: 'grow ellipsis', title: h.selector }, h.label || h.selector),
        el('button', { type: 'button', class: 'btn sm', onclick: () => act({ type: 'ui:unhide', selector: h.selector }) }, 'Unhide'))
    )));
    xray.disabled = !s.enabled;
    xray.classList.toggle('on', state.xray);
    xray.setAttribute('aria-pressed', String(state.xray));

    count.textContent = state.count;
    clear.hidden = !state.feed.length;
    feed.hidden = !state.feed.length;
    empty.hidden = !!state.feed.length;
    redraw('feed', state.feed.map((e) => e.id).join(), () => {
      closeMenu();
      const at = feed.scrollTop;
      feed.replaceChildren(...state.feed.map(entry));
      feed.scrollTop = at;
    });
    tick();
  }

  const refresh = () => act({ type: 'ui:state' });
  refresh();
  const timers = [setInterval(refresh, 1000), setInterval(tick, 250)];
  return {
    refresh,
    destroy() {
      timers.forEach(clearInterval);
      app.remove();
    }
  };
}
