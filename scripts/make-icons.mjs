// Renders the "Locked tab" icon to extension/icons with a headless Edge or Chrome, no dependencies.
//   node scripts/make-icons.mjs          BROWSER_PATH picks the browser
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../extension/icons/', import.meta.url));
const browser = process.env.BROWSER_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find((p) => fs.existsSync(p));
if (!browser) throw new Error('No Chromium browser found. Set BROWSER_PATH.');

// One colour pair per mode; the toolbar icon follows the tab's mode.
const MODES = { '': ['#7d6cff', '#4a34d4'], 'lock-': ['#ff5a74', '#c20f38'], 'off-': ['#9294a1', '#5a5c69'] };

// A browser tab sitting on the toolbar strip.
const tab = (side, top) =>
  `<path d="M.4 104H${side - 20}C${side - 8} 104 ${side} 96 ${side} 84V${top + 20}C${side} ${top + 9} ${side + 9} ${top} ${side + 20} ${top}` +
  `H${108 - side}C${119 - side} ${top} ${128 - side} ${top + 9} ${128 - side} ${top + 20}V84C${128 - side} 96 ${136 - side} 104 ${148 - side} 104` +
  'H127.6A29 29 0 0 1 99 128H29A29 29 0 0 1 .4 104Z" fill="#fff"/>';

// `small` is the bolder cut for 16 and 32 px.
function art(colour, small) {
  const [x1, x2, top, bottom, width] = small ? [48, 80, 32, 64, 12] : [50, 78, 38, 62, 8];
  const r = (x2 - x1) / 2;
  const shackle = `<path d="M${x1} ${bottom}V${top + r}a${r} ${r} 0 0 1 ${2 * r} 0V${bottom}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
  return '<rect width="128" height="128" rx="29" fill="url(#g)"/>' + (small
    ? `${tab(22, 14)}${shackle}<rect x="36" y="58" width="56" height="40" rx="9" fill="${colour}"/>`
    : `${tab(27, 20)}${shackle}<rect x="42" y="58" width="44" height="34" rx="7" fill="${colour}"/>` +
      '<circle cx="64" cy="72" r="5" fill="#fff"/><rect x="61.5" y="73" width="5" height="10" rx="2" fill="#fff"/>');
}

function svg(mode, size) {
  const [from, to] = MODES[mode];
  const body = art(to, size <= 32);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    // The Chrome Web Store asks for 96 px of artwork inside the 128 px file.
    `${size === 128 ? `<g transform="translate(16 16) scale(.75)">${body}</g>` : body}</svg>`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tablock-icon-'));
const proc = spawn(browser, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${work}`, '--no-first-run', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let seq = 0;
let buffered = '';
const pending = new Map();
proc.stdio[4].setEncoding('utf8').on('data', (chunk) => {
  const parts = (buffered + chunk).split('\0');
  buffered = parts.pop();
  for (const part of parts) {
    const message = JSON.parse(part);
    if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
  proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await sleep(500);

async function png(source, size) {
  const expression = `new Promise((done, fail) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas');
    c.width = c.height = ${size}; c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); done(c.toDataURL('image/png').split(',')[1]); };
    i.onerror = () => fail('bad svg'); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(source)}); })`;
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails));
  return Buffer.from(reply.result.value, 'base64');
}

fs.mkdirSync(out, { recursive: true });
for (const mode of Object.keys(MODES)) {
  for (const size of mode ? [16, 32, 48] : [16, 32, 48, 128]) fs.writeFileSync(path.join(out, `${mode}${size}.png`), await png(svg(mode, size), size));
}
// The mark beside the name on extension pages.
fs.writeFileSync(path.join(out, 'icon-small.svg'), svg('', 32));

await send('Browser.close').catch(() => {});
await sleep(800);
proc.kill();
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log('icons written to', out);
process.exit(0);
