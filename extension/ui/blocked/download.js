// Shown for a locked download that has no page to report it on. Unlike the redirect page, no website
// can open this one (it is not web-accessible), so its button may ask for the download itself.
import { api, safe } from '../../shared/api.js';
import { isWebUrl, hostOf } from '../../shared/domain.js';
import { loadAll } from '../../shared/store.js';
import { icon, brand } from '../icons.js';

const url = location.hash.slice(1);
const byId = (id) => document.getElementById(id);
byId('url').textContent = url;
byId('host').textContent = hostOf(url);
byId('icon').append(icon('download'));
byId('copy').prepend(icon('copy'));
byId('signature').append(brand());
loadAll().then(({ settings }) => (document.documentElement.dataset.theme = settings.theme));
byId('copy').onclick = () => navigator.clipboard.writeText(url);
byId('close').onclick = async () => api.tabs.remove((await api.tabs.getCurrent()).id);

byId('get').disabled = !isWebUrl(url);
byId('get').onclick = async () => {
  byId('get').disabled = true;
  const reply = await safe(() => api.runtime.sendMessage({ type: 'ui:download', url }));
  byId('said').textContent = reply?.ok ? 'Download started.' : 'The browser could not start this download.';
};
