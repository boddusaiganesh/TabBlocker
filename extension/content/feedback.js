// Optional on-page feedback (both off by default): blocked toasts and link destination preview.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.feedback) return;

  // Plain names for the note. Content scripts cannot import the shared module.
  const NAMES = {
    'window.open': 'Popup', modal: 'Popup', blank: 'Popunder', link: 'New tab', 'script-click': 'Fake click', form: 'Redirect',
    redirect: 'Redirect', network: 'Redirect', 'tab-kill': 'New tab', overlay: 'Click layer', advert: 'Floating advert', unload: 'Leave-page trap',
    blocklist: 'Ad address', clipboard: 'Clipboard command', 'history-trap': 'Back-button trap', notification: 'Notification prompt',
    fullscreen: 'Screen takeover', dialog: 'Dialog loop', download: 'Download'
  };
  const BOX =
    'font:500 12.5px/1.4 system-ui,sans-serif;color:#ececf1;background:#17181e;border:1px solid #3a3c48;border-radius:12px;' +
    'padding:9px 14px;box-shadow:0 14px 36px rgba(0,0,0,.35);max-width:min(420px,80vw);display:flex;align-items:center;gap:10px;' +
    'white-space:nowrap;overflow:hidden';

  function text(value, css = '') {
    const node = document.createElement('span');
    node.textContent = value;
    node.style.cssText = 'overflow:hidden;text-overflow:ellipsis;min-width:0;' + css;
    return node;
  }

  function mount(css, ...content) {
    if (!document.documentElement) return null;
    const host = document.createElement('div');
    host.setAttribute('data-tablock-ui', '');
    // Never clickable: a page could cover it and aim the user's click somewhere else.
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;' + css;
    const box = document.createElement('div');
    box.style.cssText = BOX;
    box.append(...content);
    host.attachShadow({ mode: 'closed' }).append(box);
    document.documentElement.append(host);
    return host;
  }

  const hostName = (url) => {
    try {
      return /^https?:/.test(url) ? new URL(url).hostname : '';
    } catch {
      return '';
    }
  };

  let toast = null;
  let toastTimer = 0;
  let preview = null;

  function show(title, detail, ms) {
    toast?.remove();
    clearTimeout(toastTimer);
    const lines = document.createElement('div');
    lines.style.cssText = 'display:flex;flex-direction:column;min-width:0';
    lines.append(text(title, 'font-weight:650'), text(detail, 'color:#a2a4b2'));
    toast = mount('right:16px;bottom:16px', text('🛡', 'flex:none;color:#a99dff;font-size:17px'), lines);
    toastTimer = setTimeout(() => toast?.remove(), ms);
  }

  TLS.feedback = {
    /** Confirms something the person just did, so it shows even with block notes off. */
    note: show,
    blocked(data) {
      if (!TLS.policy?.toasts) return;
      // A clipboard "address" is the command itself, so it is never shown.
      const where = data.method === 'clipboard' ? '' : hostName(data.url);
      show(`${NAMES[data.method] ?? 'Something'} blocked`, (where ? where + ' · ' : '') + 'see the toolbar icon', 2600);
    },
    start() {
      addEventListener(
        'mouseover',
        (event) => {
          preview?.remove();
          preview = null;
          if (!TLS.policy?.hover) return;
          const link = event.target.closest?.('a[href]');
          if (!link || !/^https?:/.test(link.href) || link.hostname === location.hostname) return;
          const params = new URL(link.href).searchParams;
          const inner = ['url', 'u', 'q', 'target', 'dest', 'redirect', 'to'].map((k) => params.get(k)).find((v) => /^https?:\/\//.test(v ?? ''));
          const flag = (value) => text(value, 'flex:none;color:#fbbf24;background:rgba(251,191,36,.18);border-radius:99px;padding:1px 8px;font-size:11.5px;font-weight:600');
          preview = mount('left:12px;bottom:12px',
            text(`→ ${hostName(inner || link.href)}`, 'font-weight:650'),
            ...[link.target === '_blank' && flag('New tab'), inner && flag('Via redirector')].filter(Boolean),
            text(inner || link.href, 'color:#a2a4b2'));
        },
        { capture: true, passive: true }
      );
      addEventListener('scroll', () => preview?.remove(), { capture: true, passive: true });
    }
  };
})();
