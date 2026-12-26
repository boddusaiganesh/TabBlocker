// Isolated world: relays between the MAIN-world interceptors and the background worker.
(() => {
  if (globalThis.TLS) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const token = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join('');

  const TLS = (globalThis.TLS = {
    api,
    token,
    policy: null,
    listeners: [],
    onPolicy(fn) {
      TLS.listeners.push(fn);
      if (TLS.policy) fn(TLS.policy);
    },
    send(message) {
      try {
        return api.runtime.sendMessage(message).catch(() => null);
      } catch {
        return Promise.resolve(null); // extension was reloaded
      }
    },
    applyPolicy(policy) {
      if (!policy) return;
      TLS.policy = policy;
      document.dispatchEvent(new CustomEvent('tls-down-' + token, { detail: JSON.stringify({ type: 'policy', data: policy }) }));
      TLS.listeners.forEach((fn) => fn(policy));
    }
  });

  const POPUPS = ['window.open', 'modal', 'script-click', 'form', 'link'];

  const onUp = (event) => {
    const { type, data } = JSON.parse(event.detail);
    TLS.send({ ...data, type: 'page:' + type });
    if (type === 'event' && !data.allowed) {
      TLS.feedback?.blocked(data);
      // A click that only produced a blocked popup may have landed on an invisible layer.
      if (POPUPS.includes(data.method)) TLS.overlay?.disarmPressed();
    }
    if (type === 'consume-bypass' && TLS.policy) TLS.policy.bypass = null;
    if (type === 'panic' && TLS.policy) TLS.policy.mode = 'lock';
  };
  const listen = () => document.addEventListener('tls-up-' + token, onUp);
  listen();
  // document.open() erases every listener. Observers survive it, and re-adding is a no-op otherwise.
  new MutationObserver(listen).observe(document, { childList: true });

  const offer = () => document.dispatchEvent(new CustomEvent('tls-offer', { detail: token }));
  let accepted = false;
  const onReady = () => !accepted && offer();
  document.addEventListener('tls-ready', onReady, true);
  document.addEventListener(
    'tls-accept',
    () => {
      accepted = true;
      document.removeEventListener('tls-ready', onReady, true);
    },
    { once: true, capture: true }
  );
  offer();

  // A frame with scripting switched off has no page layer to vouch for the user's own link clicks.
  const vouch = (event) => {
    if (accepted || !event.isTrusted) return;
    const link = event.composedPath().find((node) => node.localName === 'a' || node.localName === 'area');
    const url = link?.href?.baseVal ?? link?.href;
    if (url) TLS.send({ type: 'page:grant', url: String(url) });
  };
  addEventListener('click', vouch, true);
  addEventListener('auxclick', vouch, true);
})();
