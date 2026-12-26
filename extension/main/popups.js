// window.open / showModalDialog / document.open interception, including iframe-borrowed copies.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  // Anti-anti-popup stealth: hand blocked scripts a believable window so they don't retry or complain.
  const decoy = () => {
    const noop = () => {};
    const fake = {
      closed: false,
      name: '',
      opener: window,
      location: { href: 'about:blank', assign: noop, replace: noop, reload: noop, toString: () => 'about:blank' },
      document: { write: noop, writeln: noop, open: noop, close: noop, body: null, location: {} },
      focus: noop,
      blur: noop,
      postMessage: noop,
      moveTo: noop,
      resizeTo: noop,
      addEventListener: noop,
      removeEventListener: noop,
      close() {
        this.closed = true;
      }
    };
    fake.window = fake.self = fake;
    return fake;
  };

  const interceptOpen = (name) => (target, thisArg, args) => {
    // Convert each argument exactly once, so what is judged is what the browser receives.
    // Array literals and length checks keep page-defined index getters out of it.
    const count = args.length;
    const url = count > 0 && args[0] !== undefined ? `${args[0]}` : '';
    const frame = count > 1 && args[1] !== undefined ? `${args[1]}` : '_blank';
    const features = count > 2 && args[2] !== undefined ? `${args[2]}` : '';
    const clean = count > 2 ? [url, frame, features] : count > 1 ? [url, frame] : count > 0 ? [url] : [];
    // _self/_top/named frames are navigations, which navigation.js guards.
    if (!T.opensNew(frame || '_blank')) return N.apply(target, thisArg, clean);
    if (T.judgeOpen(name, T.resolve(url), false, false)) return N.apply(target, thisArg, clean);
    return T.policy.decoy ? decoy() : null;
  };

  const nativeOpen = window.open;
  const hooked = new WeakSet();

  // A javascript: frame runs before anyone asks for its window, so frames are also hooked as
  // they appear. Observer callbacks run before the frame's own script does.
  const uncurry = Function.prototype.bind.bind(Function.prototype.call);
  const Observer = window.MutationObserver;
  const observe = uncurry(Observer.prototype.observe);
  const byTag = uncurry(Document.prototype.getElementsByTagName);
  const sizeOf = uncurry(Object.getOwnPropertyDescriptor(HTMLCollection.prototype, 'length').get);
  const windowGetters = [];
  const hookFrames = (doc) => {
    for (let t = 0; t < 2; t++) {
      const frames = byTag(doc, t === 0 ? 'iframe' : 'frame');
      for (let i = 0; i < sizeOf(frames); i++) {
        for (let g = 0; g < windowGetters.length; g++) {
          const win = T.read(windowGetters[g], frames[i]);
          if (win) hookWindow(win);
        }
      }
    }
  };

  const hookWindow = (win) => {
    try {
      if (!win || N.seen(hooked, win.document)) return;
      N.mark(hooked, win.document);
      T.patch(win, 'open', interceptOpen('window.open'));
      T.patch(win, 'showModalDialog', interceptOpen('modal'));
      const doc = win.document;
      observe(new Observer(() => hookFrames(doc)), doc, { __proto__: null, childList: true, subtree: true });
    } catch {
      /* cross-origin frames run their own copy of this script */
    }
  };
  // Scripts often create an iframe just to borrow its clean window.open.
  const frameProtos = [HTMLIFrameElement.prototype, window.HTMLFrameElement?.prototype];
  for (let i = 0; i < frameProtos.length; i++) {
    const proto = frameProtos[i];
    const descriptor = proto && Object.getOwnPropertyDescriptor(proto, 'contentWindow');
    if (!descriptor?.get) continue;
    T.append(windowGetters, uncurry(descriptor.get));
    N.defineProperty(proto, 'contentWindow', {
      __proto__: null,
      configurable: descriptor.configurable,
      enumerable: descriptor.enumerable,
      get: T.proxy(descriptor.get, (target, thisArg, args) => {
        const win = N.apply(target, thisArg, args);
        hookWindow(win);
        return win;
      })
    });
  }

  hookWindow(window);

  // document.open(url, name, features) is a disguised window.open. The one-argument form wipes
  // every event listener, so ours are restored straight afterwards.
  T.patch(Document.prototype, 'open', (target, thisArg, args) => {
    if (args.length >= 3) return interceptOpen('window.open')(nativeOpen, window, args);
    const result = N.apply(target, thisArg, args);
    T.rearm();
    return result;
  });
})();
