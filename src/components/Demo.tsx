import { useEffect, useRef, useState } from "react";
// @ts-expect-error: the extension is plain JavaScript by design
import { mountPopup } from "../../extension/ui/popup/view.js";
import themeCss from "../../extension/ui/theme.css?raw";
import popupCss from "../../extension/ui/popup/popup.css?raw";
import { createSimulator } from "../lib/simulator";

const ATTACKS = [
  { label: "Popunder window", method: "window.open", url: "https://spin-to-win.example/offer" },
  { label: "Hidden _blank link", method: "link", url: "https://track.adnet.example/c?id=81" },
  { label: "Form redirect", method: "form", url: "https://prize-claim.example/go" },
  { label: "Invisible overlay", method: "overlay", url: "https://casino-bonus.example/land" },
  { label: "Same-tab hijack", method: "redirect", url: "https://fake-update.example/setup" },
] as const;

export default function Demo() {
  const hostRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<{ refresh: () => void } | null>(null);
  const [simulator] = useState(createSimulator);
  const [log, setLog] = useState("Pick an attack and watch the popup react.");

  useEffect(() => {
    const host = hostRef.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${themeCss}\n${popupCss}\n.popup{max-width:100%;border-radius:20px}`;
    shadow.replaceChildren(style);
    const popup = mountPopup(shadow, simulator.bridge);
    popupRef.current = popup;
    return () => popup.destroy();
  }, [simulator]);

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[1fr_372px]">
      <div>
        <h2 className="text-3xl font-semibold tracking-tight">Try the popup</h2>
        <p className="mt-3 max-w-lg text-zinc-400">
          This is the extension's real popup code, driven by a simulated hostile page. Lock it, pause it, or use
          “Allow next click” and fire again.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {ATTACKS.map((attack) => (
            <button
              key={attack.label}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm transition hover:border-rose-400/50 hover:bg-rose-500/10 active:scale-95"
              onClick={() => {
                setLog(simulator.attempt(attack.method, attack.url).note);
                popupRef.current?.refresh();
              }}
            >
              {attack.label}
            </button>
          ))}
        </div>
        <p role="status" className="mt-5 rounded-xl border border-white/10 bg-black/30 px-4 py-3 font-mono text-sm text-emerald-300">
          {log}
        </p>
      </div>
      <div ref={hostRef} className="mx-auto w-full max-w-[372px] overflow-hidden rounded-[20px] border border-white/10 shadow-2xl shadow-indigo-950/60" />
    </div>
  );
}
