// Runs the real extension in headless Firefox over WebDriver BiDi.
//   npm run test:firefox                  all cases
//   npm run test:firefox -- some,iframetop  only these names
// FIREFOX_PATH overrides the browser. NO_EXT=1 runs without the extension, as a control that the
// clicks really do open tabs and navigate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startSite, sleep, LISTED } from './harness.mjs';
import { makeFirefox } from '../../scripts/make-firefox.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const firefoxExe = process.env.FIREFOX_PATH || [
  'C:/Program Files/Mozilla Firefox/firefox.exe',
  '/Applications/Firefox.app/Contents/MacOS/firefox',
  '/usr/bin/firefox',
].find((p) => fs.existsSync(p));
if (!firefoxExe) throw new Error('No Firefox found. Set FIREFOX_PATH.');
const control = !!process.env.NO_EXT;
const only = process.argv[2]?.split(',');

const site = await startSite();
const { u, strip } = site;
const UUID = '11111111-2222-3333-4444-555555555555';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tablock-ff-'));
// The same files as Chrome's, with Firefox's manifest.
const source = process.env.EXT_DIR || path.join(here, '../../extension');
const extensionDir = makeFirefox(path.join(workDir, 'extension'), path.resolve(source));
const prefs = {
  // Test downloads stay in the temporary folder, never in the person's own Downloads.
  'browser.download.folderList': 2,
  'browser.download.dir': path.join(workDir, 'saved'),
  'browser.download.useDownloadDir': true,
  'browser.download.always_ask_before_handling_new_types': false,
  'network.dns.localDomains': `site.test,other.test,third.test,ad.test,${LISTED}`,
  // Clipboard and notification APIs exist only on secure origins.
  'dom.securecontext.allowlist': 'site.test',
  // Treating the test site as secure would otherwise prompt before each form posted to plain HTTP.
  'security.warn_submit_secure_to_insecure': false,
  'extensions.webextensions.uuids': JSON.stringify({ 'tablock-shield@local.extension': UUID }),
  'dom.security.https_first': false,
  'dom.security.https_only_mode': false,
  'browser.shell.checkDefaultBrowser': false,
  'datareporting.policy.dataSubmissionEnabled': false,
  'app.update.disabledForTesting': true,
};
fs.writeFileSync(path.join(workDir, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));

// Firefox 159+ only lets automation open extension pages when this variable is set.
const proc = spawn(firefoxExe, ['--headless', '--no-remote', '--remote-debugging-port', '0', '-profile', workDir, 'about:blank'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
});
let log = '';
const endpoint = await new Promise((resolve, reject) => {
  const scan = (data) => {
    log += data;
    const match = log.match(/WebDriver BiDi listening on (ws:\/\/\S+)/);
    if (match) resolve(match[1]);
  };
  proc.stdout.on('data', scan);
  proc.stderr.on('data', scan);
  setTimeout(() => reject(new Error('no BiDi endpoint: ' + log.slice(0, 500))), 30000);
});

const ws = new WebSocket(endpoint + '/session');
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
let events = [];
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); } else events.push(m);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  const timer = setTimeout(() => reject(new Error('timeout ' + method)), 10000);
  pending.set(id, (m) => { clearTimeout(timer); m.type === 'error' ? reject(new Error(method + ': ' + m.message)) : resolve(m.result); });
  ws.send(JSON.stringify({ id, method, params }));
});
const tree = async (maxDepth = 0) => (await send('browsingContext.getTree', { maxDepth })).contexts;
const evaluate = async (context, expression) => {
  const r = await send('script.evaluate', { expression: `(async()=>JSON.stringify(await (${expression})))()`, target: { context }, awaitPromise: true });
  if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
  return r.result.value === undefined ? undefined : JSON.parse(r.result.value);
};
const click = (context) => send('input.performActions', { context, actions: [{ type: 'pointer', id: 'mouse', actions: [
  { type: 'pointerMove', x: 100, y: 45 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 },
] }] });

let settingsPage;
const ask = (message) => evaluate(settingsPage, `browser.runtime.sendMessage(${JSON.stringify(message)})`);

// How many files reached the disk since the last call; removes them again.
const takeDownloads = () => evaluate(settingsPage, `browser.downloads.search({}).then(async (list) => {
  for (const d of list) {
    if (d.state === 'complete') await browser.downloads.removeFile(d.id).catch(() => {});
    else await browser.downloads.cancel(d.id).catch(() => {});
    await browser.downloads.erase({ id: d.id });
  }
  return list.filter((d) => d.state === 'complete').length;
})`);

const MODES = {
  guard: {},
  lock: { lockEverything: true },
  domain: { lockEverything: true, domainLockByDefault: true },
};

async function run({ page, mode, settings, clicks = 1, inFrame, typed, bypass, wait = 0, noClick, seeRequests, answerDialogs, files, outside, ids }) {
  if (!control) {
    await evaluate(settingsPage, `browser.storage.local.set({settings:${JSON.stringify({ ...MODES[mode], ...settings })},lists:{}})`);
    await sleep(300);
  }
  const before = new Set((await tree()).map((c) => c.context));
  const context = (await send('browsingContext.create', { type: 'tab' })).context;
  await send('browsingContext.navigate', { context, url: u('site', '/' + page), wait: 'complete' });
  await send('browsingContext.activate', { context });
  await sleep(900);
  let tabId;
  if (!control) {
    tabId = await evaluate(settingsPage, `browser.tabs.query({}).then(t=>t.filter(x=>x.url.startsWith('http://site.test')).at(-1)?.id)`);
    if (bypass) { await ask({ type: 'ui:bypass', tabId }); await sleep(300); }
    await send('browsingContext.activate', { context });
  }
  if (files && !control) await takeDownloads();
  events = [];
  site.hits.length = 0;
  let answered = 0;
  const answering = answerDialogs && setInterval(() => {
    if (events.filter((e) => e.method === 'browsingContext.userPromptOpened').length <= answered) return;
    answered++;
    send('browsingContext.handleUserPrompt', { context, accept: true }).catch(() => {});
  }, 100);
  if (typed) {
    await send('browsingContext.navigate', { context, url: u('site', typed), wait: 'none' });
  } else {
    for (let i = 0; i < clicks; i++) {
      await send('browsingContext.activate', { context });
      const target = inFrame ? (await tree(1)).find((c) => c.context === context).children[0].context : context;
      if (page !== 'meta' && !noClick) await click(target);
      await sleep(700);
    }
  }
  await sleep((page === 'meta' ? 2800 : 1600) + wait);
  clearInterval(answering);
  const now = await tree();
  const result = {
    created: events.filter((e) => e.method === 'browsingContext.contextCreated' && !e.params.parent).length,
    left: now.filter((c) => !before.has(c.context) && c.context !== context).map((c) => strip(c.url)),
    main: strip(now.find((c) => c.context === context)?.url ?? '(closed)').replace(UUID, 'EXT'),
  };
  if (seeRequests) result.requested = [...site.hits];
  if (ids) result.visible = await evaluate(context, `${JSON.stringify(ids)}.filter((id) => document.getElementById(id)?.getClientRects().length)`);
  if (answerDialogs) result.dialogs = answered;
  if (outside && !control) {
    // A link straight to a file, as another app hands it over: a fresh tab with no page behind it.
    await takeDownloads();
    const fresh = (await send('browsingContext.create', { type: 'tab' })).context;
    await send('browsingContext.navigate', { context: fresh, url: u('ad', '/file'), wait: 'none' }).catch(() => {});
    await sleep(2500);
    const notice = (await tree()).find((c) => c.url.includes('/ui/blocked/download.html'));
    result.shown = !!notice;
    result.first = await takeDownloads();
    result.second = 0;
    if (notice) {
      await evaluate(notice.context, "document.getElementById('get').click()");
      await sleep(1500);
      result.second = await takeDownloads();
    }
  }
  if (files && !control) result.saved = await takeDownloads();
  result.title = await evaluate(context, 'document.title').catch(() => '');
  if (!control) {
    const state = await ask({ type: 'ui:state', tabId });
    result.mode = state?.mode;
    result.feed = state?.feed.map((f) => f.method) ?? [];
  }
  for (const c of await tree()) if (!before.has(c.context)) await send('browsingContext.close', { context: c.context }).catch(() => {});
  return result;
}

const noTab = (r) => r.created === 0 && r.left.length === 0;
const nothingLeft = (r) => r.left.length === 0;
const oneTab = (r) => r.left.length === 1;
const stays = (r) => r.main.startsWith('http://site.test/') && !r.main.includes('/landed');
const followed = (r) => r.main.startsWith('http://other.test/landed');
const blockedOrStays = (r) => stays(r) || r.main.startsWith('moz-extension://EXT/ui/blocked/');

const cases = [];
const add = (name, mode, expect, extra = {}) => cases.push({ name, mode, expect, page: name.split('#')[0], ...extra });

for (const page of ['open', 'blank', 'synth', 'form', 'aboutblank', 'overlaylink', 'overlaydiv', 'frameopen', 'contentdoc']) add(page, 'lock', noTab);
for (const page of ['shadow', 'shadowform']) add(page, 'lock', noTab);
add('iframeopen', 'lock', noTab, { inFrame: true });
for (const page of ['open', 'synth', 'form', 'overlaylink']) add(page, 'guard', noTab);
for (const page of ['overlaydiv', 'aboutblank', 'samehop']) add(page, 'guard', nothingLeft);
for (const page of ['blank', 'samesite', 'shadow', 'shadowform', 'printwindow']) add(page, 'guard', oneTab);
for (const page of ['reflect', 'some', 'prevent', 'proxytrap', 'iterator', 'spoofpolicy', 'docopen', 'noncancel', 'inherited', 'indexed']) {
  add(page, 'lock', noTab);
  add(page, 'guard', nothingLeft);
}
add('tostring', 'guard', (r) => r.left.every((url) => url.startsWith('http://site.test')));
add('opener', 'guard', (r) => noTab(r) && stays(r));
for (const page of ['href', 'assign', 'meta']) for (const mode of ['lock', 'domain']) add(page, mode, stays);
add('server', 'lock', stays);
add('server', 'domain', blockedOrStays);
add('iframetop', 'lock', stays, { inFrame: true });
add('iframetop', 'domain', blockedOrStays, { inFrame: true });
add('samelink', 'domain', (r) => r.main === 'http://site.test/landed');
add('extlink', 'lock', followed);
add('extredirect', 'lock', followed);
add('extform', 'lock', followed);
add('quiet#typed-redirect', 'lock', followed, { typed: '/302' });
add('quiet#typed-redirect-domain', 'domain', followed, { typed: '/302' });
add('two#panic', 'guard', nothingLeft, { clicks: 2 });
add('twosame#panic', 'guard', (r) => nothingLeft(r) && r.mode === 'lock', { clicks: 2 });
add('two#bypass-oneclick', 'lock', (r) => r.left.length === 1 && r.mode === 'lock', { clicks: 2, bypass: true });

// Guard mode: scripts and frames may not take the tab to another site.
for (const page of ['href', 'assign', 'listedscript']) add(page, 'guard', stays);
add('iframetop', 'guard', stays, { inFrame: true });
add('late', 'guard', stays, { noClick: true, wait: 5000 });
add('auto#typed', 'guard', followed, { typed: '/auto' });
add('tracked', 'guard', followed);
add('postpay', 'guard', followed);
add('href#off', 'guard', followed, { settings: { guardRedirects: false } });
// A tab caught once gets no more script windows, so the next attempt does not flash.
add('aboutblank#repeat', 'guard', (r) => r.created === 1 && r.left.length === 0, { clicks: 2, settings: { panicShield: false } });
for (const page of ['aboutblank', 'samehop', 'samesite']) add(page + '#strict', 'guard', noTab, { settings: { strictPopups: true } });
// Bundled popup list, tracking parameters, redirect pages.
add('listedpopup', 'guard', (r) => noTab(r) && r.feed.includes('blocklist'));
add('listedpopup#off', 'guard', oneTab, { settings: { popupList: false } });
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
const noFile = (r) => r.saved === 0 && r.feed.includes('download');
const oneFile = (r) => r.saved === 1;
for (const page of ['dllink', 'dlscript', 'dlattr', 'dlblob', 'dlframe']) {
  const extra = { files: true, inFrame: page === 'dlframe' };
  add(page, 'lock', noFile, extra);
  add(page, 'guard', oneFile, extra);
}
for (const page of ['dllink', 'dlscript', 'dlattr']) add(page + '#allowed', 'lock', oneFile, { files: true, bypass: true });
add('dllink#allowed-once', 'lock', oneFile, { files: true, bypass: true, clicks: 2 });
// A file link from outside the browser: asked about where locked, saved as usual otherwise.
add('dllink#outside-strict', 'lock', (r) => r.shown && r.first === 0 && r.second === 1, { noClick: true, outside: true });
add('dllink#outside-guard', 'guard', (r) => !r.shown && r.first === 1, { noClick: true, outside: true });
// Floating adverts are taken off the page; a site's own widgets stay.
for (const mode of ['guard', 'lock']) {
  add('floatad', mode, (r) => r.visible.length === 0 && r.feed.includes('advert'), { noClick: true, ids: ['bubble', 'trap'] });
  add('widget', mode, (r) => r.visible.length === 2 && !r.feed.includes('advert'), { noClick: true, ids: ['chat', 'help'] });
}
// open() borrowed from javascript: frames, and links the page layer must recognise or cannot see.
for (const page of ['jsframe', 'jsframehtml']) for (const mode of ['lock', 'guard']) add(page, mode, noTab);
add('writtenframe', 'lock', noTab);
add('writtenframe', 'guard', nothingLeft);
add('svglink', 'guard', oneTab);
add('svglink', 'lock', noTab);
add('sandboxlink', 'guard', oneTab);
add('declshadow', 'guard', (r) => r.left.length === 0 && r.feed.includes('tab-kill'));

// "Check a link" and "New locked tab", asked for the way the popup asks.
async function linkcheck() {
  const say = (ok, name, detail) => {
    if (!ok) failed++;
    console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail);
  };
  const before = new Set((await tree()).map((c) => c.context));
  const tabs = () => evaluate(settingsPage, 'browser.tabs.query({})');
  const find = async (part) => (await tabs()).find((t) => t.url.includes(part));
  try {
    await evaluate(settingsPage, 'browser.storage.local.set({settings:{},lists:{}})');
    await takeDownloads();
    await ask({ type: 'ui:check-open', url: u('site', '/phish') });
    await sleep(3500);
    const state = await ask({ type: 'ui:state', tabId: (await find('site.test'))?.id });
    const said = state.check?.findings.map((f) => f.text).join(' | ') ?? '';
    say(state.mode === 'lock' && /password/.test(said) && /new tabs/.test(said) && /another page/.test(said),
      'a checked link opens locked and is reported on', `${state.mode} ${said}`);
    say(!(await find('other.test')), 'the checked page got nowhere', JSON.stringify((await tabs()).map((t) => t.url)));

    const known = new Set((await tabs()).map((t) => t.id));
    await ask({ type: 'ui:locked-tab' });
    await sleep(1200);
    const fresh = (await tabs()).find((t) => !known.has(t.id));
    const blank = await ask({ type: 'ui:state', tabId: fresh?.id });
    say(blank.mode === 'lock' && blank.reason === 'tab', 'the new tab starts locked', `${blank.mode}/${blank.reason}`);
  } catch (e) {
    say(false, 'link check', e.message);
  }
  for (const c of await tree()) if (!before.has(c.context)) await send('browsingContext.close', { context: c.context }).catch(() => {});
}

let failed = 0;
try {
  const session = await send('session.new', { capabilities: { alwaysMatch: { unhandledPromptBehavior: { default: 'ignore' } } } });
  console.log('Firefox', session.capabilities.browserVersion, control ? '(control: no extension)' : '');
  await send('session.subscribe', { events: ['browsingContext.contextCreated', 'browsingContext.userPromptOpened'] });
  if (!control) {
    await send('webExtension.install', { extensionData: { type: 'path', path: extensionDir } });
    await sleep(1500);
    settingsPage = (await send('browsingContext.create', { type: 'tab' })).context;
    // Extension pages do not report load events over BiDi, so poll until the API is there.
    await send('browsingContext.navigate', { context: settingsPage, url: `moz-extension://${UUID}/ui/options/options.html`, wait: 'none' });
    let ready = false;
    for (let i = 0; i < 40 && !ready; i++) {
      await sleep(250);
      ready = await evaluate(settingsPage, "!!globalThis.browser?.storage && document.readyState === 'complete'").catch(() => false);
    }
    if (!ready) throw new Error('the extension settings page did not load');
  }
  for (const c of cases) {
    if (only && !only.includes(c.name)) continue;
    const label = `${c.name} [${c.mode}]`;
    try {
      const result = await run(c);
      if (control) console.log('     ', label, JSON.stringify(result));
      else if (c.expect(result)) console.log('ok  ', label);
      else { failed++; console.log('FAIL', label, JSON.stringify(result)); }
    } catch (e) {
      failed++;
      console.log('FAIL', label, e.message);
    }
  }
  if (!control && (!only || only.includes('linkcheck'))) await linkcheck();
  await send('browser.close').catch(() => {});
} finally {
  await sleep(800);
  proc.kill();
  site.close();
  fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
