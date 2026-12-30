// Monitor de Flota — public application shell only.
// Every release must increase APP_VERSION and FLOTA_APP_VERSION in index.html.
const APP_VERSION=73;
const PREFIX='flota-pwa-'+self.registration.scope+'-';
const CACHE=PREFIX+'app-v'+APP_VERSION;
const SHELL=new URL('./index.html',self.registration.scope).href;
const MARKER='const FLOTA_APP_VERSION='+APP_VERSION+';';
const STATIC=['./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./icons/apple-touch-icon.png','./icons/app-icon.svg','./vendor/gridstack-12.3.3.js','./vendor/gridstack-12.3.3.css'].map(path=>new URL(path,self.registration.scope).href);
async function versionMatches(response){return response.ok&&(await response.clone().text()).includes(MARKER)}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 // Stage the complete, matching release. A partial or CDN-stale deployment is never activated.
 const url=new URL(SHELL);url.searchParams.set('_flota_release',String(APP_VERSION));
 const response=await fetch(url.href,{cache:'reload'});
 if(!await versionMatches(response))throw Error('La versión del HTML todavía no coincide con el servicio.');
 const cache=await caches.open(CACHE);
 await cache.addAll(STATIC.map(url=>new Request(url,{cache:'reload'})));
 await cache.put(SHELL,response);
 // Subsequent versions wait for the user's confirmation. First installation activates normally.
})()));
self.addEventListener('message',event=>{
 if(event.data?.type==='flota-get-version'&&event.ports?.[0])event.ports[0].postMessage({type:'flota-version',version:APP_VERSION});
 else if(event.data?.type==='flota-activate-update')event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||request.headers.has('authorization')||request.headers.has('apikey'))return;
 const base=new URL('./',self.registration.scope).href;
 if(request.mode==='navigate'&&(url.href.split('?')[0]===SHELL||url.href.split('?')[0]===base)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE);
   // An explicit update uses the validated, precached bytes instead of a possibly stale HTTP cache.
   if(url.searchParams.get('_flota_update')===String(APP_VERSION)){
    const staged=await cache.match(SHELL);if(staged)return staged;
   }
   try{const response=await fetch(request,{cache:'no-store'});if(await versionMatches(response)){await cache.put(SHELL,response.clone());return response}if(!response.ok){const staged=await cache.match(SHELL);if(staged)return staged}return response}
   catch{return cache.match(SHELL)}
  })());return;
 }
 if(STATIC.includes(url.href))event.respondWith((async()=>{const cache=await caches.open(CACHE);const stored=await cache.match(request);return stored||fetch(request)})());
});

// Native Web Push: works without an open application window.
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let data={};try{data=event.data?event.data.json():{}}catch{}
  if(data.kind==='flota_recordatorio'&&typeof data.key==='string'&&data.key.startsWith('check68/')&&data.key.length<300){
   await self.registration.showNotification(String(data.title||'Verificación de actividad').slice(0,140),{
    body:String(data.body||'¿La actividad sigue en proceso? Toca para responder.').slice(0,300),
    icon:new URL('./icons/icon-192.png',self.registration.scope).href,badge:new URL('./icons/icon-192.png',self.registration.scope).href,
    tag:'flota-reminder-'+data.key,data:{type:'flota-open-reminder',key:data.key,due:data.due},vibrate:[100,60,100],renotify:false
   });return;
  }
  if(data.kind==='flota_relevo'&&typeof data.id==='string'&&/^[0-9a-f-]{36}$/i.test(data.id)){
   await self.registration.showNotification('Cambio de turno · Supervisión',{body:String(data.body||'Tienes un relevo pendiente.').slice(0,300),icon:new URL('./icons/icon-192.png',self.registration.scope).href,badge:new URL('./icons/icon-192.png',self.registration.scope).href,tag:'flota-supervisor-'+data.id,data:{type:'flota-open-supervisor'},vibrate:[100,60,100],renotify:false});
   for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'flota-supervisor-received'});return;
  }
  if(!['flota_alerta','flota_prueba'].includes(data.kind))return;
  const test=data.kind==='flota_prueba',green=data.estado==='reactivado'||data.semaforo==='verde',yellow=!green&&data.semaforo==='amarillo';
  const title=test?'Flota / Control':(typeof data.title==='string'&&data.title.trim()?data.title.slice(0,140):(green?(data.estado==='reactivado'?'🟢 OPERATIVO':'🟢 EN RESERVA'):yellow?'🟡 PARADA AMARILLA':'🔴 FUERA DE SERVICIO'));
  const body=test?'Notificaciones del teléfono activadas correctamente.':(typeof data.body==='string'&&data.body.trim()?data.body.slice(0,600):'Abre Flota / Control para consultar el equipo.');
  await self.registration.showNotification(title,{
   body,
   icon:new URL('./icons/icon-192.png',self.registration.scope).href,
   badge:new URL('./icons/icon-192.png',self.registration.scope).href,
   tag:test?'flota-test':'flota-alert-'+String(data.id||'').slice(0,80),
   data:{type:'flota-open-alerts'},vibrate:green?[130,70,130]:yellow?[120,80,120]:[180,80,180]
  });
  if(!test){for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'flota-alert-received'});}
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();event.waitUntil((async()=>{
  const reminder=event.notification.data?.type==='flota-open-reminder',supervisor=event.notification.data?.type==='flota-open-supervisor';
  const target=new URL(supervisor?'./index.html?relevo=1':reminder?'./index.html?recordatorio=1':'./index.html?alertas=1',self.registration.scope).href;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(c=>c.url.startsWith(self.registration.scope));
  if(existing){try{await existing.focus();existing.postMessage({type:supervisor?'flota-open-supervisor':reminder?'flota-open-reminder':'flota-open-alerts'});return}catch{}}
  await self.clients.openWindow(target);
 })());
});
