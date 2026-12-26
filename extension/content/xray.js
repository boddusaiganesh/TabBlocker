// Ghost Overlay X-Ray: paints suspicious layers red and lets the user nuke them.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.xray) return;

  let host = null;
  let interval = 0;

  const css = `
    .box{position:fixed;box-sizing:border-box;border:2px dashed #d0284d;border-radius:8px;background:rgba(208,40,77,.14);pointer-events:none}
    .tag{position:absolute;top:6px;left:6px;min-height:26px;pointer-events:auto;font:600 12px system-ui,sans-serif;color:#fff;background:#d0284d;border:0;border-radius:7px;padding:4px 10px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.35)}
    .bar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:flex;gap:10px;align-items:center;pointer-events:auto;font:600 13px system-ui,sans-serif;color:#ececf1;background:#17181e;border:1px solid #3a3c48;border-radius:12px;padding:8px 8px 8px 16px;box-shadow:0 14px 36px rgba(0,0,0,.4);white-space:nowrap}
    .bar button{min-height:30px;font:600 12px system-ui,sans-serif;border:1px solid #3a3c48;border-radius:8px;padding:0 12px;cursor:pointer;background:#262833;color:#ececf1}
    .bar .nuke{background:#d0284d;border-color:transparent;color:#fff}`;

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
      tag.textContent = `✕ Remove layer · covers ${Math.round(hit.coverage * 100)}%`;
      tag.title = `<${hit.tag}> at z-index ${hit.z}${hit.link ? ' → ' + hit.link : ''}`;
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
      label.textContent = `${hits.length} suspicious layer${hits.length === 1 ? '' : 's'}`;
      const nuke = document.createElement('button');
      nuke.className = 'nuke';
      nuke.textContent = 'Remove all';
      nuke.onclick = (e) => e.isTrusted && TLS.send({ type: 'xray:nuke' });
      const close = document.createElement('button');
      close.textContent = 'Done';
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
