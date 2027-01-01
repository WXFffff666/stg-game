// Build-injected, verified offline shell. Navigation is always network-first.
// The versioned cache contains only assets from this build and never user saves.
const entries = self.__WB_MANIFEST;
const root = new URL('./', self.location.href);
const index = entries.find(e => e.url === 'index.html');
const VERSION = index?.revision || 'unknown';
const PREFIX = 'stg-shell-';
const CACHE = PREFIX + VERSION;
const META='stg-complete-shell-v1';
const marker = name => new URL('__stg_shell_complete__/'+name,root).href;
const known = new Map(entries.map(e => [new URL(e.url,root).pathname, new URL(e.url,root).href]));
const digests = new Map(entries.map(e => [new URL(e.url,root).pathname,e.revision]));
const entryScript = entries.find(e=>/^assets\/index-[\w-]+\.js$/.test(e.url))?.url;
async function matchesBuild(response,url) {
  const expected=digests.get(url.pathname);if(!expected)return true;
  if(contentKind(url)==='html'){
    const html=await response.clone().text();
    const refs=[...html.matchAll(/(?:src|href)=["']([^"']*assets\/[^"']+\.(?:js|css))["']/gi)].map(m=>new URL(m[1],root).pathname);
    return !!entryScript&&html.includes(entryScript)&&refs.length>0&&refs.every(path=>known.has(path));
  }
  if(!/^[a-f0-9]{64}$/.test(expected))return false;
  const hash=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
  return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')===expected;
}
const indexURL = new URL('index.html',root).href;
const oldCache = name => /^stg-game-v\d+$/.test(name) || name === 'workbox-precache-v2-' + root.href || name.startsWith(PREFIX);
const contentKind = url => /\.m?js$/i.test(url.pathname)?'js':/\.css$/i.test(url.pathname)?'css':/\.html?$/i.test(url.pathname)||url.pathname===root.pathname?'html':/\.json$/i.test(url.pathname)?'json':/\.(png|ico|svg|jpg|jpeg|webp)$/i.test(url.pathname)?'image':null;
async function valid(response, url, kind=contentKind(url)) {
  if (!response?.ok || response.type === 'opaque') return false;
  const ct = (response.headers.get('content-type')||'').toLowerCase();
  if (kind==='js' || kind==='css') {
    if (kind==='js' ? !/(javascript|ecmascript)/.test(ct) : !ct.includes('text/css')) return false;
    // Historical Pages wildcard mislabelled HTML as JavaScript. Inspect actual bytes too.
    const sample=(await response.clone().text()).trimStart();
    return !!sample && !sample.startsWith('<');
  }
  if (kind==='html') return ct.includes('text/html') && /<!doctype html|<html[\s>]/i.test((await response.clone().text()).slice(0,1024));
  if (kind==='json') {if(!ct.includes('json'))return false;try{await response.clone().json();return true}catch{return false}}
  if (kind==='image') {if(!ct.startsWith('image/'))return false;const bytes=new Uint8Array(await response.clone().arrayBuffer());return bytes.length>8 && (/\.svg$/i.test(url.pathname)?/<svg\b/i.test(new TextDecoder().decode(bytes.slice(0,500))):!new TextDecoder().decode(bytes.slice(0,16)).trimStart().startsWith('<'));}
  return true;
}
async function fetchValid(url, kind, allowRetry=true) {
  for(let attempt=0;attempt<(allowRetry?2:1);attempt++){
    const requested=new URL(url===indexURL?root.href:url);if(attempt)requested.searchParams.set('stg-asset-recovery',VERSION);
    try{const r=await fetch(requested,{cache:'reload',credentials:'same-origin'});if(await valid(r,new URL(url),kind)&&await matchesBuild(r,new URL(url)))return r;}catch{}
  }
  throw Error('STG invalid or unavailable asset: '+new URL(url).pathname);
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  try{const assets=[...known.values()];for(let i=0;i<assets.length;i+=6)await Promise.all(assets.slice(i,i+6).map(async url=>{if(await getCached(url))return;const r=await fetchValid(url);await cache.put(url,r);}));}
  catch(error){/* Another install may share this generation; never delete its cache. */throw error;}
  await (await caches.open(META)).put(marker(CACHE),new Response('complete'));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  // Only completed generations may be pruned. An installing worker can populate
  // the next generation concurrently; deleting an incomplete cache risks erasing it.
  const meta=await caches.open(META);const completed=[];
  for(const name of (await caches.keys()).filter(n=>n.startsWith(PREFIX)&&n!==CACHE))if(await meta.match(marker(name)))completed.push(name);
  for(const name of completed.slice(0,-1)){await caches.delete(name);await meta.delete(marker(name));}
  await self.clients.claim();
})()));
async function standaloneHTML(response) {
  // Pages redirects /index.html to /. A cached redirected Response cannot be returned
  // for Chromium's manual-mode navigation, even if its body is perfectly valid.
  // Rebuild the HTML response from decoded bytes; no redirected URL or encoding survives.
  const headers=new Headers(response.headers);
  for(const h of ['content-encoding','content-length','transfer-encoding','content-range'])headers.delete(h);
  return new Response(await response.arrayBuffer(),{status:response.status,statusText:response.statusText,headers});
}
async function getCached(url,kind) {
  const cache=await caches.open(CACHE);const current=await cache.match(url);
  if(await valid(current,new URL(url),kind)&&await matchesBuild(current,new URL(url)))return current;
  return null; // Leave existing bytes alone; validated online fetch replaces them atomically.
}
self.addEventListener('message',event=>{if(event.data?.type==='STG_SHELL_VERSION'&&event.ports[0])event.ports[0].postMessage({version:VERSION,kind:'stg-shell'});});
self.addEventListener('fetch',event=>{
  const request=event.request;if(request.method!=='GET')return;
  const url=new URL(request.url);if(url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return;
  if(request.mode==='navigate'){
    event.respondWith((async()=>{
      try{const online=await fetch(request,{cache:'no-store'});if(await valid(online,url,'html'))return online.redirected?await standaloneHTML(online):online;if(online.status===404)return online;}catch{}
      const fallback=await getCached(indexURL,'html');return fallback?await standaloneHTML(fallback):new Response('Star Domain is offline; reconnect and retry.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    })());return;
  }
  const canonical=known.get(url.pathname),kind=contentKind(url);
  if(!canonical && !kind)return;
  event.respondWith((async()=>{
    if(canonical){const cached=await getCached(canonical,kind);if(cached)return cached;}
    // Unknown legacy hash: allow previous verified cache (never a cached HTML fallback).
    if(!canonical && (kind==='js'||kind==='css'))for(const name of (await caches.keys()).filter(oldCache).reverse()){
      const cache=await caches.open(name);let candidate=await cache.match(request);
      // Workbox's versioned precache key appends __WB_REVISION__ for some non-hashed assets.
      if(!candidate){const key=(await cache.keys()).find(k=>new URL(k.url).pathname===url.pathname);if(key)candidate=await cache.match(key);}
      if(await valid(candidate,url,kind))return candidate;
    }
    try{const r=await fetchValid(canonical||url.href,kind);if(canonical)await (await caches.open(CACHE)).put(canonical,r.clone());return r;}
    catch{return new Response('Static resource unavailable',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
  })());
});
