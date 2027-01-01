// Runs the real extension in headless Edge, Chrome, Brave or Chromium over the DevTools protocol.
//   npm run test:browser                 all cases
//   npm run test:browser -- some,shadow  only these names
// BROWSER_PATH overrides the browser, EXT_DIR points at a different copy of the extension, and
// HEADED=1 shows the window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startSite, sleep, LISTED } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const browserExe = process.env.BROWSER_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => fs.existsSync(p));
if (!browserExe) throw new Error('No Edge or Chromium found. Set BROWSER_PATH.');
const only = process.argv[2]?.split(',');

// Load a copy: browsers write a _metadata folder into unpacked extension directories.
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tablock-e2e-'));
const extensionDir = path.join(workDir, 'extension');
fs.cpSync(process.env.EXT_DIR || path.resolve(here, '../../extension'), extensionDir, { recursive: true });

// Test downloads stay in the temporary folder, never in the person's own Downloads.
fs.mkdirSync(path.join(workDir, 'profile', 'Default'), { recursive: true });
fs.writeFileSync(path.join(workDir, 'profile', 'Default', 'Preferences'), JSON.stringify({
  download: { default_directory: path.join(workDir, 'saved'), prompt_for_download: false, directory_upgrade: true },
}));

const site = await startSite();
const { u, strip } = site;

// ---------- DevTools protocol ----------
let proc, pipe, seq = 0, events = [];
const pending = new Map();
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('timeout ' + method)); }, 8000);
  pending.set(id, (m) => { clearTimeout(timer); m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result); });
  pipe.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});

const profile = path.join(workDir, 'profile');
const hasWorker = async (tries) => {
  for (let i = 0; i < tries; i++) {
    if ((await targets()).some((t) => t.type === 'service_worker' && t.url.endsWith('/background/index.js'))) return true;
    await sleep(100);
  }
  return false;
};
async function launch() {
  // A pipe rather than a port: it is the only channel Chrome lets extensions be loaded over.
  proc = spawn(browserExe, [
    ...(process.env.HEADED ? [] : ['--headless=new']), '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`,
    `--load-extension=${extensionDir}`,
    `--host-resolver-rules=MAP *.test 127.0.0.1, MAP ${LISTED} 127.0.0.1`,
    // Clipboard and notification APIs exist only on secure origins, and Brave holds back any file from
    // a plain-HTTP one until the person approves it (ad.test is the frame that offers a download).
    `--unsafely-treat-insecure-origin-as-secure=http://site.test:${site.port},http://ad.test:${site.port}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,DisableLoadExtensionCommandLineSwitch',
    '--window-size=1200,800', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  pipe = proc.stdio[3];
  pipe.on('error', () => {});
  let buffered = '';
  proc.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    const parts = (buffered + chunk).split('\0');
    buffered = parts.pop();
    for (const part of parts) {
      const m = JSON.parse(part);
      if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); } else events.push(m);
    }
  });
  await send('Target.setDiscoverTargets', { discover: true });
  // Branded Chrome ignores --load-extension.
  if (!(await hasWorker(30))) {
    console.log('note: loading the extension over the debugging pipe');
    await send('Extensions.loadUnpacked', { path: extensionDir });
  }
}
async function quit() {
  try { await send('Browser.close'); } catch {}
  await sleep(1000);
  proc.kill();
}

const targets = async () => (await send('Target.getTargets')).targetInfos;
async function attach(targetId) {
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  return sessionId;
}
const evaluate = async (session, expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
async function click(session, x = 100, y = 45) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }, session);
}

let extId, control;
let firstRunPages = [];
async function openControl() {
  // Always wait for the worker: after a restart the extension takes a moment to load again.
  let worker;
  for (let i = 0; i < 80 && !worker; i++) {
    worker = (await targets()).find((t) => t.type === 'service_worker' && t.url.endsWith('/background/index.js'));
    if (!worker) await sleep(100);
  }
  if (!worker) throw new Error('extension service worker not found');
  if (!extId) {
    extId = new URL(worker.url).host;
    await sleep(1500);
    firstRunPages = (await targets()).filter((t) => t.type === 'page' && t.url.includes(extId)).map((t) => t.url);
  }
  const url = `chrome-extension://${extId}/ui/options/options.html`;
  const { targetId } = await send('Target.createTarget', { url });
  await sleep(600);
  control = await attach(targetId);
  for (let i = 0; i < 20 && !(await evaluate(control, '!!globalThis.chrome?.storage').catch(() => false)); i++) {
    await sleep(500);
    await send('Page.navigate', { url }, control);
  }
  if (!(await evaluate(control, '!!globalThis.chrome?.storage'))) {
    throw new Error('extension page unavailable: ' + (await evaluate(control, "location.href + ' | ' + document.title + ' | ' + (document.body?.innerText ?? '').slice(0, 200)")));
  }
}
const ask = (message) => evaluate(control, `chrome.runtime.sendMessage(${JSON.stringify(message)})`);

// How many files reached the disk since the last call; removes them again.
const takeDownloads = async () => {
  // A browser still writing a file is given time to finish before it is counted.
  const writing = "chrome.downloads.search({ state: 'in_progress' }).then((list) => list.length)";
  for (let i = 0; i < 60 && (await evaluate(control, writing)); i++) await sleep(250);
  return evaluate(control, `chrome.downloads.search({}).then(async (list) => {
    for (const d of list) {
      if (d.state === 'complete') await chrome.downloads.removeFile(d.id).catch(() => {});
      else await chrome.downloads.cancel(d.id).catch(() => {});
      await chrome.downloads.erase({ id: d.id });
    }
    return list.filter((d) => d.state === 'complete').length;
  })`);
};

const MODES = {
  guard: {},
  lock: { lockEverything: true },
  domain: { lockEverything: true, domainLockByDefault: true },
};

async function run({ page, mode, settings, lists, clicks = 1, bypass, xray, navigateAway, typed, after, wait = 0, noClick, seeRequests, answerDialogs }) {
  await evaluate(control, `chrome.storage.local.set({settings:${JSON.stringify({ ...MODES[mode], ...settings })},lists:${JSON.stringify(lists ?? {})}})`);
  await sleep(250);
  const before = new Set((await targets()).map((t) => t.targetId));
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const session = await attach(targetId);
  await send('Page.enable', {}, session);
  events = [];
  await takeDownloads();
  await send('Page.navigate', { url: u('site', '/' + page) }, session);
  await sleep(900);
  const tabId = await evaluate(control, `chrome.tabs.query({url:'http://site.test/*'}).then(t=>t.at(-1)?.id)`);
  if (bypass) { await ask({ type: 'ui:bypass', tabId }); await sleep(300); }
  await send('Page.bringToFront', {}, session);
  events = [];
  site.hits.length = 0;
  const result = {};
  let answering;
  if (answerDialogs) {
    result.dialogs = 0;
    answering = setInterval(() => {
      const open = events.filter((e) => e.method === 'Page.javascriptDialogOpening').length;
      if (open <= result.dialogs) return;
      result.dialogs++;
      send('Page.handleJavaScriptDialog', { accept: true }, session).catch(() => {});
    }, 100);
  }

  if (navigateAway) {
    await click(session);
    await sleep(300);
    send('Page.navigate', { url: u('other', '/landed') }, session).catch(() => {});
    await sleep(1200);
    result.dialog = events.some((e) => e.method === 'Page.javascriptDialogOpening');
    if (result.dialog) await send('Page.handleJavaScriptDialog', { accept: true }, session).catch(() => {});
  } else {
    if (typed) {
      await send('Page.navigate', { url: u('site', typed) }, session);
    } else {
      for (let i = 0; i < clicks; i++) {
        await send('Page.bringToFront', {}, session);
        if (page !== 'meta' && !noClick) await click(session);
        await sleep(700);
      }
    }
    await sleep((page === 'meta' ? 2500 : 1300) + wait);
    clearInterval(answering);
    const created = events.filter((e) => e.method === 'Target.targetCreated' && e.params.targetInfo.type === 'page').map((e) => e.params.targetInfo.targetId);
    const all = await targets();
    if (seeRequests) result.requested = [...site.hits];
    result.created = created.length;
    result.left = all.filter((t) => t.type === 'page' && created.includes(t.targetId)).map((t) => strip(t.url));
    result.main = strip(all.find((t) => t.targetId === targetId)?.url ?? '(closed)').replace(extId, 'EXT');
    result.title = await evaluate(session, 'document.title').catch(() => '');
    if (xray) {
      const count = () => evaluate(session, "document.querySelectorAll('a[target=_blank]').length");
      const had = await count();
      await ask({ type: 'ui:nuke', tabId });
      await sleep(500);
      result.overlays = [had, await count()];
    }
    const state = await ask({ type: 'ui:state', tabId });
    result.mode = state?.mode;
    result.feed = state?.feed.map((f) => f.method + (f.allowed ? ':allowed' : ''));
    if (after) Object.assign(result, await after({ session, tabId, targetId }));
  }
  for (const t of await targets()) if (t.type === 'page' && !before.has(t.targetId)) await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  await sleep(200);
  return result;
}

// ---------- expectations ----------
const noTab = (r) => r.created === 0 && r.left.length === 0;
const nothingLeft = (r) => r.left.length === 0;
const oneTab = (r) => r.left.length === 1;
const stays = (r) => r.main.startsWith('http://site.test/') && !r.main.includes('/landed');
const followed = (r) => r.main.startsWith('http://other.test/landed');

const cases = [];
const add = (name, mode, expect, extra = {}) => cases.push({ name, mode, expect, page: name.split('#')[0], ...extra });

for (const page of ['open', 'blank', 'synth', 'form', 'aboutblank', 'samesite', 'overlaylink', 'overlaydiv', 'frameopen', 'contentdoc', 'shadow', 'shadowform', 'iframeopen'])
  add(page, 'lock', noTab);
// Guard: real clicks on visible links and same-site popups work, everything sneaky does not.
for (const page of ['open', 'synth', 'form', 'overlaylink', 'frameopen', 'contentdoc', 'iframeopen']) add(page, 'guard', noTab);
for (const page of ['overlaydiv', 'aboutblank', 'samehop']) add(page, 'guard', nothingLeft);
for (const page of ['blank', 'samesite', 'shadow', 'shadowform', 'printwindow']) add(page, 'guard', oneTab);
for (const page of ['reflect', 'some', 'prevent', 'proxytrap', 'iterator', 'tostring', 'spoofpolicy', 'docopen', 'noncancel', 'inherited', 'indexed']) {
  add(page, 'lock', noTab);
  add(page, 'guard', page === 'tostring' ? (r) => r.left.every((url) => url.startsWith('http://site.test')) : nothingLeft);
}
add('opener', 'guard', (r) => noTab(r) && stays(r));
for (const page of ['href', 'assign', 'meta']) for (const mode of ['lock', 'domain']) add(page, mode, stays);
add('server', 'lock', stays);
add('server', 'domain', (r) => stays(r) || r.main.startsWith('chrome-extension://EXT/ui/blocked/'));
add('iframetop', 'lock', stays);
add('iframetop', 'domain', (r) => stays(r) || r.main.startsWith('chrome-extension://EXT/ui/blocked/'));
// False positives: these must keep working.
add('samelink', 'domain', (r) => r.main === 'http://site.test/landed');
add('extlink', 'lock', followed);
add('extredirect', 'lock', followed);
add('extform', 'lock', (r) => r.main.startsWith('http://other.test/landed'));
add('quiet#typed-redirect', 'lock', followed, { typed: '/302' });
add('quiet#typed-redirect-domain', 'domain', followed, { typed: '/302' });
add('backdrop', 'lock', (r) => r.title === 'menu closed');
add('backdrop', 'guard', (r) => r.title === 'menu closed');
// Panic and bypass.
add('two#panic', 'guard', nothingLeft, { clicks: 2 });
add('twosame#panic', 'guard', (r) => nothingLeft(r) && r.mode === 'lock', { clicks: 2 });
add('two#bypass-oneclick', 'lock', (r) => r.left.length === 1 && r.mode === 'lock', { clicks: 2, bypass: true });
add('two#bypass-timed', 'guard', (r) => r.left.length === 2 && r.mode === 'watch', { clicks: 2, bypass: true, settings: { bypassMode: 'timed' } });
add('overlaylink#xray', 'guard', (r) => r.overlays[0] === 1 && r.overlays[1] === 0, { xray: true });
add('unload#lock', 'lock', (r) => !r.dialog, { navigateAway: true });
add('unload#guard', 'guard', (r) => r.dialog, { navigateAway: true });
// The blocked page must not offer "Open once" to a page that was never blocked.
add('quiet#blockedpage', 'guard', (r) => r.proceedDisabled === true, {
  after: async ({ session }) => {
    const to = `chrome-extension://${extId}/ui/blocked/blocked.html#${u('other', '/landed')}`;
    await send('Page.navigate', { url: u('site', '/evilblocked?to=' + encodeURIComponent(to)) }, session);
    await sleep(1500);
    return { proceedDisabled: await evaluate(session, "document.getElementById('proceed')?.disabled ?? 'no-button'").catch((e) => e.message) };
  },
});
add('quiet#unlock-keeps-rule', 'guard', (r) => r.locked?.includes('site.test') && r.modeAfter === 'watch', {
  lists: { locked: [{ domain: 'site.test', domainLock: false }] },
  after: async ({ tabId }) => {
    const state = await ask({ type: 'ui:lock', on: false, tabId });
    const saved = await evaluate(control, "chrome.storage.local.get('lists').then(d=>d.lists.locked.map(e=>e.domain))");
    return { modeAfter: state.mode, locked: saved };
  },
});
add('quiet#feed-actions', 'guard', (r) => r.trusted && r.blocked && r.here === 'http://other.test/landed', {
  after: async ({ tabId, targetId }) => {
    await ask({ type: 'ui:trust', tabId, url: u('other', '/landed') });
    await ask({ type: 'ui:block', tabId, url: u('third', '/landed') });
    const lists = await evaluate(control, "chrome.storage.local.get('lists').then(d=>d.lists)");
    await ask({ type: 'ui:here', tabId, url: u('other', '/landed') });
    await sleep(900);
    const here = strip((await targets()).find((t) => t.targetId === targetId).url);
    return { trusted: lists.trusted.includes('other.test'), blocked: lists.blocked.includes('third.test'), here };
  },
});

// Guard mode: scripts and frames may not take the tab to another site.
for (const page of ['href', 'assign', 'iframetop', 'listedscript']) add(page, 'guard', stays);
add('late', 'guard', stays, { noClick: true, wait: 5000 });
add('auto#typed', 'guard', followed, { typed: '/auto' });
add('tracked', 'guard', followed);
add('postpay', 'guard', followed);
add('href#off', 'guard', followed, { settings: { guardRedirects: false } });
// A tab caught once gets no more script windows, so the next attempt does not flash.
add('aboutblank#repeat', 'guard', (r) => r.created === 1 && r.left.length === 0, { clicks: 2, settings: { panicShield: false } });
for (const page of ['aboutblank', 'samehop', 'samesite']) add(page + '#strict', 'guard', noTab, { settings: { strictPopups: true } });
// The rule that stops a frame moving the tab must be there even before the tab's own rule is.
const toThird = (r) => r.moved === 'http://third.test/landed';
const reloadFrameAndClick = async ({ session, targetId }) => {
  await evaluate(session, "void (document.querySelector('iframe').src += '')");
  await sleep(1200);
  await click(session);
  await sleep(1500);
  return { moved: strip((await targets()).find((t) => t.targetId === targetId).url) };
};
add('iframetop#before-tab-rule', 'guard', (r) => r.moved === 'http://site.test/iframetop', {
  noClick: true,
  after: async (context) => {
    await evaluate(control, `chrome.declarativeNetRequest.getSessionRules()
      .then((rules) => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((r) => r.id) }))`);
    return reloadFrameAndClick(context);
  },
});
// Where frames may move the tab: the site is Off, a pattern rule turns it off, or a click is allowed.
for (const [name, lists] of [
  ['site-off', { allowed: ['site.test'] }],
  ['pattern-off', { rules: [{ id: '1', type: 'allow', pattern: 'site\\.test', enabled: true }] }],
]) add('iframetop#' + name, 'guard', toThird, { noClick: true, lists, after: reloadFrameAndClick });
add('iframetop#allowed-click', 'guard', toThird, {
  noClick: true,
  after: async (context) => {
    await ask({ type: 'ui:bypass', tabId: context.tabId });
    await sleep(300);
    return reloadFrameAndClick(context);
  },
});
add('bankframe', 'guard', (r) => r.main === 'http://site.test/landed', { noClick: true });
// Bundled popup list, tracking parameters, redirect pages.
add('listedpopup', 'guard', (r) => noTab(r) && r.feed.includes('blocklist'));
add('listedpopup#off', 'guard', oneTab, { settings: { popupList: false } });
add('quiet#listed-typed', 'guard', (r) => r.typed === `http://${LISTED}/landed`, {
  noClick: true,
  after: async ({ session, targetId }) => {
    await send('Page.navigate', { url: `http://${LISTED}:${site.port}/landed` }, session);
    await sleep(900);
    return { typed: strip((await targets()).find((t) => t.targetId === targetId).url) };
  },
});
add('tracking', 'guard', (r) => r.main === 'http://other.test/landed?id=2');
add('tracking#off', 'guard', (r) => r.main.includes('utm_source=a'), { settings: { stripTracking: false } });
add('skip', 'guard', (r) => r.main === 'http://third.test/landed' && !r.requested.includes('other.test/redirect'), { seeRequests: true });
add('share', 'guard', (r) => r.main.startsWith('http://other.test/intent/share'));
// Clipboard. The title becomes "copied" when the page's own handler gets to run.
for (const page of ['cliphidden', 'clipfake', 'clipunseen', 'clipapi']) {
  add(page, 'guard', (r) => r.feed.includes('clipboard') && r.title !== 'copied');
}
for (const page of ['clipshown', 'clipplain']) add(page, 'guard', (r) => !r.feed.includes('clipboard') && r.title === 'copied');
// Traps.
add('backtrap', 'guard', (r) => Number(r.title) <= 2 && r.feed.includes('history-trap'), { noClick: true });
add('spa', 'guard', (r) => r.title === '/spa/next' && !r.feed.includes('history-trap'));
add('notify', 'guard', (r) => r.title === 'answer:default' && r.feed.includes('notification'), { noClick: true });
add('fullpage', 'guard', (r) => r.title === 'normal' && r.feed.includes('fullscreen'));
add('fullbutton', 'guard', (r) => r.title === 'full' && !r.feed.includes('fullscreen'));
add('dialogs', 'guard', (r) => r.dialogs === 3 && r.title === 'done', { answerDialogs: true });
add('drop', 'guard', (r) => r.feed.includes('download'));
add('autodrop', 'guard', (r) => r.feed.includes('download'), { noClick: true });
add('exportfile', 'guard', (r) => !r.feed.includes('download'));
// Lockdown cancels every download, however it starts. "Allow next click" lets one through.
const saved = async () => ({ saved: await takeDownloads() });
const noFile = (r) => r.saved === 0 && r.feed.includes('download');
const oneFile = (r) => r.saved === 1;
for (const page of ['dllink', 'dlscript', 'dlattr', 'dlblob', 'dlframe']) {
  add(page, 'lock', noFile, { after: saved });
  add(page, 'guard', oneFile, { after: saved });
}
for (const page of ['dllink', 'dlscript', 'dlattr']) add(page + '#allowed', 'lock', oneFile, { bypass: true, after: saved });
add('dllink#allowed-once', 'lock', oneFile, { bypass: true, clicks: 2, after: saved });
add('dllink#switched-off', 'lock', oneFile, { settings: { lockDownloads: false }, after: saved });
add('dllink#tab-lock', 'guard', (r) => r.saved === 0 && r.blocked, {
  noClick: true,
  after: async ({ session, tabId }) => {
    await ask({ type: 'ui:lock', on: true, tabId });
    await sleep(300);
    await click(session);
    await sleep(900);
    const blocked = (await ask({ type: 'ui:state', tabId })).feed.some((e) => e.method === 'download');
    return { blocked, ...(await saved()) };
  },
});
// A locked tab elsewhere does not stop downloads from a tab that is not locked.
add('dllink#other-tab-locked', 'guard', oneFile, {
  noClick: true,
  after: async ({ session }) => {
    const { targetId } = await send('Target.createTarget', { url: u('other', '/landed') });
    await sleep(900);
    const otherId = await evaluate(control, `chrome.tabs.query({url:'http://other.test/*'}).then(t=>t.at(-1).id)`);
    await ask({ type: 'ui:lock', on: true, tabId: otherId });
    await send('Page.bringToFront', {}, session);
    await click(session);
    await sleep(900);
    await send('Target.closeTarget', { targetId });
    return saved();
  },
});
// A link straight to a file, handed to the browser by another app: a fresh tab with no page behind it.
const fromOutside = async () => {
  await takeDownloads();
  const { targetId } = await send('Target.createTarget', { url: u('ad', '/file') });
  await sleep(2000);
  const notice = (await targets()).find((t) => t.type === 'page' && t.url.includes('/ui/blocked/download.html'));
  const first = await takeDownloads();
  let second = 0;
  if (notice) {
    const session = await attach(notice.targetId);
    await sleep(500);
    await evaluate(session, "document.getElementById('get').click()");
    await sleep(1200);
    second = await takeDownloads();
    await send('Target.closeTarget', { targetId: notice.targetId }).catch(() => {});
  }
  await send('Target.closeTarget', { targetId }).catch(() => {});
  return { shown: !!notice, first, second };
};
const askedFirst = (r) => r.shown && r.first === 0 && r.second === 1;
add('dllink#outside-strict', 'lock', askedFirst, { noClick: true, after: fromOutside });
add('dllink#outside-locked-site', 'guard', askedFirst, { noClick: true, lists: { locked: [{ domain: 'ad.test', domainLock: false }] }, after: fromOutside });
add('dllink#outside-guard', 'guard', (r) => !r.shown && r.first === 1, { noClick: true, after: fromOutside });
// Nor is a link from another app a popup of the locked tab in front, though the browser names it opener.
add('dllink#outside-page', 'lock', (r) => r.open, {
  noClick: true,
  after: async () => {
    const { targetId } = await send('Target.createTarget', { url: u('other', '/landed') });
    await sleep(1500);
    const open = (await targets()).some((t) => t.targetId === targetId && strip(t.url) === 'http://other.test/landed');
    await send('Target.closeTarget', { targetId }).catch(() => {});
    return { open };
  },
});

// Floating adverts are taken off the page; a site's own widgets stay.
const shownIds = (ids) => async ({ session }) => ({
  shown: await evaluate(session, `${JSON.stringify(ids)}.filter((id) => document.getElementById(id)?.getClientRects().length)`),
});
for (const mode of ['guard', 'lock']) {
  add('floatad', mode, (r) => r.shown.length === 0 && r.feed.includes('advert'), { noClick: true, after: shownIds(['bubble', 'trap']) });
  add('widget', mode, (r) => r.shown.length === 2 && !r.feed.includes('advert'), { noClick: true, after: shownIds(['chat', 'help']) });
}
add('floatad#switched-off', 'guard', (r) => r.shown.length === 2, { noClick: true, settings: { blockOverlays: false }, after: shownIds(['bubble', 'trap']) });

// Feed grouping and the element picker.
add('open#grouped', 'lock', (r) => r.times === 2, {
  clicks: 2,
  after: async ({ tabId }) => ({ times: (await ask({ type: 'ui:state', tabId })).feed[0]?.count }),
});
add('picky', 'guard', (r) => r.picked === 'none' && r.again === 'none' && r.saved === '#promo' && r.cancelled === 'block'
  && r.on === true && r.off === false && r.listed === 'promo' && r.unhidden === 'block' && r.left === 0, {
  noClick: true,
  after: async ({ session, tabId }) => {
    const shown = () => evaluate(session, "getComputedStyle(document.getElementById('promo')).display");
    await ask({ type: 'ui:pick', tabId });
    await sleep(300);
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, session);
    await click(session);
    await sleep(300);
    const cancelled = await shown();
    // The popup's button turns picking on, then off again.
    const on = (await ask({ type: 'ui:pick', tabId })).picking;
    const off = (await ask({ type: 'ui:pick', tabId })).picking;
    await ask({ type: 'ui:pick', tabId });
    await sleep(300);
    await click(session);
    await sleep(700);
    const picked = await shown();
    const saved = await evaluate(control, "chrome.storage.local.get('lists').then(d=>d.lists.hidden[0]?.selector)");
    await send('Page.reload', {}, session);
    await sleep(1200);
    const again = await shown();
    const [entry] = (await ask({ type: 'ui:state', tabId })).hidden;
    const left = (await ask({ type: 'ui:unhide', tabId, selector: entry.selector })).hidden.length;
    await sleep(500);
    return { cancelled, on, off, picked, saved, again, listed: entry.label, left, unhidden: await shown() };
  },
});

// Export through the options page's own button, then import that file back through its file input.
async function backup() {
  const downloads = path.join(workDir, 'downloads');
  fs.mkdirSync(downloads, { recursive: true });
  const store = (value) => evaluate(control, `chrome.storage.local.set(${JSON.stringify(value)})`);
  const read = () => evaluate(control, "chrome.storage.local.get(['settings','lists']).then(d=>[d.settings.panicSeconds,d.settings.strictPopups,d.lists.blocked.join()].join('|'))");
  await store({ settings: { panicSeconds: 7, strictPopups: true }, lists: { blocked: ['bad.test'] } });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${extId}/ui/options/options.html#backup` });
  await sleep(900);
  const session = await attach(targetId);
  await evaluate(session, "document.getElementById('export').click()");
  const file = path.join(downloads, 'tablock-shield-profile.json');
  for (let i = 0; i < 40 && !fs.existsSync(file); i++) await sleep(100);
  const profileData = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  report(profileData?.app === 'tablock-shield' && profileData.settings.panicSeconds === 7, 'export downloads the profile', JSON.stringify(profileData)?.slice(0, 200));

  const choose = async (chosen) => {
    const { root } = await send('DOM.getDocument', {}, session);
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' }, session);
    await send('DOM.setFileInputFiles', { files: [chosen], nodeId }, session);
    await sleep(900);
    return evaluate(session, "document.getElementById('toast').textContent");
  };
  await store({ settings: { panicSeconds: 5, strictPopups: false }, lists: {} });
  await sleep(300);
  const said = profileData ? await choose(file) : '';
  const restored = await read();
  report(restored === '7|true|bad.test', 'import restores it', `${restored} (${said})`);
  const junk = path.join(downloads, 'junk.json');
  fs.writeFileSync(junk, '{"app":"something-else"}');
  const refusal = await choose(junk);
  report(refusal.startsWith('Import failed') && (await read()) === restored, 'import refuses a foreign file', refusal);
  await send('Target.closeTarget', { targetId });
}

// The popup and settings pages, driven through their own buttons. Any script error fails.
async function screens() {
  const errorsFrom = () => events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description);
  const store = (value) => evaluate(control, `chrome.storage.local.set(${JSON.stringify(value)})`);
  const stored = (key) => evaluate(control, `chrome.storage.local.get('${key}').then(d=>d.${key})`);
  const now = Date.now();
  const history = Array.from({ length: 60 }, (_, i) => ({ id: 'h' + i, url: `https://ads.test/${i}`, method: i % 2 ? 'window.open' : 'redirect', site: i % 3 ? 'one.test' : 'two.test', time: now - i * 60000 }));
  await store({ settings: {}, lists: {}, history });
  events = [];

  const open = async (url) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const session = await attach(targetId);
    await send('Page.navigate', { url }, session);
    await sleep(1100);
    const page = (code) => evaluate(session, `(async () => { const $ = (s) => document.querySelector(s); const wait = () => new Promise((r) => setTimeout(r, 500));
      const button = (text, root = document) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(text)); ${code} })()`);
    return { page, session, targetId };
  };
  const extensionPage = (path) => `chrome-extension://${extId}/ui/${path}`;

  // A tab with something blocked on it, for the popup to describe.
  const web = await open(u('site', '/open'));
  await send('Page.bringToFront', {}, web.session);
  await click(web.session);
  await sleep(900);
  const tabId = await evaluate(control, `chrome.tabs.query({url:'http://site.test/*'}).then(t=>t.at(-1)?.id)`);

  const popup = await open(extensionPage('popup/popup.html?tab=' + tabId));
  const mode = () => ask({ type: 'ui:state', tabId }).then((s) => `${s.mode}/${s.reason}`);
  const press = async (code) => { await popup.page(code + '; await wait();'); await send('Page.bringToFront', {}, popup.session); };
  report(await popup.page(`return $('[data-mode=watch]').getAttribute('aria-pressed') === 'true' && $('.feed li') !== null`), 'popup shows Guard and the blocked item', '');
  await press(`$('[data-mode=off]').click()`);
  report((await mode()) === 'off/allowed', 'popup Off pauses the site', await mode());
  await press(`$('[data-mode=watch]').click()`);
  report((await mode()).startsWith('watch/'), 'popup Guard resumes it', await mode());
  await press(`$('[data-mode=lock]').click()`);
  report((await mode()) === 'lock/tab', 'popup Lockdown locks the tab', await mode());
  await press(`$('[data-scope=site]').click()`);
  report((await stored('lists')).locked[0]?.domain === 'site.test', 'popup "Always on this site" saves it', JSON.stringify((await stored('lists')).locked));
  await press(`$('.lock-opts .switch').click()`);
  report((await stored('lists')).locked[0]?.domainLock === true, 'popup redirect switch sets domain lock', JSON.stringify((await stored('lists')).locked));
  await press(`$('[data-mode=watch]').click()`);
  report((await mode()) === 'watch/unlocked', 'popup Guard unlocks an always-locked site for this tab', await mode());
  await press(`$('.feed .more').click(); button('Always block', $('.menu')).click()`);
  report((await stored('lists')).blocked.length === 1, 'popup menu "Always block" saves it', JSON.stringify((await stored('lists')).blocked));
  await press(`$('.pop-head [aria-label^="Turn TabLock off"]').click()`);
  report((await stored('settings')).enabled === false && await popup.page(`return $('[data-mode=lock]').disabled && !!button('Turn on')`), 'popup power button turns everything off', '');
  await press(`button('Turn on').click()`);
  report((await stored('settings')).enabled === true, 'popup "Turn on" brings it back', '');
  await send('Target.closeTarget', { targetId: popup.targetId });
  await send('Target.closeTarget', { targetId: web.targetId });

  await store({ settings: {}, lists: {}, history });
  const app = await open(extensionPage('options/options.html#activity'));
  const range = () => app.page(`return $('.pager .range').textContent`);
  report((await range()) === '1–25 of 60 entries', 'activity is paged', await range());
  await app.page(`$('.page[aria-label="Next page"]').click()`);
  report((await range()) === '26–50 of 60 entries', 'activity goes to the next page', await range());
  await app.page(`const i = $('input[type=search]'); i.value = 'two.test'; i.dispatchEvent(new Event('input'))`);
  report((await range()) === '20 entries', 'activity search filters from page 1', await range());

  await app.page(`location.hash = 'sites'; await wait(); const i = $('[aria-label="Site to add"]'); i.value = 'https://www.example.com/x'; i.form.requestSubmit(); await wait();`);
  report((await stored('lists')).locked[0]?.domain === 'example.com', 'sites page adds a rule', JSON.stringify((await stored('lists')).locked));
  await app.page(`const s = $('tbody select'); s.value = 'blocked'; s.dispatchEvent(new Event('change')); await wait();`);
  let lists = await stored('lists');
  report(lists.locked.length === 0 && lists.blocked[0] === 'example.com', 'changing the rule moves the site', JSON.stringify([lists.locked, lists.blocked]));
  await app.page(`$('tbody [aria-label^=Remove]').click(); await wait();`);
  report((await stored('lists')).blocked.length === 0, 'sites page removes a rule', '');
  await app.page(`button('Undo').click(); await wait();`);
  report((await stored('lists')).blocked[0] === 'example.com', 'Undo restores it', '');

  await app.page(`location.hash = 'protection'; await wait(); $('[aria-label="Guard the clipboard"]').click(); document.querySelectorAll('.level')[1].click(); await wait();`);
  const saved = await stored('settings');
  report(saved.clipboardGuard === false && saved.lockEverything === true, 'protection switches and level are saved', JSON.stringify(saved));
  await app.page(`location.hash = 'settings'; await wait(); button('Light').click(); await wait();`);
  report((await stored('settings')).theme === 'light' && await app.page(`return document.documentElement.dataset.theme`) === 'light', 'theme applies at once', '');
  await app.page(`button('Reset').click(); await wait(); button('Clear everything').click(); await wait();`);
  report((await stored('history')).length === 0, 'reset clears history after confirming', '');
  await app.page(`location.hash = 'dashboard'; await wait();`);
  report(await app.page(`return $('.week') !== null && $('h1').textContent`) === 'Dashboard', 'dashboard renders', '');
  await app.page(`location.hash = 'backup'; await wait();`);
  report(await app.page(`return $('h1').textContent`) === 'Settings', 'old links still open a page', '');
  await send('Target.closeTarget', { targetId: app.targetId });

  const welcome = await open(extensionPage('options/options.html#welcome'));
  await welcome.page(`document.querySelectorAll('.level')[0].click(); setTimeout(() => button('Start browsing').click(), 50);`);
  await sleep(900);
  report((await stored('settings')).lockEverything === false && !(await targets()).some((t) => t.targetId === welcome.targetId), 'welcome saves the choice and closes', '');

  const icons = await evaluate(control, `Promise.all(['', 'lock-', 'off-'].map((p) => fetch('/icons/' + p + '32.png').then((r) => r.ok)))`);
  report(icons.every(Boolean), 'toolbar icons for every mode exist', JSON.stringify(icons));
  report(errorsFrom().length === 0, 'no script errors on any screen', JSON.stringify(errorsFrom()));
  await store({ settings: {}, lists: {} });
}

// "Check a link" and "New locked tab", driven through the popup's own buttons.
async function linkcheck() {
  await evaluate(control, 'chrome.storage.local.set({settings:{},lists:{}})');
  await takeDownloads();
  const before = new Set((await targets()).map((t) => t.targetId));
  const pages = async () => (await targets()).filter((t) => t.type === 'page' && !before.has(t.targetId));
  const show = async (url) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const session = await attach(targetId);
    await send('Page.navigate', { url }, session);
    await sleep(1100);
    return { targetId, session };
  };
  const web = await show(u('site', '/quiet'));
  const hostTab = await evaluate(control, `chrome.tabs.query({url:'http://site.test/*'}).then(t=>t.at(-1)?.id)`);
  const popupUrl = (tabId) => `chrome-extension://${extId}/ui/popup/popup.html?tab=${tabId}`;
  const popup = await show(popupUrl(hostTab));
  const type = (text) => evaluate(popup.session, `(async () => {
    const input = document.querySelector('.checker input');
    input.value = ${JSON.stringify(text)};
    input.form.requestSubmit();
    await new Promise((r) => setTimeout(r, 500));
    return document.querySelector('.checker .verdict').textContent;
  })()`);
  const press = (label) => evaluate(popup.session, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`);
  const findTab = async (address) => (await evaluate(control, 'chrome.tabs.query({})')).find((t) => strip(t.url || t.pendingUrl || '') === address);
  const texts = (state) => state.check?.findings.map((f) => f.text).join(' | ') ?? '';

  const nonsense = await type('not a link');
  report(nonsense === 'That is not a web link.', 'link check refuses what is not a link', nonsense);
  const fake = await type('https://amaz0n.com/offer');
  report(fake.startsWith('Dangerous') && fake.includes('spelled to look like amazon') && fake.includes('Open anyway'), 'link check calls a look-alike dangerous before opening it', fake);

  const said = await type(u('site', '/phish'));
  report(said.startsWith('Warning signs') && said.includes('Open in locked tab'), 'link check reports on the address alone', said);
  await press('Open in locked tab');
  await sleep(4000);
  const phish = await findTab('http://site.test/phish');
  const phishPage = (await pages()).find((t) => strip(t.url) === 'http://site.test/phish');
  const onPage = phishPage ? await evaluate(await attach(phishPage.targetId), "!!document.querySelector('[data-tablock-ui]')") : false;
  await sleep(300);
  const state = await ask({ type: 'ui:state', tabId: phish?.id });
  report(state.mode === 'lock' && state.reason === 'tab', 'the checked link opens in a locked tab', `${state.mode}/${state.reason}`);
  report(/password/.test(texts(state)) && /new tabs/.test(texts(state)) && /another page/.test(texts(state)), 'the report says what the page asked for and tried', texts(state));
  report((await pages()).every((t) => !strip(t.url).includes('other.test')), 'the checked page got nowhere', JSON.stringify((await pages()).map((t) => strip(t.url))));
  report(onPage, 'the verdict is shown on the page', '');
  const onTab = await show(popupUrl(phish?.id));
  const card = await evaluate(onTab.session, "document.querySelector('.checked').hidden ? '' : document.querySelector('.checked').textContent");
  report(card.includes('Link check') && card.includes('password'), 'the popup on that tab shows the report', card);

  await ask({ type: 'ui:check-open', url: u('site', '/302') });
  await sleep(2500);
  const moved = await ask({ type: 'ui:state', tabId: (await findTab('http://other.test/landed'))?.id });
  report(/ended up on other\.test/.test(texts(moved)), 'the report says where a link really led', texts(moved));

  await takeDownloads();
  await ask({ type: 'ui:check-open', url: u('ad', '/file') });
  await sleep(3000);
  const notice = (await pages()).find((t) => t.url.includes('/ui/blocked/download.html'));
  const fileTab = notice && (await evaluate(control, 'chrome.tabs.query({})')).find((t) => t.url === notice.url);
  const file = await ask({ type: 'ui:state', tabId: fileTab?.id });
  report(!!notice && (await takeDownloads()) === 0 && /download a file/.test(texts(file)), 'a checked link to a file saves nothing and says so', texts(file));

  const known = new Set((await evaluate(control, 'chrome.tabs.query({})')).map((t) => t.id));
  const seen = new Set((await targets()).map((t) => t.targetId));
  await send('Page.bringToFront', {}, popup.session);
  await press('New locked tab');
  await sleep(1200);
  const fresh = (await evaluate(control, 'chrome.tabs.query({})')).find((t) => !known.has(t.id));
  const blank = await ask({ type: 'ui:state', tabId: fresh?.id });
  report(blank.mode === 'lock' && blank.reason === 'tab', 'the new tab starts locked', `${blank.mode}/${blank.reason}`);
  const target = (await targets()).find((t) => t.type === 'page' && !seen.has(t.targetId));
  const session = await attach(target.targetId);
  await send('Page.enable', {}, session);
  await send('Page.navigate', { url: u('site', '/open') }, session);
  await sleep(1200);
  await send('Page.bringToFront', {}, session);
  const count = (await pages()).length;
  await click(session);
  await sleep(900);
  const used = await ask({ type: 'ui:state', tabId: fresh?.id });
  report(used.mode === 'lock' && used.reason === 'tab' && (await pages()).length === count, 'it stays locked on the site opened in it', `${used.mode}/${used.reason}`);

  for (const t of await pages()) await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  await takeDownloads();
}

// Key presses go to a web page, as a user's would.
async function shortcuts() {
  // Brave writes the modifiers the other way round.
  const assigned = await evaluate(control, "chrome.commands.getAll().then(l=>l.map(c=>c.shortcut.split('+').sort().join('+')).filter(Boolean).sort().join())");
  report(assigned === 'Alt+L+Shift,Alt+Shift+U,Alt+Shift+Y', 'the three shortcuts are assigned', assigned);
  await evaluate(control, 'chrome.storage.local.set({settings:{},lists:{}})');
  const { targetId } = await send('Target.createTarget', { url: u('site', '/quiet') });
  await sleep(1000);
  const session = await attach(targetId);
  await send('Page.bringToFront', {}, session);
  await click(session, 400, 300);
  const tabId = await evaluate(control, `chrome.tabs.query({url:'http://site.test/*'}).then(t=>t.at(-1)?.id)`);
  const press = async (letter) => {
    const key = { modifiers: 9, key: letter, code: 'Key' + letter, windowsVirtualKeyCode: letter.charCodeAt(0), nativeVirtualKeyCode: letter.charCodeAt(0) };
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, ...key }, session);
    await sleep(700);
    return ask({ type: 'ui:state', tabId });
  };
  const locked = await press('L');
  const unlocked = await press('L');
  const bypass = await press('Y');
  const xray = await press('U');
  await press('U');
  const works = locked.reason === 'tab' && unlocked.mode === 'watch' && !!bypass.bypass && xray.xray === true;
  // Headless browsers have no accelerator handling, so there a silent shortcut proves nothing.
  if (!works && !process.env.HEADED) console.log('skip shortcuts fire (needs HEADED=1)');
  else report(works, 'Alt+Shift+L, Y and U do their jobs', JSON.stringify([locked.reason, unlocked.mode, bypass.bypass, xray.xray]));
  await send('Target.closeTarget', { targetId });
}

// Tricks found on a public popup-blocker test page: open() borrowed from javascript: frames.
for (const page of ['jsframe', 'jsframehtml']) for (const mode of ['lock', 'guard']) add(page, mode, noTab);
add('writtenframe', 'lock', noTab);
add('writtenframe', 'guard', nothingLeft);
// Real links keep working in Guard, wherever they are.
add('svglink', 'guard', oneTab);
add('svglink', 'lock', noTab);
add('sandboxlink', 'guard', oneTab);
// A popup the page layer never saw is closed by the tab layer, and says so.
add('declshadow', 'guard', (r) => r.left.length === 0 && r.feed.includes('tab-kill'));

// ---------- run ----------
let failed = 0;
const report = (ok, label, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ' ' + detail}`);
};

await launch();
try {
  await openControl();
  console.log('browser:', (await send('Browser.getVersion')).product);
  if (!only) report(firstRunPages.some((url) => url.endsWith('options.html#welcome')), 'first run offers a protection level', JSON.stringify(firstRunPages));
  for (const c of cases) {
    if (only && !only.includes(c.name)) continue;
    const label = `${c.name} [${c.mode}]`;
    try {
      const result = await run(c);
      report(c.expect(result), label, JSON.stringify(result));
      if (process.env.VERBOSE) console.log('     ', JSON.stringify(result));
    } catch (e) {
      report(false, label, e.message);
    }
  }
  if (!only || only.includes('backup')) await backup().catch((e) => report(false, 'import/export', e.message));
  if (!only || only.includes('screens')) await screens().catch((e) => report(false, 'screens', e.message));
  if (!only || only.includes('linkcheck')) await linkcheck().catch((e) => report(false, 'link check', e.message));
  if (!only || only.includes('shortcuts')) await shortcuts().catch((e) => report(false, 'shortcuts', e.message));
  if (!only || only.includes('restart')) {
    const { targetId } = await send('Target.createTarget', { url: 'chrome://extensions' });
    await sleep(1200);
    const extensionsPage = await attach(targetId);
    // As in the install steps: without Developer mode, Edge disables unpacked extensions on restart.
    await evaluate(extensionsPage, 'chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })').catch(() => {});
    const problems = await evaluate(extensionsPage, `chrome.developerPrivate.getExtensionsInfo({includeDisabled:true,includeTerminated:true}).then(l=>l.filter(e=>e.name.startsWith('TabLock')).flatMap(e=>[...e.installWarnings,...e.manifestErrors.map(m=>m.message),...e.runtimeWarnings]))`).catch(() => null);
    // One manifest serves every browser: Chrome ignores the Firefox background key but says so.
    if (problems) report(problems.length === 0, 'no manifest or install warnings', JSON.stringify(problems));
    await evaluate(control, `chrome.storage.local.set({settings:{lockEverything:true,panicSeconds:9}})`);
    await sleep(500);
    await quit();
    await launch();
    await openControl();
    const saved = await evaluate(control, "chrome.storage.local.get('settings').then(d=>d.settings)");
    report(saved?.lockEverything === true && saved?.panicSeconds === 9, 'settings survive a restart', JSON.stringify(saved));
  }
} finally {
  await quit();
  site.close();
  fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
