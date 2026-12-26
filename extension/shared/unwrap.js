// Redirect unwrapper. A classic script so that content scripts and the background share one copy.
(() => {
  if (globalThis.tablockUnwrap) return;

  const PARAMS = ['url', 'u', 'q', 'target', 'dest', 'destination', 'redirect', 'redirect_url', 'redirect_uri', 'redir', 'goto', 'go', 'to', 'link', 'out', 'r', 'adurl'];
  // Paths that exist only to forward you. Share, search and translate links carry a url= too, so
  // rewriting a navigation is only safe for these.
  const REDIRECT_PATH = /\/(redirect|redir|out|outbound|go|goto|away|leave|exit|external|linkfilter|l|url)(\.php|\.aspx?)?\/?$/i;
  const web = (value) => /^https?:\/\//i.test(value);

  const parse = (url) => {
    try {
      return new URL(url);
    } catch {
      return null;
    }
  };

  /** The destination hidden inside a redirector URL, or the URL itself. */
  function unwrap(url, { redirectorsOnly = false } = {}, depth = 0) {
    const parsed = parse(url);
    if (!parsed || depth > 4) return url;
    // OAuth endpoints carry redirect_uri legitimately; never rewrite their meaning.
    if (parsed.searchParams.has('client_id')) return url;
    if (redirectorsOnly && !REDIRECT_PATH.test(parsed.pathname)) return url;
    for (const key of PARAMS) {
      let value = parsed.searchParams.get(key);
      if (!value) continue;
      if (/^aHR0c/.test(value)) {
        try {
          value = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
        } catch {
          continue;
        }
      }
      if (web(value) && parse(value) && parse(value).hostname !== parsed.hostname) {
        return unwrap(value, { redirectorsOnly }, depth + 1);
      }
    }
    return url;
  }

  globalThis.tablockUnwrap = unwrap;
})();
