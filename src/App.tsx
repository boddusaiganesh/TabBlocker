import { useState } from "react";
import Demo from "./components/Demo";
import TestLab from "./components/TestLab";
import { downloadExtension, fileList } from "./lib/package";
import icon from "../extension/icons/128.png?inline";

const LAYERS = [
  ["Page interception", "Runs before any site script and stops window.open, _blank links, synthetic clicks, forms and leave-page traps."],
  ["Tab killer", "The background worker closes any forced tab that gets past the page layer."],
  ["Domain lock", "Keeps a tab on its own domain: redirects are cancelled in the page, with a network rule as backup."],
  ["Overlay neutralizer", "Disarms invisible full-screen layers that steal your first click. X-Ray paints them red."],
];

const INSTALL = {
  "Chrome · Brave · Edge · Opera · Vivaldi · Arc": [
    "Download the ZIP and unzip it somewhere permanent.",
    "Open chrome://extensions (brave://, edge:// …).",
    "Turn on Developer mode.",
    "Click “Load unpacked” and choose the tablock-shield folder.",
    "Pin the icon, then reload your open tabs.",
  ],
  Firefox: [
    "Download and unzip (Firefox 128 or newer).",
    "Open about:debugging#/runtime/this-firefox.",
    "Click “Load Temporary Add-on” and pick manifest.json.",
    "If asked in the popup, click “Grant access”.",
    "Temporary add-ons vanish on restart; sign the ZIP free on addons.mozilla.org to keep it.",
  ],
};

function Download({ className = "" }: { className?: string }) {
  return (
    <button
      onClick={downloadExtension}
      className={`rounded-xl bg-indigo-500 px-6 py-3 font-semibold text-white shadow-lg shadow-indigo-500/30 transition hover:bg-indigo-400 active:scale-95 ${className}`}
    >
      Download extension (.zip)
    </button>
  );
}

export default function App() {
  const [browser, setBrowser] = useState<keyof typeof INSTALL>("Chrome · Brave · Edge · Opera · Vivaldi · Arc");

  return (
    <div className="min-h-screen bg-[#0b0b10] bg-[radial-gradient(80%_40%_at_50%_0%,rgba(99,102,241,.22),transparent)] text-zinc-100">
      <div className="mx-auto max-w-5xl space-y-24 px-5 py-10">
        <nav className="flex flex-wrap items-center gap-4 text-sm text-zinc-400">
          <img src={icon} alt="" className="h-8 w-8" />
          <span className="font-semibold text-zinc-100">TabLock Shield</span>
          <span className="flex-1" />
          <a href="#demo" className="hover:text-white">Demo</a>
          <a href="#install" className="hover:text-white">Install</a>
          <a href="#lab" className="hover:text-white">Test lab</a>
        </nav>

        <header className="text-center">
          <h1 className="mx-auto max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            Your tab stays where <span className="text-indigo-400">you</span> put it.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-zinc-400">
            A free browser extension that stops popups, popunders, forced tabs, redirects and click-hijack overlays.
            Everything runs on your device, with no telemetry.
          </p>
          <div className="mt-8 flex flex-col items-center gap-3">
            <Download />
            <span className="text-xs text-zinc-500">Manifest V3 · vanilla JavaScript · MIT · {fileList.length} files, no build step</span>
          </div>
        </header>

        <section id="demo"><Demo /></section>

        <section>
          <h2 className="text-3xl font-semibold tracking-tight">Four layers of defense</h2>
          <ol className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {LAYERS.map(([title, body], i) => (
              <li key={title} className="border-t border-white/10 pt-4">
                <h3 className="font-semibold"><span className="mr-2 font-mono text-indigo-400">{i + 1}</span>{title}</h3>
                <p className="mt-1 text-sm text-zinc-400">{body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-sm text-zinc-500">
            By default, sites run in Guard mode: your real clicks on links still work, popups that scripts aim at other
            sites are blocked, and a burst of popups locks the tab. Lockdown blocks everything except your own Ctrl/middle clicks and trusted sign-in or
            payment domains. <kbd>Alt+Shift+L</kbd> locks, <kbd>Alt+Shift+Y</kbd> allows one click,{" "}
            <kbd>Alt+Shift+U</kbd> opens X-Ray.
          </p>
        </section>

        <section id="install">
          <h2 className="text-3xl font-semibold tracking-tight">Install in a minute</h2>
          <div className="mt-5 flex flex-wrap gap-2" role="tablist">
            {(Object.keys(INSTALL) as (keyof typeof INSTALL)[]).map((name) => (
              <button
                key={name}
                role="tab"
                aria-selected={browser === name}
                onClick={() => setBrowser(name)}
                className={`rounded-lg px-3 py-2 text-sm ${browser === name ? "bg-white/15" : "text-zinc-400 hover:bg-white/5"}`}
              >
                {name}
              </button>
            ))}
          </div>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-zinc-300">
            {INSTALL[browser].map((step) => <li key={step}>{step}</li>)}
          </ol>
          <Download className="mt-6" />
          <details className="mt-6 text-sm text-zinc-400">
            <summary className="cursor-pointer">Known limits</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>A server redirect stopped by Domain Lock shows a “Redirect blocked” page.</li>
              <li>A forced tab that evades the page layer can flash briefly before it is closed.</li>
              <li>A site’s own share or “open in new window” button to another site is blocked too. Use “Allow next click”.</li>
              <li>Firefox older than 147, and frames from other sites, cannot be stopped silently; TabLock sends the tab back.</li>
              <li>Extensions cannot run on browser-internal or extension store pages. No blocker catches everything.</li>
            </ul>
          </details>
        </section>

        <section id="lab"><TestLab /></section>

        <footer className="border-t border-white/10 pt-6 text-center text-xs text-zinc-600">
          Free and open source. No accounts, servers or analytics.
        </footer>
      </div>
    </div>
  );
}
