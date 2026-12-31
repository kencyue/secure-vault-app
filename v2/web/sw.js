const CACHE='secure-vault-shell-v2-6';
const ASSETS=['/','/index.html','/style.css','/app.mjs','/crypto.mjs','/model.mjs','/passkey.mjs','/cache.mjs','/native.mjs','/native-config.mjs','/argon2.umd.min.js','/sortable.min.js','/manifest.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('secure-vault-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==self.location.origin||u.search||!ASSETS.includes(u.pathname))return;
  // Never cache API responses, credentials or encrypted vault records; only the static app shell.
  e.respondWith(fetch(e.request,{cache:'no-store'}).then(async r=>{if(r.ok){const c=await caches.open(CACHE);await c.put(e.request,r.clone())}return r}).catch(()=>caches.match(e.request).then(r=>r||Response.error())));
});
