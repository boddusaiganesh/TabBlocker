// Guards against pages that try to hold on to the user: back-button traps, notification nagging,
// screen take-over and endless dialogs.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  const once = { __proto__: null };
  const reportOnce = (method) => {
    if (once[method]) return;
    once[method] = true;
    T.report(method, location.href, false, false);
  };

  // --- Back-button traps: extra history entries the user never asked for. ---
  const history = window.History?.prototype;
  const replaceState = history?.replaceState;
  let pushes = 0;
  let windowStart = 0;
  T.patch(history, 'pushState', (target, thisArg, args) => {
    const count = args.length;
    if (count < 2) return N.apply(target, thisArg, args);
    const url = count > 2 && args[2] !== undefined && args[2] !== null ? `${args[2]}` : null;
    const clean = url === null ? [args[0], args[1]] : [args[0], args[1], url];
    if (!T.guarding('history') || T.active()) return N.apply(target, thisArg, clean);
    const now = N.now();
    if (now - windowStart > 10000) {
      windowStart = now;
      pushes = 0;
    }
    pushes++;
    // Copies of the current address added without a click are the classic trap; so is a flood.
    const copy = url === null || T.resolve(url) === location.href;
    if (!copy && pushes <= 30) return N.apply(target, thisArg, clean);
    reportOnce('history-trap');
    return N.apply(replaceState, thisArg, clean);
  });

  // --- Notification prompts: on page load, or from a tab that has already misbehaved. ---
  const unwelcome = () =>
    T.guarding('notify') && !T.inList(location.hostname, T.policy.trusted) && (!T.active() || T.policy.noisy);
  const permission = window.Notification && Object.getOwnPropertyDescriptor(window.Notification, 'permission')?.get;
  T.patch(window.Notification, 'requestPermission', (target, thisArg, args) => {
    if (!unwelcome() || (permission && N.apply(permission, window.Notification, []) !== 'default')) {
      return N.apply(target, thisArg, args);
    }
    reportOnce('notification');
    if (args.length > 0 && typeof args[0] === 'function') args[0]('default');
    return N.resolved('default');
  });
  const DomError = window.DOMException;
  T.patch(window.PushManager?.prototype, 'subscribe', (target, thisArg, args) => {
    if (!unwelcome()) return N.apply(target, thisArg, args);
    reportOnce('notification');
    return N.rejected(new DomError('Registration failed', 'NotAllowedError'));
  });

  // --- Screen take-over: full screen or a hidden cursor from a click on nothing in particular. ---
  const CONTROL = 'button,a,input,select,textarea,label,summary,video,canvas,svg,[role="button"]';
  const closest = Function.prototype.bind.bind(Function.prototype.call)(Element.prototype.closest);
  let onControl = false;
  T.listen(window, 'pointerdown', (event) => {
    const target = N.path(event)[0];
    onControl = !!target && !!T.read((node) => closest(node, CONTROL), target);
  });
  T.listen(window, 'keydown', () => (onControl = true));

  const guardScreen = (name) => {
    T.patch(Element.prototype, name, (target, thisArg, args) => {
      const tag = T.tag(thisArg);
      // A game or player asks on its own element; scam pages ask for the whole page.
      const wholePage = tag === 'HTML' || tag === 'BODY';
      if (!T.guarding('trap') || !wholePage || (onControl && !T.policy.noisy)) return N.apply(target, thisArg, args);
      reportOnce('fullscreen');
      return N.resolved();
    });
  };
  guardScreen('requestFullscreen');
  guardScreen('webkitRequestFullscreen');
  guardScreen('webkitRequestFullScreen');
  guardScreen('mozRequestFullScreen');
  guardScreen('requestPointerLock');
  // Capturing Escape and the Windows key is what makes scam pages hard to leave.
  T.patch(window.Keyboard?.prototype, 'lock', (target, thisArg, args) => {
    if (!T.guarding('trap') || (onControl && !T.policy.noisy)) return N.apply(target, thisArg, args);
    reportOnce('fullscreen');
    return N.resolved();
  });

  // --- Dialog loops: a new dialog the instant the last one is closed, again and again. ---
  let closedAt = 0;
  let streak = 0;
  const guardDialog = (name, fallback) => {
    T.patch(window, name, (target, thisArg, args) => {
      streak = N.now() - closedAt < 800 ? streak + 1 : 0;
      if (streak >= 3 && T.guarding('trap')) {
        closedAt = N.now();
        reportOnce('dialog');
        return fallback;
      }
      const result = N.apply(target, thisArg, args);
      closedAt = N.now();
      return result;
    });
  };
  guardDialog('alert', undefined);
  guardDialog('confirm', false);
  guardDialog('prompt', null);
})();
