import { api } from '../../shared/api.js';
import { isWebUrl } from '../../shared/domain.js';

const url = location.hash.slice(1);
const byId = (id) => document.getElementById(id);
byId('url').textContent = url;
byId('proceed').disabled = true;
byId('back').onclick = () => (history.length > 1 ? history.back() : window.close());
byId('copy').onclick = () => navigator.clipboard.writeText(url);
byId('proceed').onclick = async () => {
  const tab = await api.tabs.getCurrent();
  await api.runtime.sendMessage({ type: 'ui:proceed', tabId: tab.id, url });
};

// "Open once" stays off inside a frame (clickjacking) and in tabs TabLock is not guarding, since
// any website can link to this page with a URL of its choosing.
if (isWebUrl(url) && window === window.top) {
  const tab = await api.tabs.getCurrent();
  const reply = await api.runtime.sendMessage({ type: 'ui:canProceed', tabId: tab.id });
  byId('proceed').disabled = !reply?.ok;
}
