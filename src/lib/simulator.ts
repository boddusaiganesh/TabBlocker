// A stand-in for the background worker so the real popup UI can be tried on this page.
// @ts-expect-error: the extension is plain JavaScript by design
import { DEFAULT_SETTINGS, METHOD_WEIGHTS } from "../../extension/shared/constants.js";

type Method = "window.open" | "link" | "form" | "overlay" | "redirect" | "blank";
type Entry = { id: string; url: string; real: string; method: string; allowed: boolean; time: number };

export function createSimulator() {
  const state = {
    supported: true,
    permitted: true,
    host: "free-stream.example",
    root: "free-stream.example",
    mode: "watch",
    reason: "guard",
    domainLock: false,
    scope: "tab",
    paused: false,
    bypass: null as null | { until: number; oneClick: boolean },
    xray: false,
    count: 0,
    score: 0,
    total: 0,
    feed: [] as Entry[],
    settings: { ...DEFAULT_SETTINGS },
  };
  let strikes: number[] = [];

  const setMode = (mode: string, reason: string) => Object.assign(state, { mode, reason });
  const snapshot = () => {
    if (state.bypass && state.bypass.until < Date.now()) state.bypass = null;
    return { ...state, feed: [...state.feed] };
  };

  function attempt(method: Method, url: string): { allowed: boolean; note: string } {
    snapshot();
    let allowed = false;
    let note = "Blocked silently. No tab was created.";
    if (state.mode === "off") [allowed, note] = [true, "Shield is off, so the page got its way."];
    else if (state.bypass) {
      [allowed, note] = [true, "Allowed once by Smart Bypass. Lockdown is back on."];
      state.bypass = null;
    } else if (state.mode === "watch" && method !== "overlay") {
      strikes = [...strikes.filter((t) => t > Date.now() - 5000), Date.now()];
      if (strikes.length >= 2) {
        setMode("lock", "panic");
        note = "Second attempt within 5s: Panic Auto-Shield locked the tab.";
      } else if (method === "redirect") [allowed, note] = [true, "Guard mode lets a single redirect through. Lockdown does not."];
      else note = "Guard mode blocks popups that scripts aim at other sites. Try again quickly.";
    }
    state.feed.unshift({ id: crypto.randomUUID(), url, real: "", method, allowed, time: Date.now() });
    state.feed.length = Math.min(state.feed.length, 30);
    if (!allowed) {
      state.count++;
      state.total++;
      state.score = Math.min(100, state.score + ((METHOD_WEIGHTS as Record<string, number>)[method] ?? 10));
    }
    return { allowed, note };
  }

  const bridge = {
    async send(message: Record<string, unknown>) {
      switch (message.type) {
        case "ui:lock":
          strikes = [];
          if (message.on) {
            setMode("lock", message.scope as string);
            state.scope = message.scope as string;
            state.paused = false;
            if (typeof message.domainLock === "boolean") state.domainLock = message.domainLock;
          } else {
            setMode("watch", "unlocked");
            state.domainLock = false;
          }
          break;
        case "ui:pause":
          state.paused = !!message.paused;
          setMode(state.paused ? "off" : "watch", state.paused ? "allowed" : "guard");
          break;
        case "ui:enable":
          state.settings.enabled = !!message.enabled;
          setMode(message.enabled ? "watch" : "off", message.enabled ? "guard" : "disabled");
          break;
        case "ui:bypass":
          state.bypass = state.bypass ? null : { until: Date.now() + 10000, oneClick: true };
          break;
        case "ui:xray":
          state.xray = !state.xray;
          break;
        case "ui:nuke":
          state.xray = false;
          break;
        case "ui:clear":
          Object.assign(state, { feed: [], count: 0, score: 0 });
          break;
      }
      return snapshot();
    },
    openOptions: () => alert("In the installed extension this opens the full settings dashboard."),
    copy: (value: string) => navigator.clipboard?.writeText(value).catch(() => undefined),
    requestAccess: () => undefined,
  };

  return { bridge, attempt };
}

export type Simulator = ReturnType<typeof createSimulator>;
