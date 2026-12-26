// <form target="_blank">, form.submit() and requestSubmit() interception.
(() => {
  'use strict';
  const T = window[Symbol.for('tablock.boot')];
  if (!T) return;
  const { N } = T;

  let scripted = false;

  const describe = (form, submitter) => {
    const attr = (own, fallback) => {
      const override = submitter ? N.getAttr(submitter, own) : null;
      return override ?? N.getAttr(form, fallback);
    };
    return {
      target: attr('formtarget', 'target') ?? T.baseTarget(),
      url: T.resolve(attr('formaction', 'action') || location.href),
      method: N.lower(attr('formmethod', 'method') || 'get')
    };
  };

  const hidden = (form) => !N.rectCount(N.rects(form));

  const onSubmit = (event) => {
    const form = N.target(event);
    if (T.tag(form) !== 'FORM') return;
    const info = describe(form, T.read(N.submitter, event));
    if (info.method === 'dialog') return;
    const userLink = event.isTrusted && !scripted && !hidden(form);
    if (!T.opensNew(info.target)) {
      if (userLink && (window === window.top || T.test(/^_(top|parent)$/i, info.target))) T.intend(info.url);
      return;
    }
    if (!T.judgeOpen('form', info.url, userLink, false)) N.prevent(event);
    else if (T.host(info.url) !== location.hostname && !T.isAuth(info.url) && !N.hasAttr(form, 'rel')) {
      N.setAttr(form, 'rel', 'noopener');
    }
  };

  T.listen(window, 'submit', onSubmit);
  // submit is not composed: a form inside a shadow root is only visible from that root.
  T.append(T.shadowHooks, (root) => N.listen(root, 'submit', onSubmit, true));

  // submit() fires no event, so it must be judged directly.
  T.patch(HTMLFormElement.prototype, 'submit', (target, thisArg, args) => {
    if (T.tag(thisArg) === 'FORM') {
      const info = describe(thisArg, null);
      if (info.method !== 'dialog' && T.opensNew(info.target) && !T.judgeOpen('form', info.url, false, false)) return undefined;
    }
    return N.apply(target, thisArg, args);
  });

  T.patch(HTMLFormElement.prototype, 'requestSubmit', (target, thisArg, args) => {
    scripted = true;
    try {
      return N.apply(target, thisArg, args);
    } finally {
      scripted = false;
    }
  });
})();
