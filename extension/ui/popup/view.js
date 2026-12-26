// The popup interface. It talks to the world only through `bridge`, so it can be hosted anywhere.
import { el, toggle } from '../dom.js';
import { METHOD_LABELS } from '../../shared/constants.js';

const SHIELD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z"/><rect x="8.8" y="11" width="6.4" height="4.8" rx="1.2"/><path d="M10.2 11V9.8a1.8 1.8 0 0 1 3.6 0V11"/></svg>';

const REASONS = {
  tab: 'This tab is locked', site: 'This site is always locked', rule: 'Locked by a custom rule', global: 'Lockdown is on everywhere',
  panic: 'Panic Auto-Shield tripped', allowed: 'Shield paused on this site', disabled: 'TabLock is switched off',
  guard: 'Smart guard: popunders and overlays blocked', unlocked: 'Smart guard: popunders and overlays blocked'
};

export function mountPopup(root, bridge) {
  let state = null;
  let scope = null;
  let feedKey = '';
  const act = async (message) => {
    const next = await bridge.send(message);
    if (next?.settings) render(next);
  };

  const icon = el('span', { class: 'hero-icon' });
  icon.append(document.importNode(new DOMParser().parseFromString(SHIELD, 'image/svg+xml').documentElement, true));
  const hero = el('button', {
    class: 'hero',
    type: 'button',
    onclick: () => act({ type: 'ui:lock', on: state.mode !== 'lock', scope: scope ?? state.scope })
  }, icon);

  const master = toggle(true, 'TabLock enabled', (enabled) => act({ type: 'ui:enable', enabled }));
  const pill = el('span', { class: 'pill' });
  const hostName = el('h1', { class: 'host' });
  const reason = el('p', { class: 'muted reason' });
  const notice = el('p', { class: 'notice', hidden: true });

  const scopeButton = (value, text) =>
    el('button', {
      type: 'button',
      'data-scope': value,
      onclick: () => {
        scope = value;
        if (state.mode === 'lock') act({ type: 'ui:lock', on: true, scope: value });
        else render(state);
      }
    }, text);
  const scopes = [scopeButton('tab', 'Lock this tab only'), scopeButton('site', 'Always lock this site')];

  const domainSwitch = toggle(false, 'Same-tab domain lock', (domainLock) =>
    act({ type: 'ui:lock', on: true, scope: scope ?? state.scope, domainLock })
  );

  const bypass = el('button', { type: 'button', class: 'action', onclick: () => act({ type: 'ui:bypass' }) });
  const xray = el('button', { type: 'button', class: 'action', onclick: () => act({ type: 'ui:xray' }) });
  const pause = el('button', { type: 'button', class: 'action', onclick: () => act({ type: 'ui:pause', paused: !state.paused }) });
  const pick = el('button', {
    type: 'button',
    class: 'action',
    onclick: async () => {
      await act({ type: 'ui:pick' });
      bridge.close?.(); // the picker needs the page
    }
  }, el('b', {}, 'Hide element'), el('small', { class: 'muted' }, 'Click it on the page'));
  pick.hidden = !bridge.close; // the website demo has no page to pick from
  const nuke = el('button', { type: 'button', class: 'nuke', hidden: true, onclick: () => act({ type: 'ui:nuke' }) }, 'Nuke all highlighted overlays');

  const stat = (label) => {
    const value = el('strong', {}, '0');
    return { value, node: el('div', { class: 'stat' }, value, el('span', { class: 'muted' }, label)) };
  };
  const here = stat('blocked here');
  const score = stat('threat score');
  const total = stat('all time');

  const feed = el('ul', { class: 'feed' });
  const clear = el('button', { type: 'button', class: 'link', onclick: () => act({ type: 'ui:clear' }) }, 'Clear');

  const app = el('main', { class: 'tls popup' },
    el('header', {},
      el('span', { class: 'brand' }, el('i'), 'TabLock Shield'),
      el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'link', onclick: () => bridge.openOptions() }, 'Settings'),
      master
    ),
    notice,
    el('section', { class: 'stage' }, hero, pill, hostName, reason),
    el('section', { class: 'card controls' },
      el('div', { class: 'segmented' }, scopes),
      el('label', { class: 'row' },
        el('span', {}, 'Same-tab domain lock', el('small', { class: 'muted' }, 'No redirects to other domains')),
        domainSwitch
      )
    ),
    el('section', { class: 'actions' }, bypass, xray, pause, pick),
    nuke,
    el('section', { class: 'card stats' }, here.node, score.node, total.node),
    el('section', { class: 'feed-head' }, el('h2', {}, 'Blocked feed'), clear),
    feed
  );
  root.append(app);

  function entry(item) {
    const target = item.real || item.url;
    const openable = /^(https?:|about:blank)/.test(target);
    const web = /^https?:/.test(target);
    const copy = el('button', {
      type: 'button',
      onclick: async () => {
        await bridge.copy(target);
        copy.textContent = 'Copied';
      }
    }, 'Copy URL');
    return el('li', { class: 'card' + (item.allowed ? ' allowed' : '') },
      el('div', { class: 'meta' },
        el('span', { class: 'chip' }, METHOD_LABELS[item.method] ?? item.method),
        item.count > 1 && el('span', { class: 'chip' }, `×${item.count}`),
        item.allowed && el('span', { class: 'chip ok' }, 'allowed'),
        item.real && el('span', { class: 'chip warn' }, 'unwrapped'),
        el('time', { class: 'muted' }, new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
      ),
      el('p', { class: 'url', title: item.url }, target),
      el('div', { class: 'row-actions' },
        el('button', { type: 'button', disabled: !openable, onclick: () => act({ type: 'ui:open', url: target, active: true }) }, 'Open once'),
        el('button', { type: 'button', disabled: !openable, onclick: () => act({ type: 'ui:open', url: target, active: false }) }, 'In background'),
        el('button', { type: 'button', disabled: !web, onclick: () => act({ type: 'ui:here', url: target }) }, 'Open here'),
        // Never hand a hijacker's command back to the clipboard.
        item.method !== 'clipboard' && copy,
        el('button', { type: 'button', disabled: !web, onclick: () => act({ type: 'ui:trust', url: target }) }, 'Always allow'),
        el('button', { type: 'button', disabled: !web, onclick: () => act({ type: 'ui:block', url: target }) }, 'Always block')
      )
    );
  }

  function tick() {
    if (!state) return;
    const left = state.bypass ? Math.max(0, Math.ceil((state.bypass.until - Date.now()) / 1000)) : 0;
    bypass.replaceChildren(
      el('b', {}, left ? `Bypass ${left}s` : state.settings.bypassMode === 'oneclick' ? 'Allow next click' : `Allow ${state.settings.bypassSeconds}s`),
      el('small', { class: 'muted' }, left ? 'Click to relock' : 'Alt+Shift+Y')
    );
    bypass.classList.toggle('on', left > 0);
  }

  function render(next) {
    state = next;
    const live = state.supported && state.mode !== 'off';
    const view = state.bypass ? 'bypass' : !live ? 'off' : state.mode;
    app.dataset.theme = state.settings.theme;
    app.dataset.state = view;
    master.setAttribute('aria-checked', String(state.settings.enabled));
    pill.textContent = { lock: 'Active · Lockdown', watch: 'Guarding', off: 'Off', bypass: 'Bypassed' }[view];
    hostName.textContent = state.supported ? state.host : 'Protected browser page';
    reason.textContent = state.supported ? REASONS[state.reason] : 'Extensions cannot run here.';
    hero.disabled = !state.supported || !state.settings.enabled;
    hero.setAttribute('aria-pressed', String(state.mode === 'lock'));
    hero.setAttribute('aria-label', state.mode === 'lock' ? 'Unlock this page' : 'Lock this page');

    notice.hidden = state.permitted !== false;
    if (!notice.hidden) {
      notice.replaceChildren('Site access is not granted. ', el('button', { type: 'button', onclick: () => bridge.requestAccess() }, 'Grant access'));
    }

    const selected = state.mode === 'lock' && (state.reason === 'tab' || state.reason === 'site') ? state.reason : scope ?? state.scope;
    scopes.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.scope === selected));
      b.disabled = hero.disabled;
    });
    domainSwitch.setAttribute('aria-checked', String(state.domainLock));
    domainSwitch.disabled = hero.disabled;

    bypass.disabled = hero.disabled;
    xray.replaceChildren(el('b', {}, state.xray ? 'X-Ray on' : 'Ghost X-Ray'), el('small', { class: 'muted' }, 'Alt+Shift+U'));
    xray.classList.toggle('on', state.xray);
    xray.disabled = !state.supported;
    pause.replaceChildren(el('b', {}, state.paused ? 'Resume site' : 'Pause site'), el('small', { class: 'muted' }, state.paused ? 'Shield is off' : 'Trust this site'));
    pause.disabled = hero.disabled;
    pick.disabled = !live;
    nuke.hidden = !state.xray;

    here.value.textContent = state.count;
    score.value.textContent = state.score;
    score.value.style.color = state.score >= 60 ? 'var(--lock)' : state.score >= 25 ? 'var(--warn)' : 'var(--ok)';
    total.value.textContent = state.total;
    clear.hidden = !state.feed.length;

    const key = state.feed.map((e) => e.id).join();
    if (key !== feedKey || !feed.childElementCount) {
      feedKey = key;
      feed.replaceChildren(
        ...(state.feed.length
          ? state.feed.map(entry)
          : [el('li', { class: 'empty muted' }, 'Nothing blocked on this tab yet.')])
      );
    }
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
