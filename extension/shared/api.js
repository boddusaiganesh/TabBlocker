// Cross-browser compatibility layer. Firefox exposes promise-based `browser`,
// Chromium exposes promise-based `chrome` under Manifest V3.
export const api = globalThis.browser ?? globalThis.chrome;

/** Run an API call that may legitimately fail (closed tab, restricted page). */
export async function safe(call, fallback = null) {
  try {
    return await call();
  } catch {
    return fallback;
  }
}
