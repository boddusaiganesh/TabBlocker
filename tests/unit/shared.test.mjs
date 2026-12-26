// Pure logic shared by the extension: domains and policy decisions. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rootDomain, cleanDomain, unwrapUrl } from '../../extension/shared/domain.js';
import { siteStatus, buildPolicy, isAuthDestination } from '../../extension/shared/policy.js';
import { DEFAULT_SETTINGS, DEFAULT_LISTS } from '../../extension/shared/constants.js';

const config = (lists = {}, settings = {}) => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  lists: { ...DEFAULT_LISTS, ...lists }
});

test('registrable domains follow the public suffix list', () => {
  const cases = {
    'www.example.com': 'example.com',
    'a.example.co.uk': 'example.co.uk',
    'shop.example.co.ke': 'example.co.ke',
    'news.other.co.ke': 'other.co.ke',
    'someone.github.io': 'someone.github.io',
    'www.ck': 'www.ck', // exception to "*.ck"
    'a.b.foo.ck': 'b.foo.ck',
    'site.test': 'site.test',
    localhost: 'localhost',
    '192.168.0.1': '192.168.0.1'
  };
  for (const [host, root] of Object.entries(cases)) assert.equal(rootDomain(host), root, host);
});

test('user input is reduced to a bare hostname', () => {
  assert.equal(cleanDomain('https://www.Example.com/path'), 'example.com');
  assert.equal(cleanDomain('*.example.com'), 'example.com');
  assert.equal(cleanDomain('not a domain'), '');
});

test('redirector links reveal their destination, but OAuth links are left alone', () => {
  assert.equal(unwrapUrl('https://r.test/go?url=https%3A%2F%2Fad.test%2Fx'), 'https://ad.test/x');
  const oauth = 'https://id.test/auth?client_id=1&redirect_uri=https%3A%2F%2Fapp.test%2F';
  assert.equal(unwrapUrl(oauth), oauth);
});

test('unlocking a tab keeps the saved "always lock" rule', () => {
  const cfg = config({ locked: [{ domain: 'site.test', domainLock: false }] });
  assert.equal(siteStatus(cfg, {}, 'https://site.test/').mode, 'lock');
  assert.equal(siteStatus(cfg, { unlocked: 'site.test' }, 'https://site.test/').mode, 'watch');
});

test('sign-in hosts need HTTPS; "always allow" destinations do not', () => {
  const cfg = config({ trusted: ['friend.test'] });
  assert.equal(isAuthDestination(cfg, 'https://accounts.google.com/x'), true);
  assert.equal(isAuthDestination(cfg, 'http://accounts.google.com/x'), false);
  assert.equal(isAuthDestination(cfg, 'http://friend.test/x'), true);
  assert.deepEqual(buildPolicy(cfg, {}, 'https://site.test/').trusted, ['friend.test']);
});
