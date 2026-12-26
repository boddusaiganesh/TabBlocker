# TabLock Shield: plan check, issues and feature ideas

Reviewed, fixed and extended 26 December 2026.

## Bottom line

- The 13 issues from the first review are **fixed**.
- All the priority 2 and 3 features are **built**.
- **Guard** (default) now stops script and frame redirects to other sites, as well as script popups.
- Two tricks can still show a tab for a moment before it closes. A setting stops that too.
- Testing found two serious problems, now fixed: a public test page got popups through Guard, and two of the three keyboard shortcuts never worked in Chromium browsers.

## How this was checked

| Run | Result |
|---|---|
| Edge 159 (`npm run test:browser`) | 134 passed |
| Chrome 159 | 134 passed |
| Brave (Chromium 159) | 134 passed |
| Firefox 162 (`npm run test:firefox`) | 109 passed |
| Unit tests (`npm test`) | 5 passed |

- For Chrome or Brave, set `BROWSER_PATH` to the browser before `npm run test:browser`.
- Shortcuts were pressed in visible Edge, Chrome and Brave windows, using key events sent by the test tool rather than a physical keyboard.
- The project's website was removed afterwards; mentions of it below are history.
- The popup, Protection and Sites screens were checked by screenshot.
- The Firefox tests do not cover first run, restart, X-Ray, backdrops, leave-page dialogs, the blocked page, feed buttons, grouping, the element picker, import/export or shortcuts.
- Chrome does not load unpacked extensions from the command line, so the tests load it through the debugging protocol, including after the restart. Settings survived; a hand-loaded install surviving a restart was not checked there.

**Real public sites** (Edge, headless):

- [webbrowsertools.com popup test](https://webbrowsertools.com/popup-blocker/): 17 buttons opened tabs without the extension, 3 with it. Those 3 open a page of the same site, which Guard allows.
- [popuptest.com](http://www.popuptest.com/popuptest1.html) (12 pages): nothing opened with or without, so it shows nothing about the extension.
- Wikipedia, GitHub, BBC, the Guardian, CNN, YouTube, DuckDuckGo: same content both ways, nothing flagged, no extension errors, and an outbound link still worked.
- **Not visited:** piracy, adult or streaming sites, where popunder networks mostly live.

---

## 1. Found by testing and fixed

| Problem | Effect | Fix |
|---|---|---|
| `window.open` borrowed from a hidden `javascript:` iframe | **A popup got through Guard and stayed open** | Frames are hooked as they appear |
| Guard kept any tab nobody had approved | Any new page-layer trick would succeed | Such cross-site popups are closed |
| Chromium reserves `Alt+Shift+A` and `X` | Two shortcuts did nothing | Now `Alt+Shift+Y` and `Alt+Shift+U` |
| SVG links were not recognised | Their popups went unchecked | Recognised |

If the shortcuts show as not set on an existing install, remove and re-add the extension, or set them on the browser's shortcuts page.

## 2. The three gaps you asked about

**Guard popup flashes.** The first review said three tricks could flash a tab. Measuring showed only two did; the transparent `div` trick never did.

- `about:blank`-then-redirect and server-hop popups can still flash **once**. The tab then gets no more script windows.
- The setting **No script-opened windows at all** stops the first one too. It is off by default because it breaks print and some payment windows.

**Same-tab redirects in Guard.** Script, meta-refresh and embedded-frame redirects to other sites are now stopped. See the limits in section 4.

**Testing.** Chrome, Brave, shortcuts, import/export and real sites are now covered, as above.

## 3. Features

All of these can be switched off under Settings → Protection, except **Hide element** and repeat grouping.

| Feature | What it does |
|---|---|
| Clipboard hijack guard | Stops pages putting a disguised or unseen command on the clipboard |
| Skip redirect pages | Goes straight to the address inside a "you are leaving" link |
| Tracking parameter removal | Drops `utm_…`, `fbclid`, `gclid` and similar |
| Popup destination list | 2,511 domains from [EasyList](https://easylist.to/), licensed [CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Grouped blocked feed | Repeats show as ×2, ×3 |
| Back-button trap protection | Stops history entries you did not click for |
| Notification nag blocking | Answers prompts made on load, or by a page that already had something blocked |
| Screen take-over guard | Stops full screen from a stray click, and dialog loops |
| Hide element | Pick anything on a page and it stays hidden |
| Forced download guard | Stops scripts starting a program download by themselves |

The bundled list is a snapshot. Refresh it with `node scripts/make-popup-list.mjs`.

No new browser permissions were needed.

---

## 4. Still open

- A script popup opened blank, or on the same site, shows for a moment unless the setting above is on.
- Guard allows a redirect in a page's first 4 seconds if you have not clicked or typed, because redirector and sign-in pages work that way. Listed domains are blocked even then.
- Guard does not stop a server redirect through the site's own address, unless the destination is listed. Lockdown does.
- On Firefox older than 147, Guard cannot stop a page's own script redirects.
- Guard may block a redirect you wanted. It appears in the blocked feed with **Open here**.
- Embedded frames from other sites can no longer move the tab, even from a link you click. Some embedded PDFs may not display.
- A link the page layer cannot see (a closed shadow root written in HTML) has its tab closed, even if you clicked it. Use **Open once**.
- A link whose `onclick` rewrites its address is only caught in Lockdown.
- Lockdown and Domain Lock may send back a sign-in or payment flow through an unlisted domain.
- Tabs already open when the extension is installed or reloaded need a page reload.
- Permanent installation in Firefox needs a signed package.
- Opera, Vivaldi and Arc are untested.
- "95%+ killed before a tab exists" has not been measured.
- Leave-page dialogs are only suppressed in Lockdown; `unload` is not handled.
- The project has no git repository.

---

## 5. Plan checklist

| Requirement | Status | Notes |
|---|---|---|
| Free, local, no telemetry, no paid dependencies | Done | The extension makes no outside requests |
| Vanilla JavaScript, loads unpacked, no build | Done | |
| Manifest V3 with compatibility layer | Done | |
| Chrome, Brave, Edge, Firefox | Done | Tested |
| Opera, Vivaldi, Arc | Partial | Untested |
| Loads with zero errors | Partial | Chrome shows one warning about `background.scripts`, which Firefox needs |
| `window.open`, `_blank`, scripted clicks, forms, `about:blank`, `opener` | Done | Guard allows real links by design |
| `location` changes and meta refresh | Done | |
| `beforeunload` / `unload` traps | Partial | Lockdown only; no `unload` |
| Background tab killer, per-site domain lock | Done | A tab or page can flash |
| Overlay neutralizer | Partial | Guard misses some transparent `div`s; their popups are still blocked |
| Popup, badge, blocked feed, tabbed options | Done | |
| Dark default, automatic light mode | Partial | "Match system" exists but is not the default |
| Smart Bypass, X-Ray, Panic Auto-Shield, rules, auth exceptions | Done | |
| Three keyboard shortcuts | Done | `L`, `Y`, `U`: the planned `A` and `X` are reserved by the browser |
| Import / export | Done | Tested in Chromium browsers |
| Settings survive a restart | Done | |

In Edge, an unpacked extension is disabled after a restart unless **Developer mode** is on. Keep it on.

---

## 6. What other tools offer

Online "best of" rankings are mostly marketing lists, and I found no independent head-to-head test. This compares features, not quality.

| Tool | Notable features | How well confirmed |
|---|---|---|
| [Popup Blocker (strict)](https://github.com/schomery/popup-blocker) | Holds each popup for a decision: deny, allow, open in background, or open in current tab. Previews the link, counts repeats. | Project page read. Remembering decisions appeared only in search summaries. |
| [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home) | Large filter lists (uBO, EasyList, EasyPrivacy) applied declaratively. | Project page read. Popup filtering reported in search results. |
| [Skip Redirect](https://addons.mozilla.org/en-US/firefox/addon/skip-redirect/) | Jumps past intermediary redirect pages. | Search listing only. |
| [CleanClick](https://addons.mozilla.org/en-US/firefox/addon/cleanclick/) | Removes tracking parameters, bypasses shorteners, watches meta refresh and history abuse. | Search listing only; claims unverified. |
| [ClickFix Block](https://eye.security/blog/clickfix-block-protect-your-organisation-from-fake-captcha-attacks/) | Stops fake-CAPTCHA pages writing commands to your clipboard. | Article read. |
| [ClipShield](https://github.com/xorjosh/ClipShield) | Open-source clipboard attack blocker. | Search listing only. |
| [Poper Blocker and others](https://www.chromeextensions.org/best/popup-blocker/) | Popup and popunder blocking with per-site controls. | Directory listing only. |

Related background: Google made back-button hijacking a [search spam policy](https://www.searchenginejournal.com/new-google-spam-policy-targets-back-button-hijacking/571859/) in 2026 (a rule for site owners, not browser protection), and Chrome already [revokes abusive notification permissions](https://blog.google/security/the-multi-layered-defenses-that-harden-chrome-against-abusive-notifications/).

---

## Appendix: the first-review issues

All were reproduced before fixing, except #13 (found by reading the code).

| # | Issue | What changed |
|---|---|---|
| 1 | Overriding `Array.prototype.some` made any URL count as a trusted sign-in domain | Page scripts can no longer replace the functions the blocker uses |
| 2 | A cross-domain iframe could redirect the tab past Domain Lock | The browser now refuses it |
| 3 | Overriding `Reflect.apply` or `preventDefault` defeated page-level blocking | Same as #1 |
| 4 | Guard mode opened a tab for most popunder tricks | Script popups only to the same site, right after your click |
| 5 | A popup could rewrite the original tab through `window.opener` | Cross-site script popups are blocked |
| 6 | X-Ray "Nuke" could not remove a disarmed overlay | The scan includes them |
| 7 | Panic mode left the first popunder open | Allowed popups are tracked and closed |
| 8 | A server redirect through the same site got past Lockdown | The tab is sent back |
| 9 | Popups allowed by timed Smart Bypass counted as attacks | No longer counted |
| 10 | Lockdown disabled "click outside to close" backdrops | Stricter overlay test |
| 11 | A closed shadow-root link got past the page layer | New shadow roots are hooked |
| 12 | Incomplete domain suffix list | Full Public Suffix List bundled |
| 13 | Website overstated the network guard | Text corrected |

Earlier testing also found and fixed ways for a page to defeat the blocker through `Object.prototype`, array iterators, `Function.prototype.call`, look-alike URL objects, `document.open()` and clicks that cannot be cancelled.
