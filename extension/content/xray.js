// Ghost Overlay X-Ray: paints suspicious layers red and lets the user nuke them.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.xray) return;

  let host = null;
  let interval = 0;

  const css = `
    .box{position:fixed;box-sizing:border-box;border:2px solid #ff2d55;background:repeating-linear-gradient(45deg,rgba(255,45,85,.22) 0 12px,rgba(255,45,85,.10) 12px 24px);pointer-events:none}
    .tag{position:absolute;top:6px;left:6px;pointer-events:auto;font:600 12px system-ui,sans-serif;color:#fff;background:#e11d48;border:0;border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.35)}
    .bar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:flex;gap:10px;align-items:center;pointer-events:auto;font:500 13px system-ui,sans-serif;color:#f4f4f5;background:rgba(17,17,22,.94);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:10px 12px 10px 16px;box-shadow:0 18px 50px rgba(0,0,0,.45);white-space:nowrap}
    .bar button{font:600 12px system-ui,sans-serif;border:0;border-radius:8px;padding:7px 11px;cursor:pointer;background:#2c2c35;color:#fff}
    .bar .nuke{background:#e11d48}`;

  function render() {
    const root = host.shadowRoot;
    const hits = TLS.overlay.scanAll();
    const layer = document.createElement('div');

    hits.forEach((hit, index) => {
      const rect = hit.el.getBoundingClientRect();
      const box = document.createElement('div');
      box.className = 'box';
      Object.assign(box.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
      const tag = document.createElement('button');
      tag.className = 'tag';
      tag.style.top = 6 + index * 32 + 'px';
      tag.textContent = `Nuke <${hit.tag}> · z ${hit.z} · ${Math.round(hit.coverage * 100)}%`;
      tag.title = hit.link || 'Remove this layer';
      tag.onclick = (e) => {
        if (!e.isTrusted) return;
        hit.el.remove();
        render();
      };
      box.append(tag);
      layer.append(box);
    });

    if (window === window.top) {
      const bar = document.createElement('div');
      bar.className = 'bar';
      const label = document.createElement('span');
      label.textContent = `X-Ray: ${hits.length} suspicious layer${hits.length === 1 ? '' : 's'}`;
      const nuke = document.createElement('button');
      nuke.className = 'nuke';
      nuke.textContent = 'Nuke all';
      nuke.onclick = (e) => e.isTrusted && TLS.send({ type: 'xray:nuke' });
      const close = document.createElement('button');
      close.textContent = 'Exit';
      close.onclick = (e) => e.isTrusted && TLS.send({ type: 'xray:set', on: false });
      bar.append(label, nuke, close);
      layer.append(bar);
    }
    root.replaceChildren(root.firstChild, layer);
  }

  TLS.xray = {
    set(on) {
      if (on && !host && document.documentElement) {
        host = document.createElement('div');
        host.setAttribute('data-tablock-ui', '');
        host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
        const style = document.createElement('style');
        style.textContent = css;
        host.attachShadow({ mode: 'open' }).append(style);
        document.documentElement.append(host);
        render();
        interval = setInterval(render, 900);
      } else if (!on && host) {
        clearInterval(interval);
        host.remove();
        host = null;
      }
    },
    nuke() {
      TLS.overlay.scanAll().forEach((hit) => hit.el.remove());
      if (host) render();
    }
  };
})();
