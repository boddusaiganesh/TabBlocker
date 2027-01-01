// "Check a link": what an address gives away before anything loads, and what its page then tried to do.
// All of it is worked out on this computer. It can find warning signs; it can never prove a link safe.
import { parseUrl, rootDomain, rootOf, inList } from './domain.js';
import { isBlockedDestination } from './policy.js';
import '../main/popup-list.js';

const BRANDS = ('google youtube facebook instagram whatsapp telegram snapchat twitter linkedin amazon flipkart myntra ' +
  'paypal paytm phonepe netflix hotstar microsoft outlook apple icloud steam roblox discord binance coinbase ' +
  'hdfcbank icicibank axisbank onlinesbi irctc').split(' ');
// The endings a company's own domain normally has. Anything else under its name is suspect.
const OWN_ENDING = /^(com|net|org|io|co|me|tv|jobs|bank|bank\.in|sbi|[a-z]{2}|(co|com|net|org)\.[a-z]{2})$/;
const OWN_EXTRA = ['google-analytics.com', 'amazon-adsystem.com', 'apple-mapkit.com'];
const SHORTENERS = ('bit.ly tinyurl.com t.co goo.gl is.gd v.gd cutt.ly rb.gy ow.ly buff.ly rebrand.ly shorturl.at ' +
  'tiny.cc t.ly s.id lnkd.in').split(' ');
const PROGRAM = /\.(exe|msi|apk|scr|bat|cmd|ps1|vbs|jar|hta|lnk|iso|img|dmg|pkg|deb|zip|rar|7z)$/i;

export const VERDICTS = { danger: 'Dangerous', warn: 'Warning signs', none: 'Nothing found, still be careful' };

/** The first web address in whatever was pasted (a whole message is fine), or '' if there is none. */
export function parseLink(text) {
  const input = String(text ?? '').trim();
  const bare = /^[^\s:/]+\.[^\s./]{2,}(:\d+)?([/?#]\S*)?$/.test(input) ? 'https://' + input : '';
  const found = /https?:\/\/[^\s<>"']+/i.exec(input)?.[0].replace(/[.,;:!?)\]]+$/, '') ?? bare;
  return parseUrl(found)?.href ?? '';
}

/** One typing slip apart: a letter added, dropped, changed or swapped with its neighbour. */
function oneSlip(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** Does the name borrow a well-known company's? */
function imitation(host) {
  const root = rootDomain(host);
  const [label, ...rest] = root.split('.');
  const ending = rest.join('.');
  if (OWN_EXTRA.includes(root) || (BRANDS.includes(label) && OWN_ENDING.test(ending))) return null;

  const swapped = ['l', 'i'].map((one) =>
    label.replace(/0/g, 'o').replace(/1/g, one).replace(/3/g, 'e').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w'));
  const copied = BRANDS.find((brand) => brand !== label && swapped.includes(brand));
  if (copied) return { level: 'danger', text: `“${root}” is spelled to look like ${copied}.` };

  const faked = BRANDS.find((brand) => host.includes(`${brand}.com.`) || host.includes(`${brand}.com-`));
  if (faked && !root.startsWith(faked + '.')) return { level: 'danger', text: `Starts like ${faked}.com but really goes to ${root}.` };

  const words = host.slice(0, host.length - ending.length).split(/[.-]/);
  const used = BRANDS.find((brand) => words.includes(brand));
  if (used) return { level: 'warn', text: `Uses the name “${used}”, but the site is ${root}.` };

  const near = label.length >= 6 && BRANDS.find((brand) => brand.length >= 6 && oneSlip(label, brand));
  return near ? { level: 'warn', text: `“${root}” is one letter away from ${near}.` } : null;
}

/** Everything the address itself gives away. */
export function inspectAddress(config, url) {
  const address = parseUrl(url);
  const host = address?.hostname.replace(/\.$/, '') ?? '';
  const found = [];
  const add = (level, text, kind) => found.push({ level, text, ...(kind && { kind }) });
  if (!host) return found;

  if (isBlockedDestination(config, url)) add('danger', 'This address is on your blocked list.');
  if (address.username || address.password) add('danger', `The part before “@” is a disguise. This really goes to ${host}.`);
  const numeric = /^\d+(\.\d+){3}$/.test(host) || host.startsWith('[');
  if (numeric) add('warn', 'A bare number instead of a site name.');
  else {
    const fake = imitation(host);
    if (fake) add(fake.level, fake.text, 'imitation');
    if (host.split('.').some((part) => part.startsWith('xn--'))) add('warn', 'Uses foreign letters that can copy a real name.', 'imitation');
    if (host.split('.').length - rootDomain(host).split('.').length >= 3) add('warn', `A very long name. The real site is ${rootDomain(host)}.`);
  }
  if (inList(host, SHORTENERS)) add('warn', 'A short link: it hides where it really goes.');
  const labels = host.split('.');
  if (labels.slice(0, -1).some((_, i) => globalThis.tablockPopups?.includes(` ${labels.slice(i).join('.')} `))) {
    add('warn', 'On TabLock’s list of pop-up advert sites.');
  }
  if (PROGRAM.test(address.pathname)) add('warn', 'Leads straight to a file that can install or run things.');
  if (address.protocol === 'http:') add('warn', 'Not encrypted: others on the network can read or change it.');
  return found;
}

// What the blocked list of a tab says about the page, by the method that was stopped.
const TRIED = [
  [['clipboard'], 'danger', 'Tried to put a command on your clipboard. Never paste it.'],
  [['download'], 'warn', 'Tried to download a file.'],
  [['window.open', 'modal', 'blank', 'link', 'tab-kill', 'script-click', 'blocklist'], 'warn', 'Tried to open new tabs or windows.'],
  [['redirect', 'network', 'form'], 'warn', 'Tried to send you to another page.'],
  [['history-trap', 'unload', 'dialog'], 'warn', 'Tried to stop you from leaving.'],
  [['notification'], 'warn', 'Asked to send you notifications.'],
  [['fullscreen'], 'warn', 'Tried to take over the whole screen.'],
  [['overlay'], 'warn', 'Had an invisible layer over the page.'],
  [['advert'], 'warn', 'Put a floating advert over the page.']
];

/**
 * The verdict on a link. `check` is { url, final, time }, `feed` what the tab has had blocked, and
 * `scan` what the page asks for; all but the address are missing before the link is opened.
 */
export function linkReport(config, check, feed = [], scan) {
  const found = inspectAddress(config, check.url);
  const landed = check.final && rootOf(check.final) !== rootOf(check.url);
  if (landed) {
    found.push({ level: 'warn', text: `You ended up on ${rootOf(check.final)}, not ${rootOf(check.url)}.` });
    found.push(...inspectAddress(config, check.final).filter((f) => !found.some((seen) => seen.text === f.text)));
  }
  const since = feed.filter((e) => e.time >= check.time && !e.allowed);
  for (const [methods, level, text] of TRIED) if (since.some((e) => methods.includes(e.method))) found.push({ level, text });

  const wanted = [scan?.password && 'password', scan?.card && 'card details'].filter(Boolean).join(' and ');
  if (wanted && found.some((f) => f.kind === 'imitation')) {
    found.push({ level: 'danger', text: `Asks for your ${wanted} under a name that imitates another. Type nothing.` });
  } else if (wanted) found.push({ level: 'warn', text: `Asks for your ${wanted}. Type it only if you know this site is real.` });

  const level = found.some((f) => f.level === 'danger') ? 'danger' : found.length ? 'warn' : 'none';
  const findings = [...found].sort((a, b) => (a.level === 'danger' ? 0 : 1) - (b.level === 'danger' ? 0 : 1));
  return { url: check.url, level, title: VERDICTS[level], findings: findings.map(({ level: l, text }) => ({ level: l, text })) };
}
