# TabLock Shield

Stops popups, popunders, forced tabs, redirects and click-hijack overlays.
Manifest V3, vanilla JavaScript, no build step, no servers, no telemetry. MIT licensed.

## Install

### Chrome, Brave, Edge, Opera, Vivaldi, Arc (version 121+)
1. Download or clone the repository (keep the folder; the browser loads it from there).
2. Open `chrome://extensions` (or `brave://extensions`, `edge://extensions`, ...).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the `extension` folder (the one with `manifest.json`).
5. Pin TabLock Shield to the toolbar. Reload tabs that were already open.

### Firefox (version 128+)
1. Run `npm run build:firefox` (Node 22+). It writes the Firefox copy to `dist/firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and pick `dist/firefox/manifest.json`.
4. If the popup says site access is not granted, click **Grant access**.

Run step 1 again after updating the code. Do not load the `extension` folder in Firefox: it runs the
background differently from Chrome, so the two need different manifests.

Temporary add-ons are removed when Firefox restarts. For a permanent install, have the ZIP
signed for free at addons.mozilla.org (self-distribution), or use Developer Edition/Nightly
with `xpinstall.signatures.required` set to `false`.

## How it protects
| Layer | Where | What it does |
|---|---|---|
| 1 Page interception | `main/` | `window.open`, `showModalDialog`, `target=_blank`, synthetic and detached anchor clicks, forms, iframe-borrowed `open`, leave-page traps |
| 2 Tab killer | `background/guard.js` | Closes forced tabs that slip past the page layer |
| 3 Domain lock | `main/navigation.js`, `background/network.js` | Navigation API cancel, plus a network rule for server redirects |
| 4 Overlay neutralizer | `content/overlay.js` | Disarms invisible click-catching layers; hides ad networks' floating boxes |

### Modes
- **Guard** (default, "Balanced"): your clicks on links and the site's own popups work. Popups that
  scripts aim at other sites, script and frame redirects to other sites, and invisible overlays are
  blocked. A burst triggers **Panic Auto-Shield**.
- **Lockdown** ("Strict" when on everywhere): no new tabs or script redirects, except your own
  Ctrl/Cmd/middle clicks and trusted sign-in or payment domains. **No downloads**: any file is
  cancelled, including "Save image as". To get one, press **Allow next click** and download it again.
  A link straight to a file from another app shows a TabLock page with a **Download this file** button.
- **Domain lock** (optional): the tab may not leave its root domain. The address bar still works.

## Using it
The popup has one control for the site you are on: **Off**, **Guard** or **Lockdown**. Under it:
**Allow next click**, **Hide** (an element) and **X-Ray**, then what was blocked on the page. Each
entry has **Open**, and a **⋯** menu with more. The toolbar icon turns red in Lockdown and grey
when off.

The settings page has five sections: **Dashboard**, **Protection** (Balanced or Strict, then each
guard), **Sites**, **Activity** and **Settings**.

## Check a link
Paste a suspicious link (or a whole message holding one) into the box in the popup. **Check** reads
the address before anything loads: look-alike names, disguises, short links, bare IP addresses,
program files and your blocked list. **Open in locked tab** then opens it in Lockdown and reports
what the page tried (downloads, new tabs, redirects, notifications, clipboard commands), whether it
asks for a password or card, and where the link really led. The verdict also appears on the page.

The verdict is **Dangerous**, **Warning signs** or **Nothing found, still be careful**. It is never
"safe": TabLock is not an antivirus, and a new scam page can look quiet. **Check on VirusTotal** asks
a second opinion from its website.

**New locked tab**, at the bottom of the popup, opens a tab that is in Lockdown before you type.

## Extra guards
Each can be switched off under Protection.

| Guard | What it does |
|---|---|
| Clipboard hijack | Stops fake "prove you are human" pages putting a command on your clipboard |
| Forced downloads | Stops scripts starting a program or installer download by themselves |
| Notification nagging | Answers prompts made on page load, or by a page that already had something blocked |
| Screen take-over | Stops full screen from a stray click, and endless dialog loops |
| Back button | Stops pages adding history entries you did not click for |
| Redirect pages | Goes straight to the address inside a "you are leaving" link |
| Tracking parameters | Drops `utm_…`, `fbclid`, `gclid` and similar |
| Popup list | About 2,500 popup destinations taken from EasyList |

**Hide** removes anything you click from a site, such as a banner or an ad box, and remembers it. It
only changes what you see. While picking, leave with **Esc**, **Cancel**, or **Stop hiding** in the
popup. To bring something back, open the popup and choose **Unhide**, or use Sites in the settings.

## Other features
First-run Balanced or Strict choice, Always allow / Always block, Smart Bypass, Ghost Overlay X-Ray,
decoy windows, grouped blocked list, risk label, seven-day and per-type statistics, searchable
history, link destination preview, regex rules, JSON profiles.

## Shortcuts
`Alt+Shift+L` lock tab · `Alt+Shift+Y` allow next click · `Alt+Shift+U` X-Ray

## Layout
```
extension/     the extension itself: load this folder in the browser
  manifest.json
  main/        MAIN-world interceptors (document_start)
  content/     isolated-world bridge, overlays, X-Ray, toasts
  background/  state, policy distribution, tab killer, network rules, actions, messages
  shared/      API compat, domains, policy, storage, constants
  ui/          popup, settings pages, blocked page
  rules/       static declarativeNetRequest lists
  icons/
scripts/       make the Firefox copy; regenerate the icons, domain suffixes and popup list
tests/         unit and real-browser tests
```
The paths in the table under "How it protects" are inside `extension/`.

## Tests
`npm test` runs the unit tests. `npm run test:browser` (Edge, or set `BROWSER_PATH` for Chrome or
Brave) and `npm run test:firefox` run the extension in a real browser. Node 22+, nothing to install.

## Known limits
- Scripts cannot override `location`. Same-tab redirects are cancelled with the Navigation API
  (Chromium, Firefox 147+). Frames from other sites are sandboxed, so the browser refuses their
  redirects. For server redirects under Lockdown, the tab is sent back and may flash.
- On Firefox older than 147, Guard cannot stop a page's own script redirects. Lockdown sends the tab
  back.
- Guard mode lets a page redirect during its first 4 seconds if you have not clicked or typed yet,
  because redirector and sign-in pages work that way. Listed popup destinations are blocked even then.
- Guard mode does not stop a server redirect through the site's own address (except to a listed popup
  destination). Lockdown or Domain Lock does.
- Guard mode may block a redirect you wanted, such as a button that sends you to another site with a
  script. It appears in the blocked list; choose **⋯ → Open in this tab**.
- Sandboxed frames cannot move the tab even when you click a link in them, and some browsers will not
  show a PDF embedded from another site. Set the site to **Off** if something like that breaks.
- A script window opened blank, or on the site itself, shows for a moment before it is closed; the
  tab then gets no more of them. **No script-opened windows at all** stops the first one too, but
  also breaks print and some payment windows.
- A server redirect stopped by the network guard shows TabLock's "Redirect blocked" page.
- A forced tab that evades the page layer may appear for a split second before it is closed. That
  includes a real link the page layer cannot see, such as one in a closed shadow root written in
  HTML: use **Open** in the blocked list.
- No extension can run on `chrome://`, `about:` or extension store pages.
- Guard mode blocks some wanted popups too, such as share buttons that open another site. Use
  **Allow next click**, or **⋯ → Always allow this site** in the blocked list.
- In Lockdown, a sign-in or payment flow through a domain that is not on the trusted list can be
  sent back. Add the domain, or use **Allow next click**.
- A link whose own click handler rewrites its address after TabLock has checked it is only caught
  by Lockdown.
- Tabs that were already open when you install are protected fully only after a reload.
- The download block cannot see files fetched by a separate download-manager program or by another
  extension.
- "Check a link" opens the page for real, inside the browser. It cannot undo what opening a link
  tells its sender, and its look-alike test knows only a short list of well-known names.
- No blocker is perfect.

## Privacy
Settings and history are stored only in `storage.local`. The extension makes no network requests of
its own, and link checks happen on your computer. Only **Check on VirusTotal** sends anything out: it
opens virustotal.com with that link. Do not use it on private links, such as password resets.

## License
MIT. Copyright (c) 2026 TabLock Shield contributors.

`extension/main/popup-list.js` and `extension/rules/popup-list.json` are generated from [EasyList](https://easylist.to/)
by The EasyList authors and are licensed
[CC BY-SA 3.0](https://easylist.to/pages/licence.html) instead. Regenerate them with
`node scripts/make-popup-list.mjs`.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions: The above copyright notice and this
permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
