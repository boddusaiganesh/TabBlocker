// Boots the isolated-world modules and keeps the page policy fresh.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.started) return;
  TLS.started = true;

  TLS.api.runtime.onMessage.addListener((message) => {
    if (message?.type === 'policy:update') TLS.applyPolicy(message.policy);
    else if (message?.type === 'xray:state') TLS.xray.set(message.on);
    else if (message?.type === 'xray:nuke') TLS.xray.nuke();
    else if (message?.type === 'pick:start') TLS.picker.start();
  });

  TLS.overlay.start();
  TLS.feedback.start();
  TLS.picker.boot();

  const refresh = () =>
    TLS.send({ type: 'policy:get' }).then((reply) => {
      TLS.applyPolicy(reply?.policy);
      if (reply?.xray) TLS.xray.set(true);
    });
  refresh();
  // Pages restored from the back/forward cache may hold a stale policy.
  addEventListener('pageshow', (e) => e.persisted && refresh());
})();
