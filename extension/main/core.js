// MAIN world / document_start. Shared state for the interceptor modules.
// The registry below only exists while the extension's own files execute back-to-back;
// boot.js removes it before the first page script runs.
//
// Page scripts share this world and can replace any built-in later. So the rules for every file
// in main/ are:
//   1. Anything called after startup is captured here and invoked without a prototype lookup.
//   2. No array methods, spread, destructuring or for...of (they call replaceable iterators).
//   3. Objects we build are either read only for keys they own, or have a null prototype.
(() => {
  'use strict';
  const KEY = Symbol.for('tablock.boot');
  if (window[KEY]) return;

  // uncurry(fn)(self, a) is fn.call(self, a) with no property lookup at call time.
  const uncurry = Function.prototype.bind.bind(Function.prototype.call);
  const accessor = (object, name) => {
    const get = object && Object.getOwnPropertyDescriptor(object, name)?.get;
    return get ? uncurry(get) : null;
  };
  const method = (object, name) => (typeof object?.[name] === 'function' ? uncurry(object[name]) : null);

  const proto = (name) => window[name]?.prototype;
  const activation = navigator.userActivation;

  const N = {
    apply: Reflect.apply,
    Proxy: window.Proxy,
    defineProperty: Object.defineProperty,
    dispatch: uncurry(EventTarget.prototype.dispatchEvent),
    listen: uncurry(EventTarget.prototype.addEventListener),
    unlisten: uncurry(EventTarget.prototype.removeEventListener),
    CustomEvent: window.CustomEvent,
    stringify: JSON.stringify,
    parse: JSON.parse,
    URL: window.URL,
    href: accessor(proto('URL'), 'href'),
    hostname: accessor(proto('URL'), 'hostname'),
    RegExp: window.RegExp,
    exec: uncurry(RegExp.prototype.exec),
    slice: uncurry(String.prototype.slice),
    indexOf: uncurry(String.prototype.indexOf),
    replace: uncurry(String.prototype.replace),
    trim: uncurry(String.prototype.trim),
    lower: uncurry(String.prototype.toLowerCase),
    now: Date.now.bind(Date),
    later: window.setTimeout.bind(window),
    seen: uncurry(WeakSet.prototype.has),
    mark: uncurry(WeakSet.prototype.add),
    styleOf: window.getComputedStyle.bind(window),
    styleValue: method(proto('CSSStyleDeclaration'), 'getPropertyValue'),
    // Events
    type: accessor(proto('Event'), 'type'),
    target: accessor(proto('Event'), 'target'),
    cancelable: accessor(proto('Event'), 'cancelable'),
    prevent: method(proto('Event'), 'preventDefault'),
    stop: method(proto('Event'), 'stopImmediatePropagation'),
    path: method(proto('Event'), 'composedPath'),
    detail: accessor(proto('CustomEvent'), 'detail'),
    button: accessor(proto('MouseEvent'), 'button'),
    ctrlKey: accessor(proto('MouseEvent'), 'ctrlKey'),
    metaKey: accessor(proto('MouseEvent'), 'metaKey'),
    shiftKey: accessor(proto('MouseEvent'), 'shiftKey'),
    submitter: accessor(proto('SubmitEvent'), 'submitter'),
    // Navigation API (absent in older Firefox)
    navigationType: accessor(proto('NavigateEvent'), 'navigationType'),
    hashChange: accessor(proto('NavigateEvent'), 'hashChange'),
    downloadRequest: accessor(proto('NavigateEvent'), 'downloadRequest'),
    destination: accessor(proto('NavigateEvent'), 'destination'),
    userInitiated: accessor(proto('NavigateEvent'), 'userInitiated'),
    formData: accessor(proto('NavigateEvent'), 'formData'),
    destinationUrl: accessor(proto('NavigationDestination'), 'url'),
    sameDocument: accessor(proto('NavigationDestination'), 'sameDocument'),
    // DOM
    tagName: accessor(Element.prototype, 'tagName'),
    getAttr: method(Element.prototype, 'getAttribute'),
    hasAttr: method(Element.prototype, 'hasAttribute'),
    setAttr: method(Element.prototype, 'setAttribute'),
    removeAttr: method(Element.prototype, 'removeAttribute'),
    find: method(Element.prototype, 'querySelector'),
    rect: method(Element.prototype, 'getBoundingClientRect'),
    rects: method(Element.prototype, 'getClientRects'),
    rectCount: accessor(proto('DOMRectList'), 'length'),
    rectWidth: accessor(proto('DOMRectReadOnly'), 'width'),
    rectHeight: accessor(proto('DOMRectReadOnly'), 'height'),
    isConnected: accessor(proto('Node'), 'isConnected'),
    text: accessor(proto('Node'), 'textContent'),
    baseURI: accessor(proto('Node'), 'baseURI'),
    findInDocument: method(Document.prototype, 'querySelector'),
    byName: method(Document.prototype, 'getElementsByName'),
    shadowMode: accessor(proto('ShadowRoot'), 'mode'),
    windowName: accessor(window, 'name'),
    isActive: activation ? accessor(Object.getPrototypeOf(activation), 'isActive') : null,
    hasBeenActive: activation ? accessor(Object.getPrototypeOf(activation), 'hasBeenActive') : null,
    resolved: Promise.resolve.bind(Promise),
    rejected: Promise.reject.bind(Promise),
    then: uncurry(Promise.prototype.then)
  };

  /** Append without calling Array.prototype.push or any index setter the page installed. */
  const append = (list, value) =>
    N.defineProperty(list, list.length, { __proto__: null, value, writable: true, enumerable: true, configurable: true });

  const listeners = [];
  const shadowHooks = [];

  const T = {
    N,
    append,
    token: null,
    queue: [],
    attempts: [],
    shadowHooks,
    // Until the real policy arrives we behave like "watch": sneaky popups are blocked.
    policy: {
      mode: 'watch', siteRoot: location.hostname, lockRoot: null, bypass: null, auth: [], trusted: [], blocked: [],
      blockedPatterns: [], decoy: true, unload: true, overlays: true, modifierClicks: true,
      panic: true, panicThreshold: 2, panicMs: 5000,
      redirects: true, strict: false, list: true, clipboard: true, history: true, notify: true,
      trap: true, download: true, noisy: false
    }
  };

  /** Capture-phase listener that survives document.open()/write(), which erase all listeners. */
  T.listen = (target, type, handler) => {
    append(listeners, { target, type, handler });
    N.listen(target, type, handler, true);
  };
  T.rearm = () => {
    // Re-adding a listener that is still attached does nothing.
    for (let i = 0; i < listeners.length; i++) N.listen(listeners[i].target, listeners[i].type, listeners[i].handler, true);
  };

  /** Call with a null-prototype `data`, so an inherited toJSON cannot rewrite the message. */
  T.emit = (type, data) => {
    if (!T.token) {
      append(T.queue, { type, data });
      return;
    }
    const detail = N.stringify({ __proto__: null, type, data });
    N.dispatch(document, new N.CustomEvent('tls-up-' + T.token, { __proto__: null, detail }));
  };

  /** Run a captured getter that may not apply to this object. */
  T.read = (get, object) => {
    try {
      return get(object);
    } catch {
      return undefined;
    }
  };
  T.tag = (node) => T.read(N.tagName, node) ?? '';
  T.test = (regex, value) => N.exec(regex, value) !== null;
  T.startsWith = (value, prefix) => N.slice(value, 0, prefix.length) === prefix;

  T.resolve = (url) => {
    if (url === undefined || url === null || url === '') return 'about:blank';
    const text = `${url}`;
    try {
      return N.href(new N.URL(text, N.baseURI(document)));
    } catch {
      return text;
    }
  };

  T.host = (url) => {
    try {
      const host = N.hostname(new N.URL(url));
      return N.slice(host, -1) === '.' ? N.slice(host, 0, -1) : host;
    } catch {
      return '';
    }
  };

  T.matches = (host, domain) =>
    !!host && !!domain && (host === domain || N.slice(host, -domain.length - 1) === '.' + domain);

  T.inList = (host, list) => {
    for (let i = 0; i < list.length; i++) if (T.matches(host, list[i])) return true;
    return false;
  };

  /** Sign-in and payment hosts (HTTPS only), plus destinations the user marked "always allow". */
  T.isAuth = (url) => {
    const host = T.host(url);
    return (T.startsWith(url, 'https:') && T.inList(host, T.policy.auth)) || T.inList(host, T.policy.trusted);
  };

  T.isBlocked = (url) => {
    if (T.inList(T.host(url), T.policy.blocked)) return true;
    const patterns = T.policy.blockedPatterns;
    for (let i = 0; i < patterns.length; i++) {
      try {
        if (T.test(new N.RegExp(patterns[i], 'i'), url)) return true;
      } catch {
        /* invalid pattern */
      }
    }
    return false;
  };

  /** Is this a known popup destination (bundled list from EasyList)? */
  T.isListed = (url) => {
    if (!T.policy.list || !T.listed) return false;
    let host = T.host(url);
    if (T.inList(host, T.policy.trusted)) return false;
    for (let dot = N.indexOf(host, '.'); dot > 0; dot = N.indexOf(host, '.')) {
      if (N.indexOf(T.listed, ' ' + host + ' ') >= 0) return true;
      host = N.slice(host, dot + 1);
    }
    return false;
  };

  /** True while a click or key press is recent enough to count as "the user asked". */
  T.active = () => !N.isActive || N.isActive(activation);
  /** True once the user has interacted with this page at all (frames included). */
  T.touched = () => !!N.hasBeenActive && N.hasBeenActive(activation);
  /** Is an extra guard switched on for this page right now? */
  T.guarding = (flag) => T.policy.mode !== 'off' && !!T.policy[flag] && !T.bypassing();

  /** Does this destination belong to the site in the address bar? */
  T.sameSite = (url) => {
    // Mail and phone links hand over to another app and cannot show an advert.
    if (T.test(/^(mailto|tel|sms):/i, url)) return true;
    const inner = T.startsWith(url, 'blob:') ? N.slice(url, 5) : url;
    return T.matches(T.host(inner), T.policy.siteRoot);
  };

  T.bypassing = () => !!T.policy.bypass && T.policy.bypass.until > N.now();

  T.consumeBypass = () => {
    if (T.policy.bypass?.oneClick) {
      T.policy.bypass = null;
      T.emit('consume-bypass', { __proto__: null });
    }
  };

  T.report = (method, url, allowed, bypass) =>
    T.emit('event', { __proto__: null, method, url: N.slice(`${url}`, 0, 2000), allowed: !!allowed, bypass: !!bypass });

  /**
   * Tell the background a new tab is intentional so the tab-killer spares it.
   * strict: a script opened it in Guard mode, so it is closed if it ends up on another site.
   */
  T.grant = (url, strict) => T.emit('grant', { __proto__: null, url, strict: !!strict });

  /** The user is following a link or form in this tab; lets Lockdown accept where it ends up. */
  T.intend = (url) => {
    if (T.policy.mode !== 'off' && !T.policy.lockRoot) T.emit('nav', { __proto__: null, url });
  };

  T.recentAttempts = () => {
    const since = N.now() - T.policy.panicMs;
    const recent = [];
    for (let i = 0; i < T.attempts.length; i++) if (T.attempts[i] > since) append(recent, T.attempts[i]);
    T.attempts = recent;
    return recent.length;
  };

  /** Counts a suspicious attempt; returns true when the Panic Auto-Shield trips. */
  T.strike = () => {
    append(T.attempts, N.now());
    if (T.policy.panic && T.policy.mode === 'watch' && T.recentAttempts() >= T.policy.panicThreshold) {
      T.policy.mode = 'lock';
      T.emit('panic', { __proto__: null });
      return true;
    }
    return false;
  };

  /**
   * Single decision point for anything that would create a new tab or window.
   * userLink: a genuine (trusted) click/submit on a visible element.
   * modifier: the user explicitly ctrl/cmd/shift/middle clicked.
   * All four parameters are positional so none can be inherited from Object.prototype.
   */
  T.judgeOpen = (method, url, userLink, modifier) => {
    const p = T.policy;
    const block = (as) => {
      T.report(as, url, false, false);
      return false;
    };

    if (T.isBlocked(url)) return block('blocklist');
    if (p.mode === 'off') {
      T.grant(url, false);
      return true;
    }
    if (T.bypassing()) {
      T.consumeBypass();
      T.grant(url, false);
      T.report(method, url, true, true);
      return true;
    }
    if (modifier === true && p.modifierClicks) {
      T.grant(url, false);
      return true;
    }
    if (!T.sameSite(url) && T.isListed(url)) return block('blocklist');
    if (url !== 'about:blank' && T.isAuth(url)) {
      T.grant(url, false);
      T.report(method, url, true, false);
      return true;
    }
    if (p.mode === 'lock') return block(method);
    if (userLink === true) {
      T.grant(url, false);
      return true;
    }
    // Guard mode: a script wants a new tab. Allow it only for this site, shortly after a gesture.
    if (!T.active() || (url !== 'about:blank' && !T.sameSite(url))) {
      T.strike();
      return block(method);
    }
    // No benefit of the doubt: the tab has already been caught, or the user turned it off.
    if (p.strict) return block(method);
    if (T.strike()) return block(method);
    T.grant(url, true);
    T.report(method, url, true, false);
    return true;
  };

  /** An element that is effectively invisible yet covers much of the viewport. */
  T.isGhost = (el) => {
    const rect = N.rect(el);
    if (N.rectWidth(rect) * N.rectHeight(rect) < innerWidth * innerHeight * 0.5) return false;
    const style = N.styleOf(el);
    const css = (name) => N.styleValue(style, name);
    const position = css('position');
    if (position !== 'fixed' && position !== 'absolute') return false;
    if (css('opacity') < 0.1) return true;
    const transparent = css('background-color') === 'rgba(0, 0, 0, 0)' && css('background-image') === 'none';
    return transparent && css('z-index') >= 1000 && !N.trim(N.text(el)) && !N.find(el, 'img,video,svg,canvas,iframe');
  };

  /** Does a navigation target name create a new browsing context? */
  T.opensNew = (target) => {
    const name = N.trim(`${target || ''}`);
    if (!name) return false;
    const lower = N.lower(name);
    if (lower === '_self' || lower === '_parent' || lower === '_top') return false;
    if (lower === '_blank') return true;
    try {
      if ((N.windowName ? N.windowName(window) : window.name) === name) return false;
      const named = N.byName(document, name)[0];
      if (named && T.tag(named) === 'IFRAME') return false;
    } catch {
      /* cross-origin lookup */
    }
    return true;
  };

  T.baseTarget = () => {
    const base = N.findInDocument(document, 'base[target]');
    return base ? N.getAttr(base, 'target') ?? '' : '';
  };

  /** Wrap a native function in a Proxy so it still stringifies as native code. */
  T.proxy = (original, apply) => new N.Proxy(original, { __proto__: null, apply });
  T.patch = (object, name, apply) => {
    try {
      const original = object?.[name];
      if (typeof original === 'function') object[name] = T.proxy(original, apply);
    } catch {
      /* frozen or unwritable */
    }
  };

  // Listeners on window cannot see into closed shadow roots, and submit never leaves any root.
  T.patch(Element.prototype, 'attachShadow', (target, thisArg, args) => {
    const root = N.apply(target, thisArg, args);
    const closed = T.read(N.shadowMode, root) === 'closed';
    for (let i = 0; i < shadowHooks.length; i++) shadowHooks[i](root, closed);
    return root;
  });

  // Once a page has loaded, document.write() starts it over and erases the listeners. Before that it
  // erases nothing, so it is only watched from then on: watching earlier also made the browser blame
  // this file for warnings about the page's own markup.
  const rearmAfter = (target, thisArg, args) => {
    const result = N.apply(target, thisArg, args);
    T.rearm();
    return result;
  };
  let watching = false;
  const watchWrites = () => {
    if (watching) return;
    watching = true;
    T.patch(Document.prototype, 'write', rearmAfter);
    T.patch(Document.prototype, 'writeln', rearmAfter);
  };
  if (document.readyState === 'loading') N.listen(document, 'DOMContentLoaded', watchWrites, true);
  else watchWrites();

  window[KEY] = T;
})();
