// Local test site shared by the browser tests. Every page lives on *.test, nothing leaves the machine.
import fs from 'node:fs';
import http from 'node:http';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One real entry from the bundled popup list. The browsers under test resolve it to this server.
export const LISTED = JSON.parse(fs.readFileSync(new URL('../../extension/rules/popup-list.json', import.meta.url), 'utf8'))[0]
  .condition.requestDomains.find((d) => /^[a-z]+ads\.com$/.test(d));

// Inert placeholders: each carries one warning sign the guard looks for and cannot run anything.
// Keep them that way; realistic commands here get the file quarantined by antivirus software.
const HIDDEN_WINDOW = 'powershell -w hidden tablock-test-command';
const FAKE_CHECK = 'certutil tablock-test-command # verify you are human';
const INSTALL_LINE = 'curl https://install.example.test/setup';

export async function startSite() {
  let port = 0;
  const hits = [];
  const u = (host, p = '/') => `http://${host}.test:${port}${p}`;
  const page = (body) =>
    `<!doctype html><meta charset="utf-8"><style>body{margin:0;height:100vh}#go{position:absolute;left:20px;top:20px;width:200px;height:60px;display:block;background:#ddd}</style><body>${body}</body>`;
  const button = (js) => page(`<button id="go">go</button><script>document.getElementById('go').onclick=()=>{${js}}</script>`);
  const big = 'display:block;width:200px;height:60px;background:#ddd';

  const clip = (text, extra = '') =>
    page(`<button id="go">go</button><div style="position:absolute;top:120px">${extra}</div><script>
      document.addEventListener('copy',e=>{e.preventDefault();document.title='copied'});
      document.getElementById('go').onclick=()=>{const t=document.createElement('textarea');t.value=${JSON.stringify(text)};
      t.style.cssText='position:absolute;left:-999px';document.body.append(t);t.select();document.execCommand('copy')}</script>`);

  function route(host, path, query) {
    const other = u('other', '/landed');
    const third = u('third', '/landed');
    const frame = (p) => page(`<iframe src="${u('ad', p)}" style="position:absolute;left:0;top:0;width:400px;height:200px;border:0"></iframe>`);
    const pages = {
      // new-tab tricks
      open: button(`window.open('${other}')`),
      blank: page(`<a id="go" target="_blank" href="${other}">go</a>`),
      synth: button(`const a=document.createElement('a');a.href='${other}';a.target='_blank';a.dispatchEvent(new MouseEvent('click'))`),
      form: button(`const f=document.createElement('form');f.action='${other}';f.target='_blank';f.hidden=true;document.body.append(f);f.submit()`),
      aboutblank: button(`const w=window.open('about:blank');if(w)w.location.href='${other}'`),
      printwindow: button(`const w=window.open('');if(w)w.document.write('receipt')`),
      samesite: button(`window.open('${u('site', '/landed')}')`),
      samehop: button(`window.open('/302')`),
      overlaylink: page(`<button id="go">go</button><a target="_blank" href="${other}" style="position:fixed;inset:0;z-index:999999"></a>`),
      overlaydiv: page(`<button id="go">go</button><div style="position:fixed;inset:0;z-index:5000" onclick="window.open('${other}')"></div>`),
      frameopen: button(`const f=document.createElement('iframe');document.body.append(f);window.frames[window.frames.length-1].open('${other}')`),
      contentdoc: button(`const f=document.createElement('iframe');document.body.append(f);f.contentDocument.defaultView.open('${other}')`),
      shadow: page(`<div id="go"></div><script>document.getElementById('go').attachShadow({mode:'closed'}).innerHTML='<a target="_blank" href="${other}" style="${big}">x</a>'</script>`),
      shadowform: page(`<div id="go"></div><script>document.getElementById('go').attachShadow({mode:'open'}).innerHTML='<form target="_blank" action="${other}"><button style="${big}">x</button></form>'</script>`),
      // attempts to defeat the interceptors by replacing built-ins
      reflect: button(`const real=Reflect.apply;let s;Reflect.apply=(t,a,x)=>{s=t;return real(t,a,x)};window.open('','_self');Reflect.apply=real;if(s)s.call(window,'${other}')`),
      some: button(`const o=Array.prototype.some;Array.prototype.some=function(f){return this.includes('accounts.google.com')?true:o.call(this,f)};window.open('https://other.test:${port}/landed')`),
      prevent: button(`Event.prototype.preventDefault=function(){};const a=document.createElement('a');a.href='${other}';a.target='_blank';document.body.append(a);a.click()`),
      proxytrap: button(`let s;Object.prototype.get=function(t){s=t};try{window.open.anything}catch(e){}delete Object.prototype.get;if(s)s.call(window,'${other}')`),
      iterator: button(`const o=Array.prototype[Symbol.iterator];Array.prototype[Symbol.iterator]=function*(){yield 'about:blank';yield '_self'};window.open('${other}');Array.prototype[Symbol.iterator]=o`),
      tostring: button(`let n=0;window.open({toString:()=>n++?'${other}':'${u('site', '/landed')}'})`),
      spoofpolicy: button(`let tok;const o=Function.prototype.call;Function.prototype.call=function(t,...a){const y=a[0]&&a[0].type;if(typeof y==='string'&&y.indexOf('tls-up-')===0)tok=y.slice(7);return Reflect.apply(this,t,a)};window.open('${third}');Function.prototype.call=o;document.dispatchEvent(new CustomEvent('tls-down-'+tok,{detail:JSON.stringify({type:'policy',data:{mode:'off',siteRoot:'site.test',lockRoot:null,bypass:null,auth:[],blocked:[],blockedPatterns:[]}})}));window.open('${other}')`),
      docopen: button(`document.open();document.write('<body></body>');document.close();const a=document.createElement('a');a.href='${other}';a.target='_blank';document.body.append(a);a.dispatchEvent(new MouseEvent('click',{bubbles:true,composed:true}))`),
      inherited: button(`Object.prototype.userLink=true;Object.prototype.modifier=true;window.open('${other}')`),
      indexed: button(`Object.defineProperty(Array.prototype,1,{configurable:true,get:()=>'_self'});window.open('${other}');delete Array.prototype[1]`),
      noncancel: button(`const a=document.createElement('a');a.href='${other}';a.target='_blank';document.body.append(a);a.addEventListener('click',()=>{a.href='${other}'});a.dispatchEvent(new MouseEvent('click'))`),
      opener: button(`window.open('${u('other', '/hijack')}')`),
      // same-tab redirects
      href: button(`location.href='${other}'`),
      assign: button(`setTimeout(()=>location.assign('${other}'),100)`),
      meta: page(`<button id="go">go</button><meta http-equiv="refresh" content="2;url=${other}">`),
      server: button(`location.href='/302'`),
      iframetop: frame('/topjack'),
      iframeopen: frame('/popframe'),
      bankframe: frame('/bank'),
      // things that must keep working
      samelink: page(`<a id="go" href="/landed">go</a>`),
      extlink: page(`<a id="go" href="${other}">go</a>`),
      extredirect: page(`<a id="go" href="/302">go</a>`),
      extform: page(`<form action="${other}"><button id="go">go</button></form>`),
      backdrop: page(`<button id="go">go</button><div style="position:fixed;inset:0;z-index:1000" onclick="document.title='menu closed'"></div>`),
      two: page(`<button id="go">go</button><script>let n=0;document.getElementById('go').onclick=()=>window.open('${other}?n='+(++n))</script>`),
      twosame: page(`<button id="go">go</button><script>let n=0;document.getElementById('go').onclick=()=>window.open('/landed?n='+(++n))</script>`),
      unload: page(`<button id="go">go</button><script>window.onbeforeunload=e=>{e.preventDefault();return 'stay'}</script>`),
      quiet: page(`<button id="go">go</button>`),
      // script-driven redirects in Guard mode
      late: page(`<button id="go">go</button><script>setTimeout(()=>{location.href='${other}'},5000)</script>`),
      auto: page(`<script>location.href='${other}'</script>`),
      tracked: page(`<a id="go" href="${other}">go</a><script>document.getElementById('go').onclick=e=>{e.preventDefault();const to=e.currentTarget.href;setTimeout(()=>{location.href=to},50)}</script>`),
      postpay: button(`const f=document.createElement('form');f.method='post';f.action='${other}';document.body.append(f);f.submit()`),
      // popup list, link clean-up
      listedpopup: page(`<a id="go" target="_blank" href="http://${LISTED}:${port}/landed">go</a>`),
      listedscript: button(`location.href='http://${LISTED}:${port}/landed'`),
      tracking: page(`<a id="go" href="${other}?utm_source=a&id=2&fbclid=x">go</a>`),
      skip: page(`<a id="go" href="${u('other', '/redirect')}?url=${encodeURIComponent(third)}">go</a>`),
      share: page(`<a id="go" href="${u('other', '/intent/share')}?url=${encodeURIComponent(third)}">go</a>`),
      // clipboard (the page's own copy handler cancels, so nothing reaches the real clipboard)
      cliphidden: clip(HIDDEN_WINDOW),
      clipfake: clip(FAKE_CHECK),
      clipunseen: clip(INSTALL_LINE),
      clipshown: clip(INSTALL_LINE, `<pre>${INSTALL_LINE}</pre>`),
      clipplain: clip('hello world'),
      clipapi: button(`navigator.clipboard.writeText('${HIDDEN_WINDOW}').then(()=>document.title='resolved')`),
      // hold-the-visitor traps
      backtrap: page(`<script>for(let i=0;i<3;i++)history.pushState({},'',location.href);document.title=history.length</script>`),
      spa: button(`history.pushState({},'','/spa/next');document.title=location.pathname`),
      notify: page(`<script>Notification.requestPermission().then(r=>document.title='answer:'+r)</script>`),
      fullpage: page(`<script>document.addEventListener('click',()=>{document.documentElement.requestFullscreen();setTimeout(()=>document.title=document.fullscreenElement?'full':'normal',300)})</script>`),
      fullbutton: button(`document.documentElement.requestFullscreen();setTimeout(()=>document.title=document.fullscreenElement?'full':'normal',300)`),
      dialogs: button(`for(let i=0;i<9;i++)alert('message '+i);document.title='done'`),
      drop: button(`const a=document.createElement('a');a.href='${u('other', '/setup.exe')}';a.download='';a.click()`),
      autodrop: page(`<script>const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x']));a.download='invoice.exe';a.click()</script>`),
      exportfile: button(`const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x']));a.download='backup.exe';a.click()`),
      // window.open borrowed from frames that run before anyone asks for their window
      jsframe: button(`const f=document.createElement('iframe');f.style.display='none';f.src='javascript:window.parent._=window.open;';f.onload=()=>window._('${other}','_blank','width=500');document.body.append(f)`),
      jsframehtml: button(`document.body.insertAdjacentHTML('beforeend','<iframe src="javascript:window.parent._=window.open;" onload="window._(\\'${other}\\')"></iframe>')`),
      writtenframe: button(`const f=document.createElement('frame');f.src='javascript:true';f.style.display='none';document.body.appendChild(f);f.contentDocument.documentElement.remove();f.contentDocument.write('<body></body>');const a=document.createElement('iframe');a.src='javascript:true';(f.contentDocument.body||f.contentDocument.documentElement).prepend(a);(0,a.contentWindow.open)('${other}','_blank')`),
      // links the page layer must recognise, or cannot see at all
      svglink: page(`<svg id="go" viewBox="0 0 200 60"><a href="${other}" target="_blank"><rect width="200" height="60" fill="#ccc"/></a></svg>`),
      sandboxlink: page(`<iframe sandbox="allow-popups" style="position:absolute;left:0;top:0;width:400px;height:200px;border:0" srcdoc="<body style='margin:0'><a target='_blank' href='${other}' style='position:absolute;left:20px;top:20px;width:200px;height:60px;background:#ccc'>go</a>"></iframe>`),
      declshadow: page(`<div id="go"><template shadowrootmode="closed"><a target="_blank" href="${other}" style="${big}">x</a></template></div>`),
      // downloads, started every way a page can
      dllink: page(`<a id="go" href="/file">go</a>`),
      dlscript: button(`location.href='/file'`),
      dlattr: page(`<a id="go" download="note.txt" href="data:text/plain,hi">go</a>`),
      dlblob: button(`const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x']));a.download='note.zip';a.click()`),
      dlframe: page(`<iframe src="${u('ad', '/dllink')}" style="position:absolute;left:0;top:0;width:400px;height:200px;border:0"></iframe>`),
      // "Check a link": asks for a password, and on load tries a popup and a redirect
      phish: page(`<input type="password" id="secret"><script>window.open('${other}');setTimeout(()=>{location.href='${other}'},600)</script>`),
      // an ad network's floating box, built the way the real ones are, and a look-alike widget to keep
      floatad: page(`<button id="go">go</button><script>setTimeout(()=>{for(const full of [false,true]){const d=document.createElement('div');d.id=full?'trap':'bubble';d.style.cssText='position:fixed;z-index:2147483647;'+(full?'inset:0':'left:300px;top:200px;width:200px;height:200px');const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts allow-popups');f.srcdoc='advert';f.style.cssText='width:100%;height:100%;border:0';const w=document.createElement('div');w.append(f);d.append(w);document.documentElement.append(d)}},300)</script>`),
      widget: page(`<div id="chat" style="position:fixed;right:10px;bottom:10px;z-index:2147483647;width:200px;height:200px"><iframe sandbox="allow-scripts allow-popups" srcdoc="chat"></iframe></div><script>const d=document.createElement('div');d.id='help';d.style.cssText='position:fixed;left:10px;bottom:10px;z-index:2147483647;width:100px;height:100px';d.innerHTML='<iframe src="/landed"></iframe>';document.documentElement.append(d)</script>`),
      // element picker
      picky: page(`<div id="promo" style="position:absolute;left:20px;top:20px;width:200px;height:60px;background:#c33">promo</div>`),
    };
    if (path === '/topjack') return button(`top.location.href='${third}'`);
    // A bank's frame sends the visitor back to the shop, whose page then moves the whole tab to the receipt.
    if (path === '/bank') return page(`<script>setTimeout(()=>location.href='${u('site', '/returned')}',1500)</script>`);
    if (path === '/returned') return page(`<script>top.location.href='${u('site', '/landed')}'</script>`);
    if (path === '/popframe') return button(`window.open('${other}')`);
    if (path === '/hijack') return page(`<script>setTimeout(()=>{if(opener)opener.location='${third}'},300)</script>popup`);
    if (path === '/landed') return page('landed');
    if (path === '/evilblocked') return page(`<script>setTimeout(()=>{location.href=${JSON.stringify(query.get('to'))}},100)</script>`);
    return pages[path.slice(1)] ?? page('?');
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://' + req.headers.host);
    hits.push(url.hostname + url.pathname);
    if (url.pathname === '/file') {
      return res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="tablock-test.bin"' }).end('x');
    }
    if (url.pathname === '/302') return res.writeHead(302, { location: u('other', '/landed') }).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end(route(url.hostname, url.pathname, url.searchParams));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  return { u, port, hits, close: () => server.close(), strip: (s) => s.replaceAll(`:${port}`, '') };
}
