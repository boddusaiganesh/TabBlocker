// Skips "you are leaving" redirect pages: the link is pointed at its destination just before the
// browser follows it.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.skip) return;
  TLS.skip = true;

  const rewrite = (event) => {
    const policy = TLS.policy;
    if (!event.isTrusted || !policy || policy.mode === 'off' || !policy.skip) return;
    if (event.type === 'keydown' && event.key !== 'Enter') return;
    const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement && node.href);
    if (!link) return;
    const real = globalThis.tablockUnwrap(link.href, { redirectorsOnly: true });
    if (real !== link.href) link.href = real;
  };

  for (const type of ['pointerdown', 'keydown', 'contextmenu']) addEventListener(type, rewrite, true);
})();
