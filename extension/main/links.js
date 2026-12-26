// Anchor interception: real clicks, synthetic clicks, detached anchors and invisible anchors.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  const isAnchor = (node) => {
    const tag = T.tag(node);
    return tag === 'A' || tag === 'AREA' || tag === 'a'; // lower case in SVG
  };
  const hrefOf = (anchor) => N.getAttr(anchor, 'href') ?? N.getAttr(anchor, 'xlink:href');
  const linkIn = (event) => {
    const path = N.path(event);
    for (let i = 0; i < path.length; i++) if (isAnchor(path[i]) && hrefOf(path[i]) !== null) return path[i];
    return null;
  };
  const urlOf = (anchor) => T.resolve(hrefOf(anchor));
  const targetOf = (anchor) => N.getAttr(anchor, 'target') ?? T.baseTarget();

  const cancel = (event, anchor) => {
    N.prevent(event);
    if (N.cancelable(event)) return;
    // A script can dispatch a click that ignores preventDefault(). Take the address away instead,
    // and stop the event so no later listener can put it back before the browser follows it.
    N.stop(event);
    const href = N.getAttr(anchor, 'href');
    N.removeAttr(anchor, 'href');
    N.later(() => N.setAttr(anchor, 'href', href), 0);
  };

  const onClick = (event) => {
    const button = T.read(N.button, event);
    if (N.type(event) === 'auxclick' && button !== 1) return;
    const anchor = linkIn(event);
    if (!anchor) return;
    const url = urlOf(anchor);
    if (!T.test(/^(https?:|about:|data:|blob:)/i, url)) return;
    const trusted = event.isTrusted;

    if (trusted && T.policy.mode !== 'off' && !T.bypassing() && T.policy.overlays && T.isGhost(anchor)) {
      cancel(event, anchor);
      N.stop(event);
      T.report('overlay', url, false, false);
      return;
    }

    if (N.hasAttr(anchor, 'download')) {
      if (T.forcedDownload(N.getAttr(anchor, 'download') || url, url, trusted)) cancel(event, anchor);
      return;
    }
    if (trusted) T.clicked = { __proto__: null, url, at: N.now() };

    const modifier =
      trusted && (!!T.read(N.ctrlKey, event) || !!T.read(N.metaKey, event) || !!T.read(N.shiftKey, event) || button === 1);
    const target = targetOf(anchor);
    if (modifier || T.opensNew(target)) {
      if (!T.judgeOpen(trusted ? 'link' : 'script-click', url, trusted, modifier)) {
        cancel(event, anchor);
        return;
      }
      const rel = N.getAttr(anchor, 'rel') ?? '';
      if (T.host(url) !== location.hostname && !T.test(/(^|\s)opener(\s|$)/i, rel)) {
        N.setAttr(anchor, 'rel', rel + ' noopener'); // stop reverse tabnabbing
      }
      return;
    }

    // From inside a frame, only _top and _parent links move the page the user is on.
    if (trusted && (window === window.top || T.test(/^_(top|parent)$/i, target))) T.intend(url);

    // Browsers without the Navigation API: guard same-tab hops here.
    if (!window.navigation && window === window.top && T.judgeNavigation && !T.judgeNavigation(url, trusted)) {
      cancel(event, anchor);
    }
  };

  // A right-click means the user may pick "Open link in new tab" from the menu.
  const onMenu = (event) => {
    if (!event.isTrusted) return;
    const anchor = linkIn(event);
    if (anchor && T.isGhost(anchor)) return;
    // Without a link the menu can still open a tab (an image, a search for the selected text).
    T.emit('grant', { __proto__: null, url: anchor ? urlOf(anchor) : '*', menu: true });
  };

  T.listen(window, 'click', onClick);
  T.listen(window, 'auxclick', onClick);
  T.listen(window, 'contextmenu', onMenu);
  T.append(T.shadowHooks, (root, closed) => {
    // Open roots are already visible to the window listeners through composedPath().
    if (!closed) return;
    N.listen(root, 'click', onClick, true);
    N.listen(root, 'auxclick', onClick, true);
    N.listen(root, 'contextmenu', onMenu, true);
  });

  // Detached anchors never bubble to window, so hook the two ways to "click" them.
  const allowDetached = (node) => {
    if (!isAnchor(node) || N.isConnected(node) || !N.getAttr(node, 'href')) return true;
    if (N.hasAttr(node, 'download')) {
      const url = urlOf(node);
      return !T.forcedDownload(N.getAttr(node, 'download') || url, url, false);
    }
    if (!T.opensNew(targetOf(node))) return true;
    return T.judgeOpen('script-click', urlOf(node), false, false);
  };

  T.patch(HTMLElement.prototype, 'click', (target, thisArg, args) =>
    allowDetached(thisArg) ? N.apply(target, thisArg, args) : undefined
  );
  T.patch(EventTarget.prototype, 'dispatchEvent', (target, thisArg, args) => {
    if (args.length > 0 && T.read(N.type, args[0]) === 'click' && !allowDetached(thisArg)) return false;
    return N.apply(target, thisArg, args);
  });
})();
