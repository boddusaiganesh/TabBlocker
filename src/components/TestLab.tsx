import { useRef, useState } from "react";

// These are genuine attacks (aimed at example.com) for checking an installed copy.
const TARGET = "https://example.com/?tablock-test=";

export default function TestLab() {
  const [log, setLog] = useState<string[]>([]);
  const [overlay, setOverlay] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const note = (line: string) => setLog((l) => [line, ...l].slice(0, 6));
  const button = "rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-left text-sm transition hover:bg-white/10 active:scale-95";

  return (
    <div>
      <h2 className="text-3xl font-semibold tracking-tight">Live test lab</h2>
      <p className="mt-3 max-w-2xl text-zinc-400">
        After installing, reload this page. These buttons make real attempts to open example.com: Guard mode blocks
        the script-driven ones, and Lockdown (the big shield in the popup) blocks them all. Without the extension,
        they succeed (or your browser's own blocker steps in).
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <button className={button} onClick={() => { window.open(TARGET + "open"); note("window.open() called"); }}>
          window.open()
        </button>
        <a className={button} href={TARGET + "blank"} target="_blank" rel="noreferrer" onClick={() => note('target="_blank" link clicked')}>
          target="_blank" link
        </a>
        <button
          className={button}
          onClick={() => {
            const a = document.createElement("a");
            a.href = TARGET + "synthetic";
            a.target = "_blank";
            a.dispatchEvent(new MouseEvent("click"));
            note("Detached anchor clicked by script");
          }}
        >
          Synthetic anchor click
        </button>
        <button className={button} onClick={() => { formRef.current?.submit(); note("Hidden form submitted"); }}>
          Hidden form submit
        </button>
        <button className={button} onClick={() => { note("Redirect requested (needs Lockdown)"); window.location.href = TARGET + "redirect"; }}>
          Same-tab redirect
        </button>
        <button className={button} onClick={() => { setOverlay(true); note("Invisible overlay planted for 8 seconds"); setTimeout(() => setOverlay(false), 8000); }}>
          Plant click-hijack overlay
        </button>
      </div>
      <form ref={formRef} action="https://example.com/" target="_blank" className="hidden">
        <input type="hidden" name="tablock-test" value="form" />
      </form>
      {overlay && (
        <a href={TARGET + "overlay"} target="_blank" rel="noreferrer" aria-label="Test overlay" className="fixed inset-0 z-[999999]" />
      )}
      <ul className="mt-4 min-h-6 font-mono text-xs text-zinc-500">
        {log.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    </div>
  );
}
