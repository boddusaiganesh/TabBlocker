// Layer 4: disarms invisible full-screen click-hijack overlays, and takes floating adverts off the page.
(() => {
  const TLS = globalThis.TLS;
  if (!TLS || TLS.overlay) return;

  const MEDIA = 'img,video,canvas,svg,iframe,input,textarea,select,button,picture,object,embed,dialog,[role="dialog"]';
  const neutralized = new WeakSet();

  const alpha = (color) => {
    if (color === 'transparent') return 0;
    const parts = color.match(/[\d.]+/g);
    return parts && parts.length === 4 ? Number(parts[3]) : 1;
  };

  /** Returns a description when `el` looks like a hijack overlay, otherwise null. */
  function inspect(el, { loose = false } = {}) {
    if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) return null;
    if (el.hasAttribute('data-tablock-ui')) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
    const height = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
    const coverage = (width * height) / Math.max(1, innerWidth * innerHeight);
    if (coverage < (loose ? 0.2 : 0.55)) return null;

    const style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') return null;
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    // Layers we disarmed ourselves stay listed, so X-Ray can still highlight and remove them.
    if (style.pointerEvents === 'none' && !neutralized.has(el)) return null;
    const z = Number(style.zIndex) || 0;
    if (z < (loose ? 10 : 1000)) return null;

    const faded = Number(style.opacity) < 0.1;
    const clear = alpha(style.backgroundColor) < 0.05 && style.backgroundImage === 'none';
    if (!faded && !clear) return null;
    // Real interface layers have visible content; hijack layers are empty.
    if (!faded && (el.matches(MEDIA) || el.querySelector(MEDIA) || el.textContent.trim().length > 2)) return null;

    const link = el.closest('a[href]') ?? el.querySelector('a[href]');
    return { el, z, coverage, link: link?.href ?? '', tag: el.tagName.toLowerCase() };
  }

  // Only act on unmistakable cases, to never break legitimate "click outside to close" backdrops.
  // Lockdown is stricter: any layer stacked far above normal dialogs.
  const actionable = (hit, mode) => !!hit.link || hit.z >= (mode === 'lock' ? 10000 : 999999);

  function neutralize(el, link = '') {
    if (neutralized.has(el)) return;
    neutralized.add(el);
    el.style.setProperty('pointer-events', 'none', 'important');
    el.querySelectorAll('a,div').forEach((child) => child.style.setProperty('pointer-events', 'none', 'important'));
    const data = { method: 'overlay', url: link || location.href, allowed: false };
    TLS.send({ type: 'page:event', ...data });
    TLS.feedback?.blocked(data);
  }

  const enabled = () => TLS.policy && TLS.policy.mode !== 'off' && TLS.policy.overlays && !TLS.policy.bypass;

  // An ad network's own layer: added outside <body>, above everything, holding a frame written on the
  // spot that may open tabs. The box comes from a new random address each time, so its build is what
  // gives it away.
  const AD_FRAME = 'iframe[srcdoc][sandbox*="allow-popups"]';
  function isAdvert(el) {
    if (el === document.head || el === document.body || el.hasAttribute('data-tablock-ui') || !el.querySelector(AD_FRAME)) return false;
    const style = getComputedStyle(el);
    return style.position === 'fixed' && Number(style.zIndex) >= 2147483000;
  }

  function removeAdverts() {
    if (!enabled()) return;
    for (const el of document.documentElement.children) {
      // The advert's script may put its style back, so this is checked again on every change.
      if (el.style?.getPropertyValue('display') === 'none' || !isAdvert(el)) continue;
      el.style.setProperty('display', 'none', 'important');
      if (neutralized.has(el)) continue;
      neutralized.add(el);
      const data = { method: 'advert', url: location.href, allowed: false };
      TLS.send({ type: 'page:event', ...data });
      TLS.feedback?.blocked(data);
    }
  }

  function check(el) {
    const hit = inspect(el);
    if (hit && actionable(hit, TLS.policy.mode)) neutralize(el, hit.link);
  }

  // Probe what actually sits under strategic points of the viewport: cheap on any page size.
  function sweep() {
    if (!enabled() || !document.body) return;
    removeAdverts();
    for (const [x, y] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.8], [0.8, 0.2], [0.2, 0.8]]) {
      document.elementsFromPoint(innerWidth * x, innerHeight * y).slice(0, 4).forEach(check);
    }
  }

  let timer = 0;
  const schedule = () => {
    if (!timer) {
      timer = setTimeout(() => {
        timer = 0;
        sweep();
      }, 120);
    }
  };

  let pressed = null;
  addEventListener('pointerdown', (e) => (pressed = { el: e.target, at: Date.now() }), { capture: true, passive: true });

  /** The last press led to a blocked popup: if it landed on an invisible layer, remove that trap. */
  function disarmPressed() {
    if (!enabled() || !pressed || Date.now() - pressed.at > 1500) return;
    const hit = inspect(pressed.el);
    if (hit) neutralize(pressed.el, hit.link);
  }

  // Last line of defence: disarm right before the user's press lands.
  for (const type of ['pointerover', 'pointerdown', 'mousedown', 'touchstart']) {
    addEventListener(type, (e) => enabled() && e.target instanceof HTMLElement && check(e.target), { capture: true, passive: true });
  }

  TLS.overlay = {
    inspect,
    neutralize,
    disarmPressed,
    scanAll() {
      return Array.from(document.body?.querySelectorAll('*') ?? [])
        .slice(0, 6000)
        .map((el) => inspect(el, { loose: true }))
        .filter(Boolean)
        .slice(0, 40);
    },
    start() {
      new MutationObserver(() => {
        removeAdverts(); // at once, before it is ever painted
        schedule();
      }).observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
      addEventListener('DOMContentLoaded', sweep);
      addEventListener('load', sweep);
      TLS.onPolicy(schedule);
      schedule();
    }
  };
})();
