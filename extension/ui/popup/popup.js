import { api, safe } from '../../shared/api.js';
import { mountPopup } from './view.js';

// ?tab=ID lets the popup be opened as a normal page (handy for testing and pinning).
const forced = Number(new URLSearchParams(location.search).get('tab'));
const [active] = forced ? [{ id: forced }] : await api.tabs.query({ active: true, currentWindow: true });

mountPopup(document.body, {
  send: (message) => safe(() => api.runtime.sendMessage({ tabId: active?.id, ...message })),
  openOptions: () => api.runtime.openOptionsPage(),
  copy: (text) => navigator.clipboard.writeText(text),
  requestAccess: () => api.permissions.request({ origins: ['<all_urls>'] }),
  close: () => !forced && window.close()
});
