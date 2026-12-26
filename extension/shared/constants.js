export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  lockEverything: false,
  domainLockByDefault: false,
  blockOverlays: true,
  blockUnloadTraps: true,
  guardRedirects: true,
  strictPopups: false,
  popupList: true,
  skipRedirects: true,
  stripTracking: true,
  clipboardGuard: true,
  historyGuard: true,
  notificationGuard: true,
  trapGuard: true,
  downloadGuard: true,
  decoyWindows: true,
  allowModifierClicks: true,
  networkGuard: true,
  adNetworkRules: true,
  showToasts: false,
  hoverPreview: false,
  keepHistory: true,
  panicShield: true,
  panicThreshold: 2,
  panicSeconds: 5,
  bypassMode: 'oneclick',
  bypassSeconds: 10,
  theme: 'dark'
});

export const DEFAULT_AUTH_DOMAINS = Object.freeze([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'login.live.com',
  'checkout.stripe.com',
  'js.stripe.com',
  'hooks.stripe.com',
  'paypal.com',
  'github.com',
  'auth0.com',
  'okta.com',
  'pay.google.com',
  'checkout.razorpay.com',
  'checkout.paddle.com'
]);

export const DEFAULT_LISTS = Object.freeze({
  locked: [], // [{ domain, domainLock }]
  allowed: [], // domains where the shield is off
  blocked: [], // destinations that are never allowed
  auth: [...DEFAULT_AUTH_DOMAINS],
  trusted: [], // destinations the user marked "always allow"
  rules: [], // [{ id, type: 'lock' | 'allow' | 'block', pattern, enabled }]
  hidden: [] // elements the user picked to hide: [{ domain, selector }]
});

export const DEFAULT_STATS = Object.freeze({ total: 0, byMethod: {}, byDay: {}, bySite: {} });

export const METHOD_LABELS = Object.freeze({
  'window.open': 'window.open',
  modal: 'showModalDialog',
  blank: 'about:blank popunder',
  link: 'target="_blank"',
  'script-click': 'scripted click',
  form: 'form redirect',
  redirect: 'same-tab redirect',
  'tab-kill': 'forced tab',
  overlay: 'click overlay',
  unload: 'leave-page trap',
  network: 'network redirect',
  blocklist: 'blocklisted',
  clipboard: 'clipboard command',
  'history-trap': 'back-button trap',
  notification: 'notification prompt',
  fullscreen: 'screen takeover',
  dialog: 'dialog loop',
  download: 'forced download'
});

// Heuristic weights for the per-tab threat score.
export const METHOD_WEIGHTS = Object.freeze({
  blank: 30,
  overlay: 30,
  'script-click': 25,
  'tab-kill': 20,
  'window.open': 18,
  modal: 18,
  form: 18,
  redirect: 20,
  network: 20,
  blocklist: 35,
  link: 5,
  unload: 10,
  clipboard: 40,
  'history-trap': 10,
  notification: 10,
  fullscreen: 20,
  dialog: 20,
  download: 30
});
