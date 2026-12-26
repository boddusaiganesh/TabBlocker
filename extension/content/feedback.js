// Optional on-page feedback (both off by default): blocked toasts and link destination preview.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.feedback) return;

  function mount(css, text) {
    if (!document.documentElement) return null;
    const host = document.createElement('div');
    host.setAttribute('data-tablock-ui', '');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;' + css;
    const chip = document.createElement('div');
    chip.textContent = text;
    chip.style.cssText =
      'font:500 12px/1.4 system-ui,sans-serif;color:#f4f4f5;background:rgba(17,17,22,.94);border:1px solid rgba(255,255,255,.12);' +
      'border-radius:10px;padding:8px 12px;box-shadow:0 12px 32px rgba(0,0,0,.35);max-width:min(420px,80vw);overflow:hidden;' +
      'text-overflow:ellipsis;white-space:nowrap';
    host.attachShadow({ mode: 'closed' }).append(chip);
    document.documentElement.append(host);
    return host;
  }

  let toast = null;
  let toastTimer = 0;
  let preview = null;

  TLS.feedback = {
    blocked(data) {
      if (!TLS.policy?.toasts) return;
      toast?.remove();
      clearTimeout(toastTimer);
      toast = mount('right:16px;bottom:16px', `🛡 Blocked ${data.method}: ${data.url}`);
      toastTimer = setTimeout(() => toast?.remove(), 2600);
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
          const flags = (link.target === '_blank' ? ' · new tab' : '') + (inner ? ' · redirector' : '');
          preview = mount('left:12px;bottom:12px', `→ ${new URL(inner || link.href).hostname}${flags}  ${inner || link.href}`);
        },
        { capture: true, passive: true }
      );
      addEventListener('scroll', () => preview?.remove(), { capture: true, passive: true });
    }
  };
})();
