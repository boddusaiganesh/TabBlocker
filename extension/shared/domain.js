// URL and domain helpers. The suffix list is bundled, so lookups work offline.
import { SUFFIXES } from './suffixes.js';
import './unwrap.js';

const RULES = new Set(SUFFIXES.split(' '));

export function parseUrl(url, base) {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

export const isWebUrl = (url) => /^https?:\/\//i.test(url || '');

export function hostOf(url) {
  return parseUrl(url)?.hostname.replace(/\.$/, '') ?? '';
}

/** The registrable domain: one label more than the public suffix ("shop.example.co.ke" -> "example.co.ke"). */
export function rootDomain(host) {
  if (!host) return '';
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return host;
  const parts = host.split('.');
  // Longest rule first: "!name" is an exception, "*.name" covers one extra label.
  for (let i = 0; i < parts.length; i++) {
    const name = parts.slice(i).join('.');
    if (RULES.has('!' + name)) return name;
    if (RULES.has(name) || RULES.has('*.' + parts.slice(i + 1).join('.'))) return i ? parts.slice(i - 1).join('.') : host;
  }
  return parts.slice(-2).join('.');
}

export const rootOf = (url) => rootDomain(hostOf(url));

export function hostMatches(host, domain) {
  return !!host && !!domain && (host === domain || host.endsWith('.' + domain));
}

export const inList = (host, list) => list.some((domain) => hostMatches(host, domain));

/** Turn user input ("https://www.Example.com/x", "*.example.com") into a bare hostname. */
export function cleanDomain(input) {
  const raw = String(input || '').trim().toLowerCase().replace(/^\*\./, '');
  if (!raw) return '';
  const url = parseUrl(raw.includes('://') ? raw : 'http://' + raw);
  if (!url) return '';
  const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
  return /^[a-z0-9.-]+$/.test(host) && (host.includes('.') || host === 'localhost') ? host : '';
}

/** Redirect-chain unwrapper: reveal the real destination hidden inside redirector URLs. */
export const unwrapUrl = (url) => globalThis.tablockUnwrap(url);
