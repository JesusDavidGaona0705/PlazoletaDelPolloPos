/* Service worker: abre la app desde la copia guardada, sin esperar a la red y también sin internet.
   - Cada versión guarda TODOS sus archivos juntos en su propia caché; HTML, JS y CSS salen siempre
     de esa misma versión y nunca se mezclan. Si falla un archivo, la versión nueva no se instala.
   - La versión nueva se instala por detrás y espera; js/pwa.js decide cuándo activarla.
   - Hay que subir VERSION en cada publicación: si no, los equipos siguen con la copia anterior.
   - No toca las conexiones a Firebase ni las mediciones de Vercel. */
const VERSION='pollo-pos-2.16.0';
const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-64.png',
  'icons/apple-touch-icon.png',
  'js/storage.js',
  'js/config.js',
  'js/security.js',
  'js/utils.js',
  'js/pwa.js',
  'js/receipt-assets.js',
  'vendor/qr/qrcode.js',
  'vendor/html-to-image/html-to-image.js',
  'js/cloud.js',
  'js/app/core.js',
  'js/app/categories.js',
  'js/app/auth.js',
  'js/app/products.js',
  'js/app/sell.js',
  'js/app/sales.js',
  'js/app/chickens.js',
  'js/app/cash.js',
  'js/app/shifts.js',
  'js/app/transfers.js',
  'js/app/backup.js',
  'js/app/clients.js',
  'js/app/receipt.js',
  'js/app/tables.js',
  'js/app/reports.js',
  'js/app/forecast.js',
  'js/app/sound.js',
  'sounds/venta.mp3',
  'js/main.js',
  'icons/logo-plazoleta.png',
  'vendor/lucide/icons.css',
  'vendor/geist/geist.css',
  'vendor/geist/geist-latin-wght-normal.woff2',
  'vendor/geist/geist-latin-ext-wght-normal.woff2',
  'vendor/geist/geist-mono-latin-wght-normal.woff2',
  'vendor/firebase/firebase-app-compat.js',
  'vendor/firebase/firebase-database-compat.js',
  'vendor/firebase/firebase-auth-compat.js',
];
const CDN_HOSTS=['cdnjs.cloudflare.com','cdn.jsdelivr.net','www.gstatic.com'];
/* addAll es todo o nada; cache:'reload' evita guardar una copia vieja de la caché del navegador */
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(PRECACHE.map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('pollo-pos-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
/* La página pide activar: con `v` solo si ya está usando esta misma versión; sin `v`, siempre */
self.addEventListener('message',e=>{const d=e.data||{};if(d.activar&&(!d.v||VERSION==='pollo-pos-'+d.v))self.skipWaiting()});
self.addEventListener('fetch',e=>{
 const req=e.request;if(req.method!=='GET')return;
 const url=new URL(req.url),mine=url.origin===self.location.origin,cdn=CDN_HOSTS.includes(url.hostname);
 if(!mine&&!cdn)return;
 if(mine&&url.pathname.startsWith('/_vercel/'))return;
 const base=new URL('./',self.location).pathname,nav=req.mode==='navigate';
 const home=nav&&(url.pathname===base||url.pathname===base+'index.html');
 e.respondWith((async()=>{const cache=await caches.open(VERSION);
  /* Safari pide el audio por partes y no acepta la copia entera: primero la red */
  if(req.headers.has('range')){try{return await fetch(req)}catch(err){return (await cache.match(req.url))||Response.error()}}
  const hit=await cache.match(home?'index.html':req);if(hit)return hit;
  try{const res=await fetch(req);if(cdn&&(res.ok||res.type==='opaque'))cache.put(req,res.clone());return res}
  catch(err){return (nav&&await cache.match('index.html'))||Response.error()}})())});
