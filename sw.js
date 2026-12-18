// Mở app tức thì: lấy bản đã lưu trên máy trước, đồng thời tải bản mới ở nền.
// Có bản mới (trang hoặc file JS đổi) → báo trang hiện thanh "Có bản cập nhật mới · Tải lại".
const C='wh-v3';
self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const tell=()=>self.clients.matchAll({type:'window'}).then(cs=>cs.forEach(c=>c.postMessage({t:'wh-update'})));
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  const nav=r.mode==='navigate';
  const key=nav?new Request(u.origin+u.pathname):r;   // trang: bỏ ?v=… để luôn dùng chung một bản
  e.respondWith((async()=>{
    const cache=await caches.open(C),hit=await cache.match(key);
    const net=fetch(r,{cache:'no-cache'}).then(async res=>{
      if(res.ok&&res.type==='basic'){
        const old=hit&&hit.headers.get('etag'),neu=res.headers.get('etag');
        await cache.put(key,res.clone());
        if(hit&&(nav||/\.(js|html)$/.test(u.pathname))&&(old&&neu?old!==neu:hit.headers.get('last-modified')!==res.headers.get('last-modified')))tell();
      }
      return res;
    });
    if(hit){e.waitUntil(net.catch(()=>{}));return hit}
    return net.catch(()=>caches.match(key,{ignoreSearch:true}).then(x=>x||Response.error()));
  })());
});
