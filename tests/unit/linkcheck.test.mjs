// "Check a link": what an address gives away, and the verdict once its page has been watched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLink, inspectAddress, linkReport } from '../../extension/shared/linkcheck.js';
import { DEFAULT_SETTINGS, DEFAULT_LISTS } from '../../extension/shared/constants.js';

const config = { settings: DEFAULT_SETTINGS, lists: { ...DEFAULT_LISTS, blocked: ['bad.test'] } };
const levels = (url) => inspectAddress(config, url).map((f) => f.level);

test('a link is found in whatever was pasted', () => {
  assert.equal(parseLink('look at this http://example.com/a?b=1. ok?'), 'http://example.com/a?b=1');
  assert.equal(parseLink('  bit.ly/abc '), 'https://bit.ly/abc');
  for (const text of ['javascript:alert(1)', 'file:///c:/a.exe', 'hello there', '']) assert.equal(parseLink(text), '', text);
});

test('imitations and disguises stand out', () => {
  for (const url of ['https://amaz0n.com/', 'https://rnicrosoft.com/', 'https://paypal.com.secure-login.xyz/', 'https://google.com@evil.example/', 'https://bad.test/']) {
    assert.ok(levels(url).includes('danger'), url);
  }
  for (const url of ['https://paytm-kyc.top/', 'https://flipcart.com/', 'https://bit.ly/x', 'http://192.168.1.1/', 'https://files.example.com/setup.exe', 'https://xn--pypal-4ve.com/']) {
    assert.ok(levels(url).includes('warn'), url);
  }
});

test('ordinary and genuine addresses are left alone', () => {
  for (const url of ['https://www.google.com/', 'https://google.co.in/search?q=a', 'https://onlinesbi.sbi/', 'https://github.com/a/b',
    'https://login.microsoftonline.com/', 'https://pineapple.com/', 'https://en.wikipedia.org/wiki/X']) {
    assert.deepEqual(inspectAddress(config, url), [], url);
  }
});

test('the verdict weighs what the page did, and never says safe', () => {
  const check = { url: 'https://example.com/', time: 100 };
  const quiet = linkReport(config, check);
  assert.equal(quiet.level, 'none');
  assert.equal(quiet.title, 'Nothing found, still be careful');

  const before = linkReport(config, check, [{ method: 'clipboard', time: 50 }]);
  assert.equal(before.level, 'none', 'what was blocked before the check does not count');
  assert.equal(linkReport(config, check, [{ method: 'window.open', time: 200 }]).level, 'warn');
  assert.equal(linkReport(config, check, [{ method: 'clipboard', time: 200 }]).level, 'danger');
  assert.equal(linkReport(config, { ...check, final: 'https://other.example.net/' }).level, 'warn');
  assert.equal(linkReport(config, check, [], { password: true }).level, 'warn');
  assert.equal(linkReport(config, { url: 'https://paytm-kyc.top/', time: 0 }, [], { password: true }).level, 'danger');
});
