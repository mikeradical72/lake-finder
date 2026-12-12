/* Lake Finder service worker: offline app shell + bundled data. Live map/API requests go to the network. */
const CACHE='lake-finder-v1';
const SHELL=['./','index.html','style.css','app.js','manifest.webmanifest','vendor/leaflet/leaflet.js','vendor/leaflet/leaflet.css','icons/icon-192.png','icons/icon-512.png','data/lakes.json','data/mn_access.geojson','data/nd_access.geojson'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return; // live data: network only
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>{
    const net=fetch(e.request).then(r=>{if(r&&r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));}return r;}).catch(()=>hit);
    return hit||net;
  }));
});
