// Monitor de Flota — public application shell only.
const PREFIX='flota-pwa-'+self.registration.scope+'-';
const CACHE=PREFIX+'d7e3db89260c';
const SHELL=new URL('./index.html',self.registration.scope).href;
const STATIC=['./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./icons/apple-touch-icon.png','./icons/app-icon.svg'].map(path=>new URL(path,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll([SHELL,...STATIC].map(url=>new Request(url,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||request.headers.has('authorization')||request.headers.has('apikey'))return;
 const base=new URL('./',self.registration.scope).href;
 if(request.mode==='navigate'&&(url.href.split('?')[0]===SHELL||url.href.split('?')[0]===base)){
  event.respondWith((async()=>{try{return await fetch(request,{cache:'no-store'})}catch{return (await caches.open(CACHE)).match(SHELL)}})());return;
 }
 if(STATIC.includes(url.href))event.respondWith((async()=>{const cache=await caches.open(CACHE);const stored=await cache.match(request);return stored||fetch(request)})());
});
