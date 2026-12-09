'use strict';
// Public catalog readers. The transport is injected so parsers can be tested offline.
const LiveMenus=(()=>{
 const CHAINS={bk:'Бургер Кинг',rs:'Ростикс'};
 const num=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
 const money=v=>num(v)===null?null:Math.round(Number(v))/100;
 const rounded=v=>Math.round(v*100)/100;
 const idOk=v=>/^\d{1,12}$/.test(String(v));
 const idFor=(source,restaurant,kind,id)=>'live_'+source+'_'+restaurant+'_'+kind+'_'+id;
 const list=x=>Array.isArray(x)?x:x&&typeof x==='object'?Object.values(x):[];
 const walk=(x,fn)=>{if(!x||typeof x!=='object')return;fn(x);for(const v of Object.values(x))walk(v,fn);};
 const kindOf=name=>/бургер|воппер|сэндвич|ангус|ростмастер|шеф|маэстро|лонг|стейкхаус/i.test(name)?'main':/ролл|твистер/i.test(name)?'rolls':/картоф|луков|фри|снэк|соус|приправа/i.test(name)?'side':/наггет|крыл|стрипс|байт|куриные/i.test(name)?'protein':/кола|напит|сок|лимонад|фрустайл|вода|эвервесс|чай|кофе|милкшейк/i.test(name)?'drink':/морожен|рожок|пирож|десерт|печенье/i.test(name)?'dessert':'main';
 const category={main:'Бургеры',side:'Закуски',protein:'Курица',drink:'Напитки',dessert:'Десерты',rolls:'Роллы',combo:'Комбо'};
 const photo=v=>typeof v==='string'&&v.length<1000&&(/^https:\/\/s82079\.cdn\.ngenix\.net\/imo\/[A-Za-z0-9_./=%-]+$/.test(v)||/^https:\/\/orderapp-app-static\.burgerkingrus\.ru\/x256\/catalog\/images\/(?:dishes|group)\/[a-f0-9]+\.(?:png|webp|jpg)$/i.test(v))?v:null;
 const bkPhoto=path=>typeof path==='string'?photo('https://orderapp-app-static.burgerkingrus.ru/x256/'+path):null;
 const base=(source,restaurant,id,name,price,combo=false)=>{
  const mealType=combo?'combo':kindOf(name);
  return {id:idFor(source,restaurant,combo?'combo':'dish',id),name:String(name).slice(0,140),chain:CHAINS[source],category:category[mealType],mealType,custom:true,combo,price,weight:null,kcal:null,protein:null,fat:null,carbs:null,liveSource:source,liveRestaurant:String(restaurant),liveId:String(id)};
 };
 const fields=['weight','kcal','protein','fat','carbs'];
 const sum=(target,items)=>{for(const k of fields)target[k]=items.length&&items.every(x=>num(x[k])!==null)?rounded(items.reduce((s,x)=>s+Number(x[k]),0)):null;};
 function bkDish(d,restaurant){
  const m=d?.main_info||d,c=d?.composition;
  if(!m||!idOk(m.id)||typeof m.name!=='string'||!m.name||m.adult===true||m.restricted===true||num(m.price)===null)return null;
  const x=base('bk',restaurant,m.id,m.name,money(m.price));
  if(c){x.weight=num(c.unit?.amount);x.kcal=num(c.kcals?.amount);x.protein=num(c.proteins?.amount);x.fat=num(c.fats?.amount);x.carbs=num(c.carbs?.amount);x.description=c.description||'';}
  if(c?.unit?.name==='мл')x.volumeMl=x.weight;
  x.liveImagePath=m.image?.name||null;x.photo=bkPhoto(x.liveImagePath);
  return x;
 }
 function bkCategoryPositions(result){
  const found=new Map();
  for(const cat of list(result.categories)){
   walk(cat,x=>{if(idOk(x.id)&&['dish','group','combo','general_coupon'].includes(x.type))found.set(x.type+':'+x.id,{id:String(x.id),type:x.type});});
  }
  return [...found.values()];
 }
 function bkCoupon(c,restaurant,kind='coupon'){
  const m=c?.main_info||c;
  if(!m||!idOk(m.id)||typeof m.name!=='string'||num(m.price)===null||m.adult===true||m.restricted===true)return null;
  const x=base('bk',restaurant,m.id,m.name,money(m.price),true);
  x.id=idFor('bk',restaurant,kind,m.id);x.liveCoupon=kind==='coupon';
  x.liveImagePath=m.image?.name||null;x.photo=bkPhoto(x.liveImagePath);
  x.liveValidTill=c.valid_till||null;
  const parts=[],options=[];
  let exact=true,price=num(m.price),hasSlotPrice=false;
  for(const slot of list(c.slots)){
   const min=num(slot.min_limit),max=num(slot.max_limit);
   if(min===0)continue;
   if(min!==1||max!==1){exact=false;continue;}
   const choices=list(slot.dishes).map(d=>({d,item:bkDish(d,restaurant)})).filter(o=>o.item&&num(o.d.main_info?.price)!==null);
   if(!choices.length){exact=false;continue;}
   // The coupon response carries actual per-slot prices. Do not treat upsale_price
   // as an additional charge on top of main_info.price.
   const chosen=choices.find(o=>o.d.preselected===true)||choices.find(o=>o.d.upsale===false)||choices[0];
   price+=Number(chosen.d.main_info.price);hasSlotPrice=hasSlotPrice||Number(chosen.d.main_info.price)>0;parts.push(chosen.item);
   options.push({name:chosen.item.name,selectedId:chosen.item.id,choices:choices.map(o=>({id:o.item.id,name:o.item.name,delta:rounded((Number(o.d.main_info.price)-Number(chosen.d.main_info.price))/100)}))});
  }
  // The captured coupon has zero base price and absolute slot prices. If both
  // the base and slots carry a positive price, do not guess whether they are additive.
  if(num(m.price)>0&&hasSlotPrice)exact=false;
  if(options.length)x.liveOptions=options;
  if(parts.length&&exact){
   x.price=money(price);x.parts=parts.map(p=>p.name);sum(x,parts);
  }else if(list(c.slots).length){x.price=num(m.price)>0?money(m.price):null;x.liveUnverified=true;}
  else {
   const d=bkDish(c,restaurant);
   if(d)for(const k of fields)x[k]=d[k];
   x.liveUnverified=true;
  }
  if(x.price===null||x.price<=0)x.liveUnverified=true;
  return x;
 }
 // A combo slot is sold at a discounted price. Only copy its nutrition
 // into an already-known standalone dish, never copy the slot's selling price.
 function applyBkComboDetail(products,combos,detail,restaurant,kind){
  const item=bkCoupon(detail,restaurant,kind);if(!item)throw Error('Нет состава');
  combos.set(item.id,item);
  for(const slot of list(detail.slots))for(const d of list(slot.dishes)){
   const component=bkDish(d,restaurant),old=component&&products.get(component.id);
   if(!old)continue;
   const update={...old};
   for(const k of fields)if(update[k]==null&&component[k]!=null)update[k]=component[k];
   if(!update.description&&component.description)update.description=component.description;
   products.set(old.id,update);
  }
  return item;
 }
 function bkMenu(raw,restaurant){
  const root=typeof raw==='string'?JSON.parse(raw):raw;
  const result=root.result||root;
  if(!result||!Array.isArray(result.categories))throw Error('Не получен каталог Бургер Кинга');
  const positions=bkCategoryPositions(result),products=new Map(),combos=new Map(),groups=new Set(),coupons=new Set();
  const byType=t=>new Set(positions.filter(p=>p.type===t).map(p=>p.id));
  const dishIds=byType('dish'),comboIds=byType('combo'),groupIds=byType('group'),couponIds=byType('general_coupon');
  const comboDetails=new Set();
  for(const g of list(result.groups))if(groupIds.has(String(g.main_info?.id)))for(const id of list(g.included_dishes))if(idOk(id))dishIds.add(String(id));
  let priceKey='';
  walk(root,o=>{if(typeof o.prices_key==='string'&&/^[a-zA-Z0-9_-]{1,150}$/.test(o.prices_key))priceKey=o.prices_key;});
  // Only catalog-level dishes/groups and coupons, never recursively import slot-only prices.
  const scan=(o)=>{
   if(!o||typeof o!=='object')return;
   if(Array.isArray(o)){for(const p of o)scan(p);return;}
   const m=o.main_info||o, id=String(m.id??'');
   if(idOk(id)&&dishIds.has(id)&&(!m.type||m.type==='dish')&&!Array.isArray(o.dishes)&&!o.slots?.some(s=>s.dishes?.length)&&typeof m.name==='string'){
    const d=bkDish(o,restaurant);if(d)products.set(d.id,d);return;
   }
   if(idOk(id)&&couponIds.has(id)&&(!m.type||m.type==='general_coupon')&&o.main_info){const c=bkCoupon(o,restaurant);if(c)combos.set(c.id,c);if(!o.slots?.length)coupons.add(id);return;}
   if(idOk(id)&&comboIds.has(id)&&(!m.type||m.type==='combo')&&o.main_info){const c=bkCoupon(o,restaurant,'combo');if(c)combos.set(c.id,c);if(!o.slots?.length)comboDetails.add(id);return;}
   if(idOk(id)&&groupIds.has(id)&&(!m.type||m.type==='group')&&Array.isArray(o.dishes)){
    for(const entry of o.dishes){const d=bkDish(entry,restaurant);if(d)products.set(d.id,d);}
    if(!o.dishes.length||o.dishes.some(d=>!d.composition))groups.add(id);return;
   }
   for(const [k,v] of Object.entries(o))if(!['categories','combo_roulette','slots','components','personal_coupons','badges'].includes(k))scan(v);
  };
  scan(result);
  for(const id of groupIds)groups.add(id);
  for(const id of couponIds)coupons.add(id);
  return {products,combos,groups:[...groups],coupons:[...coupons],comboDetails:[...comboDetails],priceKey,positions};
 }
 async function burgerKing(request,restaurant,progress=()=>{}){
  const m=bkMenu(await request('bk-menu',restaurant),restaurant);
  let failed=0;
  if((m.groups.length||m.coupons.length||m.comboDetails.length)&&!m.priceKey)failed+=m.groups.length+m.coupons.length+m.comboDetails.length;
  else {
   const todo=[...m.groups.map(id=>['bk-group',id]),...m.coupons.map(id=>['bk-coupon',id]),...m.comboDetails.map(id=>['bk-combo',id])];
   for(let i=0;i<todo.length;i++){
    const [op,id]=todo[i];progress(i+1,todo.length);
    try{
     const r=JSON.parse(await request(op,restaurant,id,m.priceKey)).result;
     if(op==='bk-group'){
      if(!Array.isArray(r?.group?.dishes))throw Error('Нет группы');
      for(const d of r.group.dishes){const item=bkDish(d,restaurant);if(item)m.products.set(item.id,item);}
     }else{
      const detail=op==='bk-combo'?r?.combo:r?.general_coupon;
      if(!detail)throw Error('Нет состава');
      applyBkComboDetail(m.products,m.combos,detail,restaurant,op==='bk-combo'?'combo':'coupon');
     }
    }catch(e){failed++;if(/HTTP (401|403|429)/.test(String(e.message))){failed+=todo.length-i-1;break;}}
   }
  }
  // Connect exact-price coupon slots to existing ordinary products, so Parabyte's
  // normal combo editor and swap engine can use verified surcharges.
  for(const combo of m.combos.values()){
   if(combo.liveUnverified||!combo.liveOptions?.length)continue;
   const ids=combo.liveOptions.map(g=>g.selectedId);
   if(!ids.every(id=>m.products.has(id)))continue;
   const parts=ids.map(id=>m.products.get(id));
   if(!fields.every(k=>parts.every(x=>num(x[k])!==null)&&Math.abs(parts.reduce((v,x)=>v+x[k],0)-combo[k])<0.02))continue;
   combo.partIds=ids;
   combo.swaps=combo.liveOptions.map((g,slot)=>({slot,options:g.choices.filter(o=>o.id!==g.selectedId&&m.products.has(o.id)&&Number.isFinite(o.delta)&&fields.every(k=>num(m.products.get(o.id)[k])!==null)).map(o=>({id:o.id,delta:o.delta}))})).filter(g=>g.options.length);
  }
  if(!m.products.size&&!m.combos.size)throw Error('Меню не содержит доступных позиций');
  return {products:[...m.products.values()],combos:[...m.combos.values()],partial:failed>0,failed};
 }
 // Decode JSON rows from React Flight responses. For HTML, decode inline Next
 // chunks as JSON strings; never evaluate remote JavaScript.
 function flight(text){
  let raw=String(text||'');
  if(/^\s*</.test(raw)){
   const chunks=[];
   const re=/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
   for(const match of raw.matchAll(re))try{chunks.push(JSON.parse(match[1]));}catch(e){}
   raw=chunks.join('');
  }
  const rows=new Map();
  for(const line of raw.split(/\r?\n/)){
   const m=/^([0-9a-f]+):(.*)$/i.exec(line);
   if(!m)continue;
   try{rows.set(m[1],JSON.parse(m[2]));}catch(e){}
  }
  return rows;
 }
 function eachFlight(rows,fn){for(const node of rows.values())walk(node,fn);}
 function storeIds(rows){
  const ids=new Set();
  eachFlight(rows,o=>{if(idOk(o.currentStoreId))ids.add(String(o.currentStoreId));});
  return ids;
 }
 // Read the actual server-rendered dish card when the listing is a React
 // component rather than a structured DTO. Follow only bounded Flight refs.
 function rsCard(props,rows){
  const m=typeof props?.href==='string'&&/^\/product\/(\d{1,12})$/.exec(props.href);
  if(!m)return null;
  let name='',imageUrl='',price=null,prefix='',visited=0;
  const resolve=(node,seen=new Set(),depth=0)=>{
   if(depth>32||++visited>1500)return null;
   if(typeof node==='string'&&/^\$L[0-9a-f]+$/i.test(node)){
    const k=node.slice(2);if(seen.has(k))return null;
    const next=new Set(seen);next.add(k);return resolve(rows.get(k),next,depth+1);
   }
   if(Array.isArray(node))return node.map(n=>resolve(n,seen,depth+1));
   if(node&&typeof node==='object')return Object.fromEntries(Object.entries(node).map(([k,v])=>[k,resolve(v,seen,depth+1)]));
   return node;
  };
  const rendered=resolve(props.children);
  const label=node=>{
   if(typeof node==='string'||typeof node==='number')return String(node);
   if(Array.isArray(node))return node[0]==='$'?label(node[3]?.children):node.map(label).join('');
   return node&&typeof node==='object'?label(node.children):'';
  };
  walk(rendered,node=>{
   if(Array.isArray(node)&&node[0]==='$'&&node[1]==='h3'&&!name)name=label(node[3]?.children).trim();
   if(Array.isArray(node)&&node[0]==='$'&&node[1]==='p'&&typeof node[3]?.className==='string'&&node[3].className.includes('font-open-sans-condensed')){
    const v=label(node[3].children).trim().match(/^(от\s+)?([\d\s]+(?:[,.]\d{1,2})?)\s*₽$/i);
    if(v){const n=Number(v[2].replace(/\s/g,'').replace(',','.'));if(n>0&&Number.isFinite(n)){price=Math.round(n*100);prefix=v[1]?'from':'';}}
   }
   if(typeof node.src==='string'&&photo(node.src)&&node.src.includes('product0card'))imageUrl=node.src;
  });
  return {id:m[1],...(name?{name}:{}),...(price===null?{}:{priceMinor:price,pricePrefix:prefix}),...(imageUrl?{imageUrl}:{})};
 }
 function rsListing(rows,coupons=false){
  const found=new Map();
  const add=(o,coupon=false)=>{
   if(!o||!idOk(o.id)||typeof o.name!=='string'||!o.name||num(o.priceMinor)===null)return;
   if(o.salesChannels?.length&&!o.salesChannels.some(s=>s==='mobile_instore'||s==='kiosk_instore'))return;
   const prev=found.get(String(o.id));found.set(String(o.id),{...prev,...o,coupon:coupon||prev?.coupon||false});
  };
  eachFlight(rows,o=>{
   if(coupons){for(const c of list(o.mobileCoupons))add(c,true);for(const c of list(o.kioskCoupons))add(c,true);}
   else if(!Array.isArray(o)&&o.rkeeperCode!=null)add(o);
  });
  // Some releases render catalog cards as React elements rather than DTOs.
  if(!coupons)eachFlight(rows,o=>{
   const m=typeof o.href==='string'&&/^\/product\/(\d{1,12})$/.exec(o.href);
   if(m){const existing=found.get(m[1]);if(!existing||!existing.name||num(existing.priceMinor)===null){const card=rsCard(o,rows)||{id:m[1]};found.set(m[1],{...card,...existing});}}
  });
  return found;
 }
 function rsBase(record,restaurant,detailRows){
  const id=String(record.id),schemas=[];
  if(detailRows)eachFlight(detailRows,o=>{
   if(o.dangerouslySetInnerHTML?.__html)try{const s=JSON.parse(o.dangerouslySetInnerHTML.__html);if(s['@type']==='Product'&&String(s.sku)===id)schemas.push(s);}catch(e){}
  });
  const s=schemas[0],name=s?.name||record.name;
  if(!name)return null;
  const combo=record.type==='combo'||record.coupon===true;
  const price=num(s?.offers?.price)??money(record.priceMinor);
  const x=base('rs',restaurant,id,name,price,combo);
  x.liveCoupon=!!record.coupon;x.liveOldPrice=money(record.oldPriceMinor);
  x.photo=photo(s?.image?.[0])||photo(record.imageUrl);
  x.livePriceFrom=record.pricePrefix==='from';x.liveUnverified=x.livePriceFrom||price===null;
  x.description=record.specification||'';
  if(record.rkeeperCode)x.liveCouponCode=String(record.rkeeperCode);
  if(Array.isArray(record.salesChannels))x.liveChannels=record.salesChannels.filter(x=>['mobile_instore','kiosk_instore'].includes(x));
  if(!detailRows)return x;
  if(!combo||record.type==='dish'){
   let data=null;
   eachFlight(detailRows,o=>{
    if(o.nutrition&&o.weight&&num(o.weight.value)!==null&&
       (String(o.id||id)===id)&&!data)data=o;
   });
   if(data){
    const w=num(data.weight.value),n=data.nutrition;
    if(['gr','g','ml'].includes(data.weight.unit)){
     x.weight=w;if(data.weight.unit==='ml')x.volumeMl=w;
     for(const [to,from] of [['kcal','calories'],['protein','proteins'],['fat','fats'],['carbs','carbohydrates']])
      x[to]=num(n[from])===null?null:rounded(Number(n[from])*w/100);
    }
    if(typeof data.ingredients==='string')x.description=data.ingredients;
   }
  }else{
   // Section links expose choices, but not verified replacement surcharges.
   // Preserve the choice lists; never assume that the first option costs the advertised price.
   const groups=[];
   const resolve=(node,seen=new Set())=>{
    if(typeof node==='string'&&/^\$L[0-9a-f]+$/i.test(node)){
     const key=node.slice(2);if(seen.has(key))return null;seen.add(key);return resolve(detailRows.get(key),seen);
    }
    if(Array.isArray(node))return node.map(n=>resolve(n,seen));
    if(node&&typeof node==='object')return Object.fromEntries(Object.entries(node).map(([k,v])=>[k,resolve(v,seen)]));
    return node;
   };
   eachFlight(detailRows,o=>{
    if(!Array.isArray(o)||o[0]!=='$'||o[1]!=='section'||!idOk(o[2]))return;
    const node=resolve(o),choices=new Map();let label='';
    walk(node,v=>{
     if(Array.isArray(v)&&v[1]==='h2'&&typeof v[3]?.children==='string')label=v[3].children;
     const m=typeof v.href==='string'&&/^\/product\/(\d{1,12})$/.exec(v.href);
     if(m){let title='';walk(v.children,p=>{if(typeof p.alt==='string'&&!title)title=p.alt;});choices.set(m[1],{id:m[1],name:title||m[1],delta:null});}
    });
    if(label&&choices.size&&!groups.some(g=>g.id===String(o[2])))groups.push({id:String(o[2]),name:label,choices:[...choices.values()]});
   });
   if(groups.length)x.liveOptions=groups;
   x.liveUnverified=true;
  }
  return x;
 }
 async function rostics(request,restaurant,progress=()=>{}){
  const matches=rows=>{const ids=storeIds(rows);return ids.has(String(restaurant))&&[...ids].every(id=>id===String(restaurant));};
  let menu=flight(await request('rs-menu',restaurant)),selected=new Map();
  if(!matches(menu)){
   selected=flight(await request('rs-select',restaurant));
   if(!matches(selected))throw Error('Ростикс не подтвердил выбранный ресторан (возможно, изменился сайт)');
   menu=flight(await request('rs-menu',restaurant));
  }
  if(!matches(menu))throw Error('Ростикс не подтвердил ресторан в меню; цены другого ресторана не сохранены');
  const records=rsListing(menu);
  for(const [id,rec] of rsListing(selected))if(!records.has(id))records.set(id,rec);
  if(!records.size)throw Error('Не найдены товары в меню Ростикса');
  let failed=0,promos=[];
  try{
   const coupons=flight(await request('rs-coupons',restaurant));
   if([...storeIds(coupons)].some(id=>id!==String(restaurant)))throw Error('Другой ресторан');
   const entries=rsListing(coupons,true);if(!entries.size)throw Error('Не найден список купонов');
   for(const [id,x] of entries)records.set(id,{...records.get(id),...x});
  }catch(e){failed++;}
  try{
   const p=flight(await request('rs-promo',restaurant));
   if([...storeIds(p)].some(id=>id!==String(restaurant)))throw Error('Другой ресторан');
   const labels=new Set();
   eachFlight(p,o=>{if(typeof o.href==='string'&&/^\/promo\/[a-z0-9_-]+$/i.test(o.href))labels.add(o.href);});
   promos=[...labels];
  }catch(e){failed++;}
  const products=[],combos=[],ordered=[...records.values()].sort((a,b)=>Number(!!b.coupon)-Number(!!a.coupon));
  for(let i=0;i<ordered.length;i++){
   const rec=ordered[i];progress(i+1,ordered.length);
   let detail=null;
   try{
    detail=flight(await request('rs-product',restaurant,rec.id));
    if(!detail.size||[...storeIds(detail)].some(id=>id!==String(restaurant)))throw Error('Не получена карточка');
   }catch(e){failed++;if(/HTTP (401|403|429)/.test(String(e.message))){failed+=ordered.length-i-1;for(const tail of ordered.slice(i)){const cached=rsBase(tail,restaurant,null);if(cached){if(cached.combo)combos.push(cached);else products.push(cached);}}break;}}
   const x=rsBase(rec,restaurant,detail);
   if(x){if(x.combo)combos.push(x);else products.push(x);}else failed++;
  }
  // For fixed-price sets with a single explicitly available component per slot,
  // use the ordinary product nutrition, but do not assume any swap is free.
  const byId=new Map(products.map(p=>[p.liveId,p]));
  for(const combo of combos){
   if(combo.livePriceFrom||combo.price===null||!combo.liveOptions?.length||!combo.liveOptions.every(g=>g.choices.length===1))continue;
   const parts=combo.liveOptions.map(g=>byId.get(g.choices[0].id));
   if(parts.some(p=>!p||!fields.every(k=>num(p[k])!==null)))continue;
   combo.parts=parts.map(p=>p.name);combo.partIds=parts.map(p=>p.id);sum(combo,parts);combo.liveUnverified=false;
  }
  if(!products.length&&!combos.length)throw Error('Не получены позиции Ростикса');
  return {products,combos,promos,partial:failed>0,failed};
 }
 // The catalog has its own stable IDs. Manual entries and locally edited imports
 // are preserved; never erase previous values when the new response is incomplete.
 function merge(current,incoming,source,restaurant,partial,hidden=[]){
  const denied=new Set(hidden),fresh=new Map(incoming.filter(x=>!denied.has(x.id)).map(x=>[x.id,x]));
  const result=[];
  for(const old of current){
   if(old.liveSource!==source){result.push(old);continue;}
   const next=fresh.get(old.id);
   if(next){
    const improved={...next,createdAt:old.createdAt||next.createdAt,liveUnavailable:false};
    // Keep a verified previous record on partial failures, without pairing new
    // prices with old unverified nutrition or obsolete swap rules.
    if(partial&&fields.some(k=>next[k]==null)&&fields.every(k=>old[k]!=null)){
     result.push({...old,liveUnavailable:false});fresh.delete(old.id);continue;
    }
    result.push(old.livePinned?{...old,liveUnavailable:false}:improved);
    fresh.delete(old.id);
   }else if(old.livePinned)result.push(old);
   else result.push({...old,liveUnavailable:String(old.liveRestaurant)!==String(restaurant)||!partial||!!old.liveUnavailable});
  }
  return [...result,...fresh.values()];
 }

 // Local recovery from user-exported HAR. Only selected successful catalog responses
 // are read; request headers, cookies, account data and cart operations are ignored.
 function capturedObjects(text,property){
  const out=[],re=new RegExp('"'+property+'"\\s*:\\s*\\[','g');let m;
  while((m=re.exec(text))){
   let start=-1,depth=0,quote=false,escaped=false;
   for(let i=re.lastIndex;i<text.length;i++){
    const ch=text[i];
    if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quote=false;continue;}
    if(ch==='"'){quote=true;continue;}
    if(ch===']'&&depth===0)break;
    if(ch==='{'||ch==='['){if(depth===0)start=i;depth++;}
    if(ch==='}'||ch===']'){depth--;if(depth===0&&start>=0){try{out.push(JSON.parse(text.slice(start,i+1)));}catch(e){}start=-1;}}
   }
  }
  return out;
 }
 function fromHar(har,restaurants){
  if(!Array.isArray(har?.log?.entries)||har.log.entries.length>20000)throw Error('Некорректный HAR');
  const results={},rsPages=[],bkProducts=new Map(),bkCombos=new Map(),rsRecords=new Map(),rsDetails=new Map();
  let bkAt='',rsAt='';
  const stamp=e=>Number.isFinite(Date.parse(e.startedDateTime))?new Date(e.startedDateTime).toISOString():'';
  const recent=(a,b)=>a>b?a:b;
  for(const e of har.log.entries){
   if(e.response?.status!==200)continue;
   let url;try{url=new URL(e.request?.url);}catch(err){continue;}
   if(url.protocol!=='https:')continue;
   const body=e.response?.content;
   if(!body||typeof body.text!=='string'||body.text.length>8000000)continue;
   let raw=body.text;
   if(body.encoding==='base64'){try{raw=new TextDecoder().decode(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)));}catch(e){continue;}}
   if(url.hostname==='orderapp.burgerkingrus.ru'&&e.request.method==='POST'&&/^\/gateway\/menu-composition\/api\/v7\/menu(?:\/(?:group|general_coupon|combo))?$/.test(url.pathname)){
    let params;try{params=JSON.parse(e.request.postData?.text||'').params;}catch(err){continue;}
    if(String(params?.restaurant_id)!==String(restaurants.bk)||params.type!=='stay')continue;
    const at=stamp(e);bkAt=recent(bkAt,at);
    let response;try{response=JSON.parse(raw).result;}catch(err){}
    if(url.pathname.endsWith('/group')){
     // Some developer tools truncate long responses; recover complete dish objects only.
     const dishes=response?.group?.dishes||capturedObjects(raw,'dishes');
     for(const d of dishes){const p=bkDish(d,restaurants.bk);if(p&&d.composition)bkProducts.set(p.id,p);}
    }else if(url.pathname.endsWith('/general_coupon')||url.pathname.endsWith('/combo')){
     const kind=url.pathname.endsWith('/combo')?'combo':'coupon',detail=kind==='combo'?response?.combo:response?.general_coupon;
     if(detail)try{applyBkComboDetail(bkProducts,bkCombos,detail,restaurants.bk,kind);}catch(err){}
    }else if(response){
     try{const parsed=bkMenu(response,restaurants.bk);for(const [id,p] of parsed.products)bkProducts.set(id,p);for(const [id,p] of parsed.combos)bkCombos.set(id,p);}catch(err){}
    }
   }else if(url.hostname==='rostics.ru'&&(e.request.method==='GET'||(e.request.method==='POST'&&url.pathname==='/'))&&/^\/(?:coupons|promo|category\/\d+|product\/\d+)?$/.test(url.pathname)){
    const rows=flight(raw),stores=storeIds(rows);
    if(stores.size&&(!stores.has(String(restaurants.rs))||[...stores].some(id=>id!==String(restaurants.rs)))){
     if(har.log.browserCapture===true)rsPages.length=0;
     continue;
    }
    if(!rows.size)continue;
    rsPages.push({path:url.pathname,rows,confirmed:stores.has(String(restaurants.rs)),at:stamp(e)});
   }
  }
  if(bkProducts.size||bkCombos.size)results.bk={products:[...bkProducts.values()],combos:[...bkCombos.values()],partial:true,capturedAt:bkAt};
  // Require a restaurant confirmation in the same capture before using any
  // detail rows without a repeated store ID.
  if(rsPages.some(p=>p.confirmed)){
   for(const p of (har.log.browserCapture===true?rsPages.slice(rsPages.findIndex(p=>p.confirmed)):rsPages)){
    rsAt=recent(rsAt,p.at);
    const isCoupon=p.path==='/coupons';
    for(const [id,rec] of rsListing(p.rows,isCoupon))rsRecords.set(id,{...rsRecords.get(id),...rec});
    if(p.path.startsWith('/product/'))rsDetails.set(p.path.split('/').pop(),p.rows);
   }
   for(const id of rsDetails.keys())if(!rsRecords.has(id))rsRecords.set(id,{id});
   const products=[],combos=[];
   for(const rec of rsRecords.values()){
    const x=rsBase(rec,restaurants.rs,rsDetails.get(String(rec.id)));
    if(!x||x.price==null||x.price<=0)continue;
    if(x.combo)combos.push(x);else products.push(x);
   }
   if(products.length||combos.length)results.rs={products,combos,partial:true,capturedAt:rsAt};
  }
  if(!Object.keys(results).length)throw Error(har.log.browserCapture===true?'Сайт не передал меню выбранного ресторана. Проверь ID, выбери ресторан и открой категории/купоны.':'В HAR нет сохранённых ответов меню выбранных ресторанов. Проверь ID и запись содержимого ответов.');
  return results;
 }


 // Bulk removal uses explicit source metadata, never a restaurant name.
 // Keep manual records and their IDs; dependent manual combos can be restored
 // when the same online products are imported again.
 function planRemoval(state,source){
  if(!['bk','rs','all'].includes(source))throw Error('Неизвестный источник');
  const sources=source==='all'?['bk','rs']:[source];
  const matches=x=>sources.includes(x.liveSource);
  const oldProducts=state.customProducts||[],oldCombos=state.customCombos||[];
  const removed=[...oldProducts,...oldCombos].filter(matches);
  const removedIds=new Set(removed.map(x=>x.id));
  const products=oldProducts.filter(x=>!matches(x)),combos=oldCombos.filter(x=>!matches(x));
  const dependencies=combos.filter(c=>!c.liveSource&&(c.partIds||[]).some(id=>removedIds.has(String(id).split('@')[0])));
  const settings={...(state.liveMenus||{})};
  for(const s of sources){
   const prev=settings[s]||{};
   settings[s]={...(prev.restaurant!=null?{restaurant:prev.restaurant}:{}),auto:false,count:0};
  }
  return {products,combos,settings,removed,dependencies,pinned:removed.filter(x=>x.livePinned).length};
 }

 return {burgerKing,rostics,bkMenu,bkCoupon,bkDish,flight,rsListing,rsBase,storeIds,merge,idFor,photo,fromHar,planRemoval};
})();
if(typeof module!=='undefined')module.exports=LiveMenus;
