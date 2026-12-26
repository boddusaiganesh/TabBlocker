// Same-tab redirect guard and leave-page trap neutralizer.
// location.href/assign/replace are unforgeable in browsers, so the Navigation API is used:
// it cancels the navigation before any request leaves the page (no flash, no error screen).
// Where that is not possible (frames, older Firefox) the background sends the tab back.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  // Redirector and sign-in pages move on by themselves as soon as they load.
  const SETTLE_MS = 4000;
  const loadedAt = N.now();
  const settling = () => !T.touched() && N.now() - loadedAt < SETTLE_MS;
  // Sites that track outbound links cancel the click and then set the address themselves.
  const followsClick = (host) => !!T.clicked && N.now() - T.clicked.at < 5000 && T.host(T.clicked.url) === host;

  T.judgeNavigation = (url, userInitiated, posting) => {
    const p = T.policy;
    if (p.mode === 'off' || !T.test(/^https?:/i, url)) return true;
    const host = T.host(url);
    const block = (as) => {
      T.report(as, url, false, false);
      return false;
    };
    if (T.isBlocked(url)) return block('blocklist');
    const home = p.lockRoot || p.siteRoot;
    if (T.matches(host, home) || T.matches(host, p.siteRoot)) return true;
    if (T.bypassing()) {
      T.consumeBypass();
      return true;
    }
    if (T.isAuth(url)) return true;
    if (p.mode === 'lock') {
      // Sign-in and payment pages must be able to send the user back.
      if (T.inList(location.hostname, p.auth)) return true;
      // Domain Lock stops every external hop; plain Lockdown stops script-initiated ones.
      if (p.lockRoot) return block('redirect');
      return userInitiated ? true : block('redirect');
    }
    if (userInitiated) return true;
    // Sign-in and payment pages must be able to send the user back.
    if (T.inList(location.hostname, p.auth)) return true;
    if (T.isListed(url)) return block('blocklist');
    // Watch mode: "open a copy, then redirect the original" is the classic popunder.
    if (T.recentAttempts() > 0 && T.strike()) return block('redirect');
    // A script may not take the tab to another site on its own. POSTs (payment hand-offs) may:
    // cancelling one would lose what the user submitted.
    if (p.redirects && !posting && !settling() && !followsClick(host)) return block('redirect');
    return true;
  };

  const RISKY = /\.(exe|msi|msix|scr|pif|bat|cmd|ps1|vbs|vbe|jse|wsf|hta|lnk|jar|apk|dmg|pkg|iso|img|cpl|reg)([?#]|$)/i;
  /** A download a script starts by itself, of a file type that can run code. */
  T.forcedDownload = (name, url, userInitiated) => {
    if (userInitiated || !T.guarding('download') || !T.test(RISKY, name)) return false;
    // Web apps export their own files after a click; that stays allowed.
    if (T.active() && T.sameSite(url)) return false;
    T.report('download', url, false, false);
    return true;
  };

  if (window === window.top && window.navigation && N.destination) {
    T.listen(window.navigation, 'navigate', (event) => {
      if (!N.cancelable(event)) return;
      const type = N.navigationType(event);
      if (type === 'traverse' || type === 'reload') return;
      const destination = N.destination(event);
      if (N.hashChange(event) || N.sameDocument(destination)) return;
      const url = N.destinationUrl(destination);
      const userInitiated = N.userInitiated(event);
      const file = N.downloadRequest(event);
      if (file !== null) {
        if (T.forcedDownload(file || url, url, userInitiated)) N.prevent(event);
        return;
      }
      const posting = !!N.formData && !!N.formData(event);
      if (!T.judgeNavigation(url, userInitiated, posting)) N.prevent(event);
    });
  }

  // Registered first, so it can silence every later beforeunload handler on a locked page.
  T.listen(window, 'beforeunload', (event) => {
    if (T.policy.mode !== 'lock' || !T.policy.unload) return;
    N.stop(event);
    if (typeof window.onbeforeunload === 'function') T.report('unload', location.href, false, false);
  });
})();
