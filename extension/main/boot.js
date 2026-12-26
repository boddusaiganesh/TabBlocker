// Private handshake with the isolated-world bridge, then remove every trace of the registry.
(() => {
  'use strict';
  const KEY = Symbol.for('tablock.boot');
  const T = window[KEY];
  if (!T) return;
  delete window[KEY];
  const { N } = T;

  const onDown = (event) => {
    const message = N.parse(N.detail(event));
    if (message.type === 'policy') T.policy = message.data;
  };

  const onOffer = (event) => {
    const offered = N.detail(event);
    if (T.token || typeof offered !== 'string') return;
    N.stop(event);
    T.token = offered;
    N.unlisten(document, 'tls-offer', onOffer, true);
    T.listen(document, 'tls-down-' + offered, onDown);
    N.dispatch(document, new N.CustomEvent('tls-accept'));
    const queued = T.queue;
    T.queue = [];
    for (let i = 0; i < queued.length; i++) T.emit(queued[i].type, queued[i].data);
  };

  // Works whichever world the browser happens to run first.
  N.listen(document, 'tls-offer', onOffer, true);
  N.dispatch(document, new N.CustomEvent('tls-ready'));
})();
