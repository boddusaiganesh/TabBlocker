// Clipboard hijack guard: fake "prove you are human" pages put a command on the clipboard and ask
// the visitor to paste it into Run or a terminal.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  const uncurry = Function.prototype.bind.bind(Function.prototype.call);
  const accessor = (object, name) => {
    const get = object && Object.getOwnPropertyDescriptor(object, name)?.get;
    return get ? uncurry(get) : null;
  };
  const selectionOf = window.getSelection.bind(window);
  const selectionText = uncurry(Selection.prototype.toString);
  const innerText = accessor(HTMLElement.prototype, 'innerText');
  const activeElement = accessor(Document.prototype, 'activeElement');
  const bodyOf = accessor(Document.prototype, 'body');
  const fields = [];
  const protos = [HTMLTextAreaElement.prototype, HTMLInputElement.prototype];
  for (let i = 0; i < protos.length; i++) {
    T.append(fields, {
      value: accessor(protos[i], 'value'),
      start: accessor(protos[i], 'selectionStart'),
      end: accessor(protos[i], 'selectionEnd')
    });
  }

  const COMMAND = /(powershell|pwsh|mshta|cmd(\.exe)?\s+\/[ck]|certutil|bitsadmin|rundll32|regsvr32|msiexec|wscript|cscript|curl\s|wget\s|\biex\b|invoke-expression|invoke-webrequest|\biwr\b|\birm\b|osascript|base64\s+(-d|--decode))/i;
  // Signs no install instruction needs: hidden windows, encoded payloads, "I am not a robot" comments.
  const DISGUISE = /(-w(indowstyle)?\s+h(idden)?\b|\s-e(nc|ncodedcommand)?\s+[a-z0-9+/=]{20,}|mshta(\.exe)?["']?\s+["']?https?:|#[^\n]*(robot|captcha|verif|human|cloudflare)|frombase64string|msiexec[^\n]*\/i\s*["']?https?:[^\n]*\/q)/i;
  // Fetching or running something from elsewhere.
  const REMOTE = /(https?:\/\/|\\\\[\w.-]+\\|\|\s*(sudo\s+)?(ba|z)?sh\b|\biex\b|invoke-expression)/i;

  const flat = (text) => N.lower(N.trim(N.replace(text, /\s+/g, ' ')));

  const onScreen = (command) => {
    const body = bodyOf(document);
    return !!body && N.indexOf(flat(`${innerText(body)}`), N.slice(flat(command), 0, 120)) >= 0;
  };

  /** A command the page wants pasted, as opposed to an install line it actually shows. */
  const hostile = (text) => {
    if (!T.guarding('clipboard') || !T.test(COMMAND, text)) return false;
    return T.test(DISGUISE, text) || (T.test(REMOTE, text) && !onScreen(text));
  };
  const blocked = (text) => T.report('clipboard', N.slice(text, 0, 300), false, false);

  const clipboard = window.Clipboard?.prototype;
  T.patch(clipboard, 'writeText', (target, thisArg, args) => {
    if (args.length === 0) return N.apply(target, thisArg, []);
    const text = `${args[0]}`;
    if (!hostile(text)) return N.apply(target, thisArg, [text]);
    blocked(text);
    return N.resolved(); // the page believes it worked, so it does not try another way
  });

  T.patch(clipboard, 'write', (target, thisArg, args) => {
    let text;
    try {
      text = args[0][0].getType('text/plain');
    } catch {
      return N.apply(target, thisArg, args);
    }
    const pass = () => N.apply(target, thisArg, args);
    return N.then(
      text,
      (blob) =>
        N.then(blob.text(), (value) => {
          if (!hostile(value)) return pass();
          blocked(value);
          return undefined;
        }),
      pass
    );
  });

  T.patch(window.DataTransfer?.prototype, 'setData', (target, thisArg, args) => {
    if (args.length < 2) return N.apply(target, thisArg, args);
    const type = `${args[0]}`;
    const value = `${args[1]}`;
    if (!T.test(/^text/i, type) || !hostile(value)) return N.apply(target, thisArg, [type, value]);
    blocked(value);
    return N.apply(target, thisArg, [type, '']);
  });

  // document.execCommand('copy') copies the selection without calling anything above.
  const selected = () => {
    const field = activeElement(document);
    for (let i = 0; field && i < fields.length; i++) {
      const value = T.read(fields[i].value, field);
      if (value !== undefined) return N.slice(value, T.read(fields[i].start, field) ?? 0, T.read(fields[i].end, field) ?? 0);
    }
    const selection = selectionOf();
    return selection ? selectionText(selection) : '';
  };
  T.listen(window, 'copy', (event) => {
    const text = selected();
    if (!hostile(text)) return;
    N.prevent(event);
    N.stop(event);
    blocked(text);
  });
})();
