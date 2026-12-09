/* Observe only successful catalog responses during an explicitly opened restaurant
   website session. Never replay requests, read auth headers, cookies or storage. */
(() => {
 if (window.top!==window || window.__parabyteCatalogCapture) return;
 window.__parabyteCatalogCapture=true;
 const source=location.hostname==='rostics.ru'?'rs':/^(www\.)?burgerkingrus\.ru$/.test(location.hostname)?'bk':null;
 if(!source || !window.ParabyteCatalog) return;
 let seq=0,bytes=0;
 const seen=new Set(), MAX=8000000, TOTAL=12000000;
 const route=(url,method,body)=>{
  let u;try{u=new URL(url,location.href);}catch(e){return null;}
  if(u.protocol!=='https:')return null;
  method=String(method||'GET').toUpperCase();
  if(source==='bk'&&u.hostname==='orderapp.burgerkingrus.ru'&&method==='POST'&&/^\/gateway\/menu-composition\/api\/v7\/menu(?:\/(?:group|general_coupon|combo))?$/.test(u.pathname)){
   try{
    const p=JSON.parse(body).params;
    if(!/^\d{1,12}$/.test(String(p.restaurant_id))||p.type!=='stay')return null;
    return {url:u.origin+u.pathname,method,postData:{text:JSON.stringify({params:{restaurant_id:p.restaurant_id,type:'stay'}})}};
   }catch(e){return null;}
  }
  if(source==='rs'&&u.hostname==='rostics.ru'&&/^\/(?:coupons|promo|category\/\d+|product\/\d+)?$/.test(u.pathname)){
   if(method==='GET')return {url:u.origin+u.pathname,method};
   if(method==='POST'&&u.pathname==='/'){
    try{const p=JSON.parse(body);if(Array.isArray(p)&&p.length===1&&/^\d{1,12}$/.test(String(p[0])))return {url:u.origin+'/',method};}catch(e){}
   }
  }
  return null;
 };
 function bkClean(raw,meta){
  try{
   const r=JSON.parse(raw).result;if(!r||typeof r!=='object')return null;
   // The full response may also contain personalized offers; do not capture those.
   const clean={};
   if(meta.url.endsWith('/group'))clean.group=r.group;
   else if(meta.url.endsWith('/general_coupon'))clean.general_coupon=r.general_coupon;
   else if(meta.url.endsWith('/combo'))clean.combo=r.combo;
   else for(const [k,v] of Object.entries(r)){
    if(/^(categories|dish|dishes|group|groups|combo|combos|general_coupon|general_coupons|menu_positions|positions|items|menu|keys|data|products|catalog|entities|menu_items)$/i.test(k))clean[k]=v;
   }
   return JSON.stringify({result:clean},(k,v)=>/personal|jwt|token|phone|email|profile|account|loyalty|address|customer|user_id|coronas/i.test(k)?undefined:v);
  }catch(e){return null;}
 }
 function emit(meta,raw,mime){
  if(!meta||typeof raw!=='string'||raw.length===0||raw.length>MAX)return;
  if(source==='bk')raw=bkClean(raw,meta);
  else if(!/text\/x-component|text\/html/i.test(mime||''))return;
  if(!raw||bytes+raw.length>TOTAL)return;
  const signature=meta.method+meta.url+raw.length+raw.slice(0,200)+raw.slice(-100);
  if(seen.has(signature))return;seen.add(signature);bytes+=raw.length;
  const id=Date.now().toString(36)+'-'+(++seq);
  const startedDateTime=new Date().toISOString();
  for(let offset=0;offset<raw.length;){
   let end=Math.min(offset+20000,raw.length);
   if(end<raw.length&&/[\uD800-\uDBFF]/.test(raw[end-1]))end--;
   const payload={id,first:offset===0,last:end===raw.length,chunk:raw.slice(offset,end)};
   if(offset===0)Object.assign(payload,{request:meta,startedDateTime,mimeType:mime||''});
   try{window.ParabyteCatalog.postMessage(JSON.stringify(payload));}catch(e){break;}
   offset=end;
  }
 }
 const originalFetch=window.fetch;
 if(originalFetch)window.fetch=function(input,init){
  let candidate=false,bodyPromise=Promise.resolve(''),url='',method='GET';
  try{
   url=typeof input==='string'||input instanceof URL?String(input):input.url;
   method=String(init?.method||input?.method||'GET').toUpperCase();
   const u=new URL(url,location.href);
   candidate=u.protocol==='https:'&&(source==='bk'&&u.hostname==='orderapp.burgerkingrus.ru'&&method==='POST'&&/^\/gateway\/menu-composition\/api\/v7\/menu(?:\/(?:group|general_coupon|combo))?$/.test(u.pathname)||
    source==='rs'&&u.hostname==='rostics.ru'&&(method==='GET'&&/^\/(?:coupons|promo|category\/\d+|product\/\d+)?$/.test(u.pathname)||method==='POST'&&u.pathname==='/'));
   if(candidate&&method==='POST')bodyPromise=typeof init?.body==='string'?Promise.resolve(init.body):input instanceof Request?input.clone().text().catch(()=>''):Promise.resolve('');
  }catch(e){candidate=false;}
  const promise=originalFetch.apply(this,arguments);
  if(candidate)promise.then(res=>{
   if(res.status!==200)return;
   const clone=res.clone(),mime=res.headers.get('content-type')||'';
   bodyPromise.then(body=>{
    const meta=route(url,method,body);
    if(meta)return clone.text().then(text=>emit(meta,text,mime));
   }).catch(()=>{});
  }).catch(()=>{});
  return promise;
 };
 const xhrOpen=XMLHttpRequest.prototype.open,xhrSend=XMLHttpRequest.prototype.send,metaMap=new WeakMap();
 XMLHttpRequest.prototype.open=function(method,url){
  metaMap.set(this,{method,url});
  return xhrOpen.apply(this,arguments);
 };
 XMLHttpRequest.prototype.send=function(body){
  try{
   const info=metaMap.get(this),meta=info&&route(info.url,info.method,typeof body==='string'?body:'');
   if(meta)this.addEventListener('load',()=>{
    try{
     if(this.status!==200)return;
     const raw=this.responseType==='json'?JSON.stringify(this.response):this.responseText;
     emit(meta,raw,this.getResponseHeader('content-type')||'');
    }catch(e){}
   },{once:true});
  }catch(e){}
  return xhrSend.apply(this,arguments);
 };
 // Next.js serves initial React Flight chunks embedded in a normal HTML page.
 if(source==='rs'){
  const initial=()=>{
   try{
    const meta=route(location.href,'GET','');
    if(!meta)return;
    const chunks=[...document.querySelectorAll('script:not([src])')].map(s=>s.textContent||'').filter(s=>s.includes('self.__next_f.push'));
    if(chunks.length)emit(meta,'<html>'+chunks.map(s=>'<script>'+s+'</script>').join('')+'</html>','text/html');
   }catch(e){}
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initial,{once:true});else initial();
 }
})();