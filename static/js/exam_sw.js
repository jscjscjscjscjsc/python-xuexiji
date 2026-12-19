'use strict';
const store='pymaster-exam-v1';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
  const page=event.source?.url;
  if(!page||!/^\/work\/[a-f0-9]{40}$/.test(new URL(page).pathname))return;
  event.waitUntil((async()=>{
    const cache=await caches.open(store);
    if(!(await cache.match(page))){
      const r=await fetch(page,{cache:'no-store'});
      if(r.ok&&r.headers.get('content-type')?.includes('text/html'))await cache.put(page,r);
    }
    const keys=await cache.keys();
    for(const key of keys.slice(0,-6))await cache.delete(key);
  })());
});
self.addEventListener('fetch',event=>{
  const r=event.request,u=new URL(r.url);
  if(r.method!=='GET'||r.mode!=='navigate'||u.origin!==location.origin||!/^\/work\/[a-f0-9]{40}$/.test(u.pathname))return;
  event.respondWith((async()=>{
    const cache=await caches.open(store);
    const saved=await cache.match(r.url,{ignoreVary:true});
    if(saved&&!self.navigator.onLine)return saved;
    try{
      const reply=await fetch(r,{signal:AbortSignal.timeout(5000)});
      if(!reply.ok && reply.status>=500 && saved)return saved;
      if(reply.ok)await cache.put(r.url,reply.clone()).catch(()=>{});
      return reply;
    }catch{return saved||Response.error()}
  })());
});