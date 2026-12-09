'use strict';
const STORAGE_KEY='parabyte.mobile.v1',PRICE_STORAGE='parabyte.mobile.prices.v1';
const defaults={group:null,lessons:[],updated:'',balance:null,payday:'',scholarship:null,essentials:0,commute:45,fare:35,tripOverrides:{},tripFares:{},tripFareItems:{},campusOverrides:{},customPlaces:[],customProducts:[],customCombos:[],productOverrides:{},deletedSystemCombos:[],deletedSystemProducts:[],history:[],mealDayStatus:{},offerView:'grid',menuView:'grid',autoUpdates:true,animations:true,minMealHours:0,maxDailyFood:null,monthMode:'calendar',menuSort:'original',tasteRatings:{},stipendPaidDay:''};
function load(){try{const native=typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.loadState==='function';const stored=(native?ParabyteNative.loadState():null)||localStorage.getItem(STORAGE_KEY);const x=stored?JSON.parse(stored):{};return {...defaults,...x,customCombos:x.customCombos||[],productOverrides:x.productOverrides||{},deletedSystemCombos:[...new Set([...(x.deletedSystemCombos||[]),...(x.hiddenSystemCombos||[])])],deletedSystemProducts:[...new Set(x.deletedSystemProducts||[])],tripOverrides:x.tripOverrides||{},tripFares:x.tripFares||{},tripFareItems:x.tripFareItems||{},campusOverrides:x.campusOverrides||{},customPlaces:x.customPlaces||[],customProducts:x.customProducts||[],history:x.history||[],tasteRatings:x.tasteRatings&&typeof x.tasteRatings==='object'&&!Array.isArray(x.tasteRatings)?x.tasteRatings:{},lessons:x.lessons||[]};}catch(e){return {...defaults};}}
// Recover complete orphaned edits without embedding anyone's private menu.
function recoverOrphanEdits(target){
 const known=new Set([...MENU,...target.customProducts,...target.customCombos].map(x=>x.id));
 const deleted=new Set([...target.deletedSystemProducts,...target.deletedSystemCombos]);
 for(const [id,p] of Object.entries(target.productOverrides||{})){
  if(known.has(id)||deleted.has(id)||!p||typeof p.name!=='string'||typeof p.chain!=='string')continue;
  const combo=Array.isArray(p.partIds)&&p.partIds.length>0;
  if(!combo&&(!p.category||!['weight','kcal','protein','fat','carbs'].every(k=>Object.prototype.hasOwnProperty.call(p,k))&&!p.variants?.length))continue;
  (combo?target.customCombos:target.customProducts).push({...p,id,custom:true,combo});
  known.add(id);
 }
 return target;
}
let state=recoverOrphanEdits(load()),view='today',selectedDate=isoDate(new Date()),groupQuery='',groupResults=[],loading='',flash='',flashError=false,manualLimit=null,expanded=false,openMeal='',pending={},editing='',catalogPlace='Все',kindFilter='Все',comparison=[null,null],compareSlots=2,compareSearch='';
let calendarOffset=0,catalogAdd='',addChoice=false,updateMessage='',openProduct='',productSize='',offerCount=4,offerChain='Все',offerKind='all',offerSort='recommended',offerDrink=false;
state.mealDayStatus=state.mealDayStatus&&typeof state.mealDayStatus==='object'?state.mealDayStatus:{};
const priceOverrides=(()=>{try{return JSON.parse(localStorage.getItem(PRICE_STORAGE)||'{}')}catch(e){return {}}})();
for(const x of MENU){if(Number(priceOverrides[x.id])>0)x.price=Number(priceOverrides[x.id]);if(state.productOverrides[x.id])Object.assign(x,state.productOverrides[x.id]);}
// Built-in items use their permanent catalogue order; user-added items follow creation order.
function itemRatingId(x){return String(x?.comboRoot||x?.id||'').split('@')[0];}
function itemTaste(x){const n=Number(state.tasteRatings?.[itemRatingId(x)]);return Number.isInteger(n)&&n>=1&&n<=5?n:0;}
function tasteLabel(x){const n=itemTaste(x);return n?'<span class="taste-label" aria-label="Вкус '+n+' из 5">★ '+n+'/5</span>':'';}
function tasteEditor(x){const id=itemRatingId(x),value=itemTaste(x);return '<section class="taste-editor"><b>Оценка вкуса</b><p class="muted">Твоя личная оценка. Учитывается при подборе предложений.</p><div class="taste-stars" role="group" aria-label="Оценка вкуса">'+Array.from({length:5},(_,i)=>'<button type="button" data-taste-id="'+safe(id)+'" data-taste-value="'+(i+1)+'" aria-label="Оценить на '+(i+1)+' из 5" aria-pressed="'+(i<value)+'">'+(i<value?'★':'☆')+'</button>').join('')+'</div>'+(value?'<button type="button" class="subtle taste-clear" data-taste-id="'+safe(id)+'" data-taste-value="0">Убрать оценку</button>':'')+'</section>';}
function menuPrice(x){const values=x.variants?.length?x.variants.filter(v=>v.price!==null&&v.price!==undefined&&v.price!=='').map(v=>Number(v.price)).filter(v=>Number.isFinite(v)&&v>=0):[];return values.length?Math.min(...values):Number.isFinite(Number(x.price))&&x.price!==null?Number(x.price):Infinity;}
function menuSequence(x,orderMap){return orderMap.get(x.id)??0;}
function menuCreated(x,orderMap){const n=Date.parse(x.createdAt||'');return Number.isFinite(n)?n:(x.custom?1000000000000+menuSequence(x,orderMap):menuSequence(x,orderMap));}
// Ordered food categories: burgers, fries/sides, nuggets, then the remaining types.
const FOOD_TYPE_ORDER=['main','side','protein','hot','pizza','shawarma','rolls','drink','dessert','combo'];
function foodTypeRank(x){const i=FOOD_TYPE_ORDER.indexOf(itemType(x));return i<0?FOOD_TYPE_ORDER.length:i;}
function foodTypeCompare(x,y){return foodTypeRank(x)-foodTypeRank(y)||String(x.name).localeCompare(String(y.name),'ru',{sensitivity:'base'});}
function offerTypeRank(x){return Math.min(FOOD_TYPE_ORDER.length,...x.items.map(foodTypeRank));}
function foodOfferCompare(x,y){return offerTypeRank(x)-offerTypeRank(y)||groupTitle(x.items).localeCompare(groupTitle(y.items),'ru',{sensitivity:'base'});}
function menuSorted(items,sort,allProducts){const orderMap=new Map(allProducts.map((x,i)=>[x.id,i]));const byName=(x,y)=>x.name.localeCompare(y.name,'ru',{sensitivity:'base'});const modes={type:foodTypeCompare,az:byName,za:(x,y)=>-byName(x,y),new:(x,y)=>menuCreated(y,orderMap)-menuCreated(x,orderMap),old:(x,y)=>menuCreated(x,orderMap)-menuCreated(y,orderMap),expensive:(x,y)=>(Number.isFinite(menuPrice(y))?menuPrice(y):-1)-(Number.isFinite(menuPrice(x))?menuPrice(x):-1),cheap:(x,y)=>menuPrice(x)-menuPrice(y),taste:(x,y)=>itemTaste(y)-itemTaste(x)};const compare=modes[sort];return compare?items.slice().sort((x,y)=>compare(x,y)||menuSequence(x,orderMap)-menuSequence(y,orderMap)):items;}
function offerCreated(x){return Math.max(0,...x.items.map(item=>menuCreated(item,new Map())));}
const rub=x=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(x)||0)+' ₽';
const num=x=>x===null||x===undefined||x===''?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(Number(x)||0);
const safe=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const uid=prefix=>prefix+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const groupsOfPlaces=()=>state.customPlaces;
// One product can have several sizes. Legacy menu IDs and old combo components are mapped to variants.
const SIZE_FAMILIES=[];
const LEGACY_SIZES={};
for(const [base,ids,kind,unit] of SIZE_FAMILIES){for(const id of ids){const product=MENU.find(x=>x.id===id);const value=unit==='г'?product.weight:Number((product.name.match(/(\d+) шт/)||[])[1]);LEGACY_SIZES[id]=base+'@'+value;}}
const DRINK_SIZES=[300,400,500];
const drinkLabel=ml=>(ml/1000).toFixed(1).replace('.',',')+' л';
function representativeVariant(variants){const sorted=(variants||[]).filter(v=>v&&Number.isFinite(Number(v.value))).slice().sort((a,b)=>Number(a.value)-Number(b.value));return sorted[Math.floor(sorted.length/2)]||null;}
function cataloguePhoto(x){if(x.variants?.length){const preferred=representativeVariant(x.variants);return preferred?.photo||x.variants.slice().sort((a,b)=>Number(b.value)-Number(a.value)).find(v=>v.photo)?.photo||null;}return x.photo||null;}
function sizeVariant(x,opt){return {...x,id:x.id+'@'+opt.value,parentId:x.id,name:x.name+' · '+opt.label,price:opt.price==null||opt.price===''?null:Number(opt.price),weight:opt.weight==null?null:Number(opt.weight),kcal:opt.kcal==null?null:Number(opt.kcal),protein:opt.protein==null?null:Number(opt.protein),fat:opt.fat==null?null:Number(opt.fat),carbs:opt.carbs==null?null:Number(opt.carbs),photo:opt.photo||null,variants:null};}
function withSizes(x){if(x.variants?.length||x.liveSource)return x;
 if(itemType(x)==='drink'){
  const source=Number(x.volumeMl)||300,prices=x.drinkPrices||{};
  return {...x,variants:DRINK_SIZES.map(v=>{const ratio=v/source;return {value:v,label:drinkLabel(v),price:prices[v]??(v===source?x.price:null),weight:Math.round(x.weight*ratio*100)/100,kcal:Math.round(x.kcal*ratio*100)/100,protein:Math.round(x.protein*ratio*100)/100,fat:Math.round(x.fat*ratio*100)/100,carbs:Math.round(x.carbs*ratio*100)/100};})};
 }
 return x;
}
function catalogueBase(){
 const skip=new Set(SIZE_FAMILIES.flatMap(x=>x[1].slice(1)));
 return [...MENU.filter(x=>!x.combo&&!skip.has(x.id)&&!state.deletedSystemProducts.includes(x.id)),...state.customProducts].map(x=>{
  const family=SIZE_FAMILIES.find(f=>f[0]===x.id);if(!family){const sized=withSizes(x);return sized.variants?.length?{...sized,photo:cataloguePhoto(sized)}:sized;}
  if(state.productOverrides[x.id]?.variants?.length)return {...x,photo:cataloguePhoto(x)};
  const [base,ids,kind,unit]=family;
  const variants=ids.map(id=>{const o=MENU.find(y=>y.id===id),value=Number(LEGACY_SIZES[id].split('@')[1]);return {value,label:unit==='г'?value+' г':value+' шт',price:o.price,weight:o.weight,kcal:o.kcal,protein:o.protein,fat:o.fat,carbs:o.carbs,photo:o.photo||null};});
  const sized={...x,name:x.name.replace(/ · .*/,''),mealType:kind,variants};return {...sized,photo:cataloguePhoto(sized)};
 });
}
function normalizeToken(token){return LEGACY_SIZES[token]||String(token);}
function resolvePart(token,dict){const norm=normalizeToken(token),[id,v]=String(norm).split('@'),x=dict.get(id);if(!x)return null;if(v&&x.variants?.length){const variant=x.variants.find(y=>String(y.value)===v);return variant?sizeVariant(x,variant):null;}return x.variants?.length?sizeVariant(x,x.variants[0]):x;}
function products(){const base=catalogueBase(),dict=new Map(base.map(x=>[x.id,x]));
 const combos=[...MENU.filter(x=>x.combo&&!state.deletedSystemCombos.includes(x.id)),...state.customCombos];
 const mapped=combos.map(x=>{
  if(!x.partIds?.length)return x;
  const entries=x.partIds.map(id=>resolvePart(id,dict));if(entries.some(x=>!x))return null;
  const sum=k=>entries.some(x=>x[k]==null)?null:Math.round(entries.reduce((n,y)=>n+Number(y[k]||0),0)*100)/100;
  return {...x,weight:sum('weight'),kcal:sum('kcal'),protein:sum('protein'),fat:sum('fat'),carbs:sum('carbs'),parts:entries.map(y=>y.name),partIds:x.partIds.map(normalizeToken),photos:entries.map(y=>y.photo).filter(Boolean),visualParts:entries};
 }).filter(Boolean);return [...base,...mapped,...mapped.flatMap(x=>alternativeCombos(x,dict))];
}
// Cartesian product of permitted replacements: simultaneous swaps across multiple slots.
// Real menus have few alternatives; do not silently discard multi-slot combinations.
function alternativeCombos(combo,baseLookup){
 if(!combo.combo||!combo.partIds?.length||!Array.isArray(combo.swaps)||!combo.swaps.length)return [];
 const source=combo.partIds.map(id=>resolvePart(id,baseLookup));if(source.some(x=>!x))return [];
 const slots=new Map();
 for(const rule of combo.swaps){
  const slot=Number(rule.slot);if(!Number.isInteger(slot)||slot<0||slot>=source.length)continue;
  const values=slots.get(slot)||[];
  for(const opt of rule.options||[]){
   const item=resolvePart(opt.id,baseLookup),delta=Number(opt.delta);
   if(!item||item.chain!==combo.chain||!Number.isFinite(delta)||Math.abs(delta)>100000)continue;
   if(item.id===source[slot].id)continue;
   if(!values.some(x=>x.item.id===item.id))values.push({item,delta});
  }
  if(values.length)slots.set(slot,values);
 }
 const rules=[...slots].map(([slot,opts])=>({slot,opts}));if(!rules.length)return [];
 const result=[],MAX_VARIANTS=combo.liveSource?64:4096;
 const walk=(i,parts,delta,changes)=>{
  if(result.length>=MAX_VARIANTS)return;
  if(i===rules.length){
   if(!changes.length||Number(combo.price)+delta<=0)return;
   const sum=k=>parts.some(x=>x[k]==null)?null:Math.round(parts.reduce((n,x)=>n+Number(x[k]||0),0)*100)/100;
   result.push({...combo,id:combo.id+'~'+changes.map(x=>x.slot+'-'+x.toId).join('~'),
     name:combo.name+' · '+changes.map(x=>x.from+' → '+x.to).join('; '),
     price:Math.round((Number(combo.price)+delta)*100)/100,
     partIds:parts.map(x=>x.id),parts:parts.map(x=>x.name),visualParts:parts,
     weight:sum('weight'),kcal:sum('kcal'),protein:sum('protein'),fat:sum('fat'),carbs:sum('carbs'),
     photos:parts.map(x=>x.photo).filter(Boolean),swaps:[],swapApplied:changes.length===1?changes[0]:changes,appliedSwaps:changes,comboRoot:combo.id});return;
  }
  const {slot,opts}=rules[i];walk(i+1,parts,delta,changes);
  for(const opt of opts){const next=[...parts];next[slot]=opt.item;
   walk(i+1,next,delta+opt.delta,[...changes,{slot,from:source[slot].name,to:opt.item.name,toId:opt.item.id,delta:opt.delta}]);
  }
 };
 walk(0,source,0,[]);
 return result;
}

function offerProducts(){return products().filter(x=>!x.liveUnavailable&&!x.liveUnverified&&!x.visualParts?.some(y=>y.liveUnavailable||y.liveUnverified)).flatMap(x=>!x.combo&&x.variants?.length?x.variants.map(y=>sizeVariant(x,y)):[x]).filter(x=>['weight','kcal','protein','fat','carbs'].every(k=>x[k]!=null&&Number.isFinite(Number(x[k])))&&!x.sourceRecord?.nutrition?.sourceInconsistency&&!x.sourceRecord?.nutrition?.sourceDisagreement);}
function comboOptions(place){return products().filter(x=>x.chain===place&&!x.combo).flatMap(x=>x.variants?.length?x.variants.map(y=>sizeVariant(x,y)):[x]);}
let imageDraft=null,searchTerm='';

function save(){try{const json=JSON.stringify(state);if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.saveState==='function'){if(!ParabyteNative.saveState(json))throw Error('Не удалось записать файл данных');localStorage.removeItem?.(STORAGE_KEY);}else localStorage.setItem(STORAGE_KEY,json);return true;}catch(e){flash='Недостаточно памяти на устройстве. Экспортируй меню или уменьши фото.';flashError=true;return false;}}
if(state.unifiedCatalogueRemoved&&!state.unifiedCatalogueCleanupSaved){state.unifiedCatalogueCleanupSaved=true;save();}
let previousView='today',updateSettingsOpen=false;let toastTimer=null,toastHideTimer=null,toastNode=null,layoutMotion=null,lastRenderedView=null,visibleMenuItems=null,visibleOffers=null,tripEditOpen=false,groupSearchEditing=false,settingsPanels={group:false,history:false};
function showToast(message,error=false){if(!message||!document.createElement)return;clearTimeout(toastTimer);clearTimeout(toastHideTimer);toastNode?.remove();const node=document.createElement('div');node.className='app-toast'+(error?' error':'');node.setAttribute('role',error?'alert':'status');node.textContent=message;document.body.appendChild(node);toastNode=node;toastTimer=setTimeout(()=>{node.classList.add('leaving');toastHideTimer=setTimeout(()=>{node.remove();if(toastNode===node)toastNode=null;},state.animations===false?0:140);},error?5500:3000);}
function tell(msg,error=false){flash=msg;flashError=error;render();}
function tab(t){const next=t==='settings'&&view==='settings'?previousView:t;if(next==='settings'&&view!=='settings')previousView=view;if(next==='week'&&view!=='week')calendarOffset=0;view=next;openMeal='';openProduct='';offerCount=4;editing='';addChoice=false;catalogAdd='';expanded=false;flash='';render();window.scrollTo(0,0);}
function label(level){return ({meal:'Обед',snack:'Перекус',home:'Короткий день',excluded:'Не учитывается',off:'Нет пар',unknown:'Нет группы',eaten:'Уже поел',skip:'Не буду есть'})[level]||'—';}
function dayStrip(){const now=isoDate(new Date());return `<div class="days">${Array.from({length:7},(_,i)=>{let d=addDays(now,i);return `<button data-day="${d}" class="${selectedDate===d?'active':''}"><small>${safe(wdFormat(d))}</small><b>${d.slice(8)}</b></button>`}).join('')}</div>`;}
function assessment(date){return dayAssessment(state,date);}
function budget(date){return dailyAllowance(state,date,isoDate(new Date()));}
function previousMeals(date){const prev=state.history.filter(x=>x.type==='food'&&daysBetween(x.dateKey,date)>=0&&daysBetween(x.dateKey,date)<=10).map(x=>({key:x.key,chain:x.chain,ids:x.ids||[]}));for(let i=0;i<Math.max(0,Math.min(7,daysBetween(isoDate(new Date()),date)));i++){const d=addDays(isoDate(new Date()),i),limit=budget(d);if(limit===null)continue;const x=recommendMeals(state,d,limit,offerProducts(),groupsOfPlaces(),prev)[0];if(x)prev.push({key:x.key,chain:x.chain,ids:x.items.map(v=>v.id)});}return prev;}
function context(date){const a=assessment(date),limit=['eaten','skip','excluded'].includes(a.level)?0:manualLimit===null?budget(date):capDailyFoodBudget(state,date,Math.max(0,manualLimit));return {a,limit,offers:limit===null?[]:recommendMeals(state,date,limit,offerProducts(),groupsOfPlaces(),previousMeals(date),true)};}
// Visual priority is independent of order in a combo array. An entree stays in front.
function mealPhotoParts(items){
 const entries=[];
 for(const product of items){
  const parts=product.combo&&product.visualParts?.length?product.visualParts:[product];
  for(const part of parts){
   const photo=cataloguePhoto(part);
   if(typeof photo!=='string'||(!/^data:image\/(png|jpeg|webp);base64,/.test(photo)&&!(typeof LiveMenus!=='undefined'&&LiveMenus.photo(photo))))continue;
   const kind=itemType(part),priority=({main:100,hot:105,pizza:110,shawarma:105,rolls:103,protein:70,side:55,drink:35,dessert:25})[kind]||60;
   const key=part.id||photo;const existing=entries.find(x=>x.key===key);
   if(existing)existing.count++;else entries.push({key,src:photo,name:part.name,count:1,priority,kind});
  }
 }
 return entries.sort((a,b)=>b.priority-a.priority||b.count-a.count);
}
function mealPhotos(items,detail=false){const all=mealPhotoParts(items),shown=detail?all:all.slice(0,6);
 if(!shown.length)return '<div class="food-emoji">🍱</div>';
 const tiles=shown.map((p,i)=>`<div class="photo-tile pos${i} type-${safe(p.kind)}"><img src="${safe(p.src)}" alt="${safe(p.name)}"/>${p.count>1?`<span class="photo-qty">×${p.count}</span>`:''}</div>`).join('');
 const large=shown.length>=4;return `<div class="meal-collage layout-${shown.length}${large?' large-meal':''}${large&&detail?' full-meal':''} ${shown.some(p=>p.kind==='drink')?'has-drink':''} ${shown.some(p=>p.kind==='side')?'has-side':''}">${tiles}${all.length>4?`<span class="photo-extra">+${all.length-4}</span>`:''}</div>`;
}

function viewSwitch(key){const v=state[key]==='list'?'list':'grid';return '<div class="layout-switch" data-selected="'+v+'" role="group" aria-label="Вид отображения"><button type="button" data-layout-key="'+key+'" data-layout-value="list" aria-pressed="'+(v==='list')+'">☰ Список</button><button type="button" data-layout-key="'+key+'" data-layout-value="grid" aria-pressed="'+(v==='grid')+'">▦ Плитки</button></div>';}
function menuResultsHtml(items){return state.menuView==='list'?'<div class="catalog">'+(items.map(productRow).join('')||'<p>В этой категории пока пусто.</p>')+'</div>':'<div class="product-grid"><button class="add-tile" data-action="add-menu-tile"><span>＋</span><b>Добавить</b><small>Продукт или комбо</small></button>'+items.map(productTile).join('')+'</div>';}
function offerResultsHtml(items){return '<div class="offers '+(state.offerView==='list'?'offers-list':'offers-tiles')+'">'+items.map((x,i)=>card(x,offerSort==='recommended'?i:i+1)).join('')+'</div>';}
function switchLayoutFast(key,to){const target=document.querySelector?.(key==='menuView'?'.catalog, .product-grid':'.offers');const control=document.querySelector?.('.layout-switch [data-layout-key="'+key+'"]')?.parentElement;if(!target||!control)return false;const items=key==='menuView'?visibleMenuItems:visibleOffers;if(!items)return false;target.outerHTML=key==='menuView'?menuResultsHtml(items):offerResultsHtml(items);control.dataset.selected=to;control.querySelectorAll('button[data-layout-key]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.layoutValue===to)));return true;}

function dayStatusButtons(day){const status=mealDayStatus(state,day),level=assessment(day).level,future=day>isoDate(new Date());let controls;if(level==='excluded')controls='<button type="button" data-meal-status="include">Учитывать день</button>';else if(status==='include')controls='<button type="button" data-meal-status="normal">Автоучёт</button><button type="button" data-meal-status="skip">Не буду есть</button>';else if(status==='skip'||status==='eaten')controls='<button type="button" data-meal-status="normal">Учитывать день</button>';else controls=(future?'':'<button type="button" data-meal-status="eaten">✓ Уже поел</button>')+'<button type="button" data-meal-status="skip">Не буду есть</button>';return '<div class="day-status">'+controls+'</div>';}
function sortOptions(selected,includeRecommended=true){const options=[...(includeRecommended?[['recommended','Рекомендуемые']]:[['original','По умолчанию']]),['type','По типам (А–Я)'],['az','От А до Я'],['za','От Я до А'],['new','Сначала новые'],['old','Сначала старые'],['expensive','Сначала дорогие'],['cheap','Сначала дешёвые'],['taste','Сначала вкусные'],...(includeRecommended?[['kcal','Больше калорий'],['protein','Больше белка'],['weight','Больше масса'],['value','Ккал за рубль']]:[])];return options.map(([key,label])=>'<option value="'+key+'" '+(selected===key?'selected':'')+'>'+label+'</option>').join('');}
function filteredOffers(offers){const out=offers.filter(x=>(offerChain==='Все'||x.chain===offerChain)&&(!offerDrink||x.drink)&&(offerKind==='all'||(offerKind==='single'?x.items.length===1&&!x.items[0].combo:offerKind==='combo'?x.items.length===1&&x.items[0].combo:offerKind==='combo-product'?x.items.some(i=>i.combo)&&x.items.some(i=>!i.combo):offerKind==='combo-combo'?x.items.filter(i=>i.combo).length>=2:x.items.length>1&&!x.items.some(i=>i.combo))));const itemScore=x=>{const ratings=x.items.map(itemTaste).filter(Boolean);return ratings.length?ratings.reduce((sum,n)=>sum+n,0)/ratings.length:0;};const dateScore=x=>Math.max(...x.items.map(y=>menuCreated(y,new Map())));const sorts={type:foodOfferCompare,az:(a,b)=>groupTitle(a.items).localeCompare(groupTitle(b.items),'ru',{sensitivity:'base'}),za:(a,b)=>groupTitle(b.items).localeCompare(groupTitle(a.items),'ru',{sensitivity:'base'}),new:(a,b)=>dateScore(b)-dateScore(a),old:(a,b)=>dateScore(a)-dateScore(b),taste:(a,b)=>itemScore(b)-itemScore(a),cheap:(a,b)=>a.price-b.price,expensive:(a,b)=>b.price-a.price,kcal:(a,b)=>b.kcal-a.kcal,protein:(a,b)=>b.protein-a.protein,weight:(a,b)=>b.weight-a.weight,value:(a,b)=>b.kcal/b.price-a.kcal/a.price};if(sorts[offerSort])out.sort(sorts[offerSort]);return out;}
function offerControls(offers){const option=(v,n,s)=>'<option value="'+safe(v)+'" '+(v===s?'selected':'')+'>'+safe(n)+'</option>';return '<div class="offer-controls"><label>Заведение<select id="offer-chain">'+['Все',...new Set(offers.map(x=>x.chain))].map(x=>option(x,x,offerChain)).join('')+'</select></label><label>Тип<select id="offer-kind">'+[['all','Все варианты'],['single','Один продукт'],['combo','Готовые комбо'],['combo-product','Комбо + товар'],['combo-combo','Комбо + комбо'],['multi','Только товары']].map(([v,n])=>option(v,n,offerKind)).join('')+'</select></label><label>Сортировка<select id="offer-sort">'+sortOptions(offerSort,true)+'</select></label><div class="drink-filter-field"><span>Напиток</span><button type="button" class="drink-filter" data-action="toggle-offer-drink" aria-pressed="'+offerDrink+'">С напитком: '+(offerDrink?'Вкл':'Выкл')+'</button></div><button class="subtle" data-action="reset-offer-filters">Сбросить</button>'+viewSwitch('offerView')+'</div>';}
function offerList(offers){const shown=filteredOffers(offers);visibleOffers=shown.slice(0,offerCount);return offerControls(offers)+'<p class="muted">Найдено '+shown.length+' вариантов · показано '+Math.min(offerCount,shown.length)+'</p>'+offerResultsHtml(visibleOffers)+(!shown.length?'<div class="empty">Нет вариантов по выбранным фильтрам.</div>':'')+'<div class="offer-more">'+(shown.length>offerCount?'<button class="primary" data-action="more">Ещё варианты</button>':'')+(offerCount>4?'<button class="subtle" data-action="collapse-offers">Свернуть</button>':'')+'</div>';}
function card(x,i){if(state.offerView!=='list')return '<button class="offer offer-tile '+(i===0?'best':'')+'" data-meal="'+safe(x.key)+'"><div class="tile-visual">'+mealPhotos(x.items)+'</div><div class="tile-meta">'+safe(x.chain)+(i===0?' · Советуем':'')+'</div><b class="tile-name">'+safe(groupTitle(x.items))+'</b><small>'+num(x.kcal)+' ккал · Б '+num(x.protein)+' г · '+num(x.weight)+' г</small><strong class="tile-price">'+rub(x.price)+'</strong></button>';return `<button class="offer ${i===0?'best':''}" data-meal="${safe(x.key)}"><div class="offer-meta"><span>${safe(x.chain)}</span>${i===0?'<span class="tag">Советуем</span>':''}</div><div class="offer-main">${mealPhotos(x.items)}<div class="offer-info"><b>${safe(groupTitle(x.items))}</b><small>${num(x.kcal)} ккал · Б ${num(x.protein)} г · ${num(x.weight)} г</small><em>${safe(x.reason)}</em></div><div class="offer-price"><strong>${rub(x.price)}</strong><span>Подробнее '+uiIcon('right')+'</span></div></div></button>`;}
function mealForModal(){return context(selectedDate).offers.find(x=>x.key===openMeal);}
function modal(){const x=mealForModal();if(!x)return '';const partCounts=new Map();for(const p of x.items)partCounts.set(p.name,(partCounts.get(p.name)||0)+1);const ingredients=x.items.filter(i=>i.combo).flatMap(i=>i.parts||[]);
return `<div class="shade" data-action="close"><section class="sheet" role="dialog" aria-modal="true"><div class="sheet-top"><small>${safe(x.chain)}</small><button data-action="close">✕</button></div><h2>${safe(groupTitle(x.items))}</h2><div class="modal-photo">${mealPhotos(x.items,true)}</div><div class="big-price">${rub(x.price)}</div><div class="nutrition">${[['Ккал',x.kcal],['Белки',x.protein],['Жиры',x.fat],['Углеводы',x.carbs],['Масса',x.weight]].map(([k,v])=>`<div><small>${k}</small><b>${num(v)}${k==='Масса'?' г':''}</b></div>`).join('')}</div><h3>Состав</h3><div class="parts">${[...partCounts].map(([n,k])=>`<p>${safe(n)}${k>1?' ×'+k:''}</p>`).join('')}${ingredients.length?`<small>Внутри комбо: ${safe(ingredients.join(', '))}</small>`:''}</div><p class="muted">${safe(x.reason)}. Расчёт на основе указанных КБЖУ, это не медицинская оценка сытости.</p>${selectedDate===isoDate(new Date())?`<button class="primary full" data-buy="${safe(x.key)}">Купил · ${rub(x.price)}</button>`:''}</section></div>`;}
function tripFareSelect(value){return '<select name="tripFare" aria-label="Тариф поездки">'+[35,42,46].map(v=>'<option value="'+v+'" '+(Number(value)===v?'selected':'')+'>'+v+' ₽</option>').join('')+'</select>';}
function tripFareRow(value,index){return '<div class="transit-fare-row"><span>Поездка '+(index+1)+'</span><button type="button" class="transit-remove-trip" data-trip-remove="'+index+'" aria-label="Удалить поездку '+(index+1)+'">−</button>'+tripFareSelect(value)+'</div>';}
function transitQuickAction(day,assessment){
 if(day!==isoDate(new Date()))return '';
 const paid=state.history.find(h=>h.type==='travel'&&h.dateKey===day);
 const fares=tripFaresForDay(state,day),trips=fares.length;
 const total=paid?Number(paid.price):scheduledTransitCost(state,day);
 return `<section class="transit-quick">
 <div class="transit-quick-main"><div><small>Проезд сегодня</small><b>${trips} ${trips===1?'поездка':trips>=2&&trips<=4?'поездки':'поездок'} · ${rub(total)}</b></div>
 <div class="transit-buttons"><button type="button" class="transit-pay" data-action="travel" ${paid||!scheduledRides(state,day)?'disabled':''}>${paid?'Учтён ✓':!scheduledRides(state,day)?'Нет расходов':'Учесть'}</button><button type="button" class="transit-edit" data-action="transit-edit" aria-expanded="${tripEditOpen}">Настроить</button></div></div>
 ${tripEditOpen?`<form id="transit-form" class="transit-editor"><div class="transit-fare-list" id="transit-fare-list">${fares.map((v,i)=>tripFareRow(v,i)).join('')}</div><button type="button" class="transit-add-trip" data-trip-add="1" ${fares.length>=6?'disabled':''}>+ Добавить поездку</button><div class="transit-editor-total">Сумма: <b>${rub(scheduledTransitCost(state,day))}</b></div><button class="primary" type="submit">Сохранить</button><p class="muted">Для каждой поездки можно выбрать отдельный тариф. Уже учтённый расход будет пересчитан.</p></form>`:''}
 </section>`;
}
function refreshTripEditor(form){
 if(!form)return;
 const rows=Array.from(form.querySelectorAll('.transit-fare-row'));
 rows.forEach((row,i)=>{const title=row.querySelector('span');if(title)title.textContent='Поездка '+(i+1);const remove=row.querySelector('[data-trip-remove]');if(remove){remove.dataset.tripRemove=String(i);remove.setAttribute('aria-label','Удалить поездку '+(i+1));}});
 const add=form.querySelector('[data-trip-add]');if(add)add.disabled=rows.length>=6;
 const total=form.querySelector('.transit-editor-total b');
 if(total){const fareValues=rows.map(row=>Number(row.querySelector('select[name=tripFare]')?.value));const prepaid=state.history.some(x=>x.type==='travel-out'&&x.dateKey===isoDate(new Date()))?1:0;total.textContent=rub(fareValues.slice(prepaid).reduce((sum,v)=>sum+v,0));}
}
function saveTransitSettings(faresInput,legacyFare){
 const day=isoDate(new Date()),paid=state.history.find(h=>h.type==='travel'&&h.dateKey===day);
 const fares=Array.isArray(faresInput)?faresInput.map(Number):Array.from({length:Number(faresInput)},()=>Number(legacyFare));
 if(fares.length>6||fares.some(v=>![35,42,46].includes(v)))return tell('Укажи от 0 до 6 поездок с тарифом 35, 42 или 46 ₽',true);
 const prepaid=state.history.some(h=>h.type==='travel-out'&&h.dateKey===day)?1:0;
 const newPrice=fares.slice(prepaid).reduce((sum,v)=>sum+v,0);
 const difference=paid?Math.round((newPrice-Number(paid.price))*100)/100:0;
 if(paid&&Number(state.balance)<difference)return tell('Недостаточно денег для увеличения проезда',true);
 if(paid){state.balance=Math.round((Number(state.balance)-difference)*100)/100;paid.price=newPrice;paid.rides=fares.length;paid.fare=fares.length&&fares.every(v=>v===fares[0])?fares[0]:null;paid.fares=fares.slice();}
 state.tripOverrides[day]=fares.length;state.tripFareItems=state.tripFareItems||{};state.tripFareItems[day]=fares.slice();
 state.tripFares[day]=fares[0]??fareForDay(state,day);
 tripEditOpen=false;
 if(save())return tell(paid?'Списание проезда пересчитано':'Настройки проезда сохранены');
}
function today(){const day=selectedDate,{a,limit,offers}=context(day),f=finance(state,isoDate(new Date()),day);const title=day===isoDate(new Date())?'Сегодня':dayFormat(day);
return `<div class="page-heading"><small>ПАРАБАЙТ / ВЫБОР ЕДЫ</small><h1>${safe(title)}, что поесть?</h1></div>${dayStrip()}
<section class="day-info"><div class="day-stats"><span>${label(a.level)}</span><span>${a.lessons?num(a.hours)+' ч вне дома · '+a.lessons+' пар':'Учебный день'}</span></div>${['meal','snack','home'].includes(a.level)?'':`<h2>${safe(a.title)}</h2><p>${safe(a.detail)}</p>`}${a.window?`<div class="when">🕒 ${safe(a.window.label)}</div>`:''}${dayStatusButtons(day)}</section>
${transitQuickAction(day,a)}
${state.payday&&isoDate(new Date())>=state.payday&&Number(state.scholarship)>0?`<button class="primary full" data-action="receive-stipend">Стипендия поступила · +${rub(state.scholarship)}</button><p class="muted">Подтверди после первой поездки. Остаток и начисление будут учтены один раз.</p>`:''}${f.valid?`<div class="money"><div><small>На еду сегодня</small><b>${rub(budget(day)||0)}</b></div><div><small>${f.projected?'Прогноз после стипендии':'Свободно до стипендии'}</small><b>${rub(f.available)}</b></div></div>`:'<button class="hint" data-tab="settings">Укажи баланс и дату стипендии →</button>'}
${['eaten','skip','excluded'].includes(a.level)?'<div class="empty">День не учитывается в бюджете питания.</div>':a.level==='unknown'?'<button class="primary full" data-tab="settings">Выбрать учебную группу</button>':a.level==='off'?'<div class="empty">Без занятий. Можно поесть дома.</div>':`<div class="row-title"><h2>Что выбрать</h2><label>до <input id="limit-input" type="number" min="0" ${state.maxDailyFood!=null?`max="${capDailyFoodBudget(state,day,null)}"`:''} step="0.01" value="${limit??350}"/> ₽</label></div>${a.level==='home'?'<p class="muted">День короткий, но можно выбрать еду по желанию.</p>':''}${offers.length?offerList(offers):'<div class="empty">Нет вариантов на заданную сумму. Добавь блюда и цены или увеличь лимит.</div>'}`}
`;}
function stipendMonthStart(today,payday,anchor,offset=0){
 const day=Math.min(31,Math.max(1,Number(anchor)||Number(payday.slice(-2))||1));
 const monthly=(year,month)=>{const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();return new Date(Date.UTC(year,month,Math.min(day,last))).toISOString().slice(0,10);};
 const pay=new Date(parseISO(payday)),now=new Date(parseISO(today));
 let months=(now.getUTCFullYear()-pay.getUTCFullYear())*12+now.getUTCMonth()-pay.getUTCMonth();
 let start=monthly(pay.getUTCFullYear(),pay.getUTCMonth()+months);
 if(start>today)months--;
 start=monthly(pay.getUTCFullYear(),pay.getUTCMonth()+months+offset);
 return start;
}
function week(){
 const today=isoDate(new Date()),anchor=state.payday||today,mode=state.monthMode==='stipend'&&state.payday?'stipend':'calendar';
 let start,end,title;
 if(mode==='stipend'){
  const anchorDay=Number(state.stipendAnchor)||Number(anchor.slice(-2));
  start=stipendMonthStart(today,anchor,anchorDay,calendarOffset);
  end=nextPayday(start,anchorDay);title='С '+dayFormat(start)+' по '+dayFormat(addDays(end,-1));
 }else{
  const d=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-1+calendarOffset,1));
  start=d.toISOString().slice(0,10);end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)).toISOString().slice(0,10);
  title=d.toLocaleDateString('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
 }
 const count=Math.min(35,daysBetween(start,end)),first=(new Date(parseISO(start)).getUTCDay()+6)%7,entries=Array.from({length:count},(_,i)=>{const date=addDays(start,i),assessment=dayAssessment(state,date),limit=dailyAllowance(state,date,today);return {date,assessment,limit};});
 const included=entries.filter(x=>x.assessment.weight>0),excluded=entries.filter(x=>x.assessment.level==='excluded').length;
 return '<div class="page-heading"><small>ПЛАНИРОВАНИЕ ПИТАНИЯ</small><h1>Месяц</h1></div><div class="month-controls"><label>Период учёта<select id="month-mode"><option value="calendar" '+(mode==='calendar'?'selected':'')+'>Календарный месяц</option><option value="stipend" '+(mode==='stipend'?'selected':'')+' '+(!state.payday?'disabled':'')+'>От стипендии до стипендии</option></select></label><div class="month-nav"><button data-month-step="-1" aria-label="Предыдущий месяц">'+uiIcon('back')+'</button><b>'+safe(title)+'</b><button data-month-step="1" aria-label="Следующий месяц">'+uiIcon('right')+'</button></div></div><div class="month-summary"><span>Дней с питанием: <b>'+included.length+'</b></span><span>Исключено по длительности: <b>'+excluded+'</b></span><span>Порог: <b>'+num(minimumMealHours(state))+' ч</b></span></div><div class="month-weekdays">'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>'<span>'+x+'</span>').join('')+'</div><div class="month-grid">'+Array.from({length:first},()=>'<span class="month-empty"></span>').join('')+entries.map(({date,assessment:x,limit})=>'<button class="month-day '+(x.weight>0?'counted':'excluded')+' '+(date===today?'current':'')+'" data-day-open="'+date+'"><b>'+Number(date.slice(-2))+'</b><small>'+safe(label(x.level))+'</small><span>'+(x.weight>0&&limit!==null?rub(limit):'—')+'</span></button>').join('')+'</div><p class="muted">Нажми на день, чтобы посмотреть предложения или вручную исключить его из расчёта. Поездки учитываются отдельно от питания.</p>';
}
function productTile(x){const variants=x.variants||[],prices=variants.map(v=>v.price).filter(p=>p!=null&&Number.isFinite(Number(p)));const displayPrice=variants.length?(prices.length?'от '+rub(Math.min(...prices)):'Нет цены'):(x.price==null?'Нет цены':rub(x.price));return '<article class="product-tile"><button class="tile-edit" type="button" data-product-open="'+safe(x.id)+'"><div class="tile-visual">'+mealPhotos([x])+'</div><div class="tile-meta">'+safe(x.chain)+' · '+safe(x.category||'Основное')+'</div><b class="tile-name">'+safe(x.name)+'</b><small>'+safe(variants.length?variants.map(v=>v.label).join(' / '):num(x.kcal)+' ккал · '+num(x.weight)+' г')+'</small><strong class="tile-price">'+displayPrice+'</strong>'+tasteLabel(x)+'</button>'+''+'</article>';}
function productDetail(){const base=products().find(x=>x.id===openProduct);if(!base)return '';const sizes=base.variants||[],v=sizes.find(x=>String(x.value)===productSize)||representativeVariant(sizes),x=v?sizeVariant(base,v):base;return '<div class="shade"><section class="sheet" role="dialog" aria-modal="true"><div class="sheet-top"><small>'+safe(base.chain)+'</small><button data-action="close-product">✕</button></div><h2>'+safe(base.name)+'</h2><div class="modal-photo">'+mealPhotos([x],true)+'</div>'+(sizes.length?'<div class="product-sizes">'+sizes.map(z=>'<button class="subtle" aria-pressed="'+(z===v)+'" data-product-size="'+safe(String(z.value))+'">'+safe(z.label)+'</button>').join('')+'</div>':'')+'<div class="big-price">'+(x.price==null?'Нет цены':rub(x.price))+'</div><div class="nutrition">'+[['Ккал',x.kcal],['Белки',x.protein],['Жиры',x.fat],['Углеводы',x.carbs],['Масса',x.weight]].map(([k,n])=>'<div><small>'+k+'</small><b>'+num(n)+(k==='Масса'?' г':'')+'</b></div>').join('')+'</div>'+(base.parts?.length?'<h3>Состав</h3><p>'+safe(base.parts.join(' + '))+'</p>':'')+(typeof LiveMenus!=='undefined'?liveProductInfo(base):'')+tasteEditor(base)+'<button class="primary full" data-edit="'+safe(base.id)+'">Редактировать</button>'+(base.liveSource&&!base.swapApplied?'<button type="button" class="subtle full live-remove" data-remove="'+safe(base.id)+'" '+(liveBusy?'disabled':'')+'>Удалить онлайн-позицию</button>':'')+'</section></div>';}
function chooseAddSheet(){return addChoice?'<div class="shade add-choice"><section class="sheet" role="dialog" aria-modal="true"><div class="sheet-top"><b>Что добавить?</b><button type="button" data-action="close-add-choice">✕</button></div><div class="form"><button class="primary full" data-add-kind="product">+ Продукт</button><button class="subtle full" data-add-kind="combo">+ Комбо / сет</button><button class="subtle full" data-add-kind="place">+ Точка питания</button></div></section></div>':'';}
function productRow(x){return `<div class="catalog-item"><div>${x.photo?`<img class="catalog-thumb" src="${safe(x.photo)}" alt=""/>`:""}<b>${safe(x.name)}</b><small>${safe(x.category||'Основное')} · ${x.variants?.length?x.variants.map(v=>v.label).join(' / ')+' · ':''}${num(x.kcal)} ккал · ${num(x.weight)} г</small></div><div><strong>${x.price==null?'Нет цены':rub(x.price)}</strong>${tasteLabel(x)}<button data-product-open="${safe(x.id)}">Подробнее</button></div></div>`;}

function placesPage(){const ps=groupsOfPlaces(),allProducts=products(),all=menuSorted(allProducts.filter(x=>!x.swapApplied&&!x.liveUnavailable).filter(x=>catalogPlace==='Все'||x.chain===catalogPlace).filter(x=>kindFilter==='Все'||itemType(x)===kindFilter).filter(x=>!searchTerm||x.name.toLowerCase().includes(searchTerm.toLowerCase())),state.menuSort||'original',allProducts);visibleMenuItems=all;
return `<div class="page-heading"><small>КАТАЛОГ И НАБОРЫ</small><h1>Моё меню</h1></div>${typeof LiveMenus!=='undefined'?liveMenuPanel():''}<div class="menu-layout">${viewSwitch('menuView')}</div>
<div class="catalog-actions ${state.menuView==='list'?'':'grid-actions'}"><details id="catalog-add-place" class="add-panel ${catalogAdd==='place'?'chosen-add':''}" ${catalogAdd==='place'?'open':''}><summary>+ Точка питания</summary><form id="place-form" class="form"><label>Название<input name="name" required maxlength="70" placeholder="Столовая"/></label><label>Корпуса рядом<input name="buildings" placeholder="1, 9"/></label><button class="primary full">Добавить</button></form></details>
<details id="catalog-add-product" class="add-panel ${catalogAdd==='product'?'chosen-add':''}" ${catalogAdd==='product'?'open':''}><summary>+ Продукт</summary><form id="product-form" class="form">${productFields(null,ps)}</form></details>
<details id="catalog-add-combo" class="add-panel ${catalogAdd==='combo'?'chosen-add':''}" ${catalogAdd==='combo'?'open':''}><summary>+ Комбо / сет</summary><form id="combo-form" class="form"><label>Точка<select name="place" id="combo-place">${ps.map(p=>`<option value="${safe(p.name)}">${safe(p.name)}</option>`).join('')}</select></label><label>Название<input name="name" required maxlength="100"/></label><label>Цена сета, ₽<input name="price" type="number" min="0.01" step="0.01" required/></label><div id="combo-items">${comboPickers(ps[0]?.name||'')}</div><button type="button" class="subtle full" data-action="add-component">+ Компонент</button><button class="primary full">Сохранить сет</button></form></details>
<div class="import-export"><button data-action="export-menu">Экспорт</button><button data-action="import-menu">Импорт</button><input id="menu-import-file" type="file" accept="application/json,.json,.har" hidden/></div></div>

<div class="filter-bar"><input id="catalog-search" type="search" value="${safe(searchTerm)}" placeholder="Поиск блюда"/><select id="catalog-place"><option value="Все">Все точки</option>${ps.map(p=>`<option value="${safe(p.name)}" ${catalogPlace===p.name?'selected':''}>${safe(p.name)}</option>`).join('')}</select><select id="kind-filter">${[['Все','Все типы'],['hot','Горячее'],['main','Основное'],['pizza','Пицца'],['shawarma','Шаурма'],['rolls','Роллы'],['drink','Напитки'],['side','Гарниры'],['dessert','Десерты'],['protein','Наггетсы'],['combo','Комбо / сет']].map(([id,n])=>`<option value="${id}" ${kindFilter===id?'selected':''}>${n}</option>`).join('')}</select><select id="catalog-sort" aria-label="Сортировка меню">${sortOptions(state.menuSort||'original',false)}</select></div>
${menuResultsHtml(all)}${editing?editModal():''}${chooseAddSheet()}`;}

const types=[['main','Основное / бургер'],['hot','Горячее блюдо'],['drink','Напиток'],['side','Гарнир'],['protein','Наггетсы / белковое'],['dessert','Десерт'],['pizza','Пицца'],['shawarma','Шаурма'],['rolls','Роллы']];
function typeCategory(type){return ({main:'Бургеры',hot:'Обеды',drink:'Напитки',side:'Гарниры',protein:'Наггетсы',dessert:'Десерты',pizza:'Пицца',shawarma:'Шаурма',rolls:'Роллы'})[type]||'Бургеры';}
function reorderHandle(){return '<div class="reorder-tools"><button type="button" class="drag-handle" aria-label="Перетащить" title="Перетащи вверх или вниз">⠿</button><button type="button" data-action="row-up" aria-label="Выше">'+uiIcon('up')+'</button><button type="button" data-action="row-down" aria-label="Ниже">'+uiIcon('down')+'</button></div>';}
function variantRows(x){let opts=x?.variants||withSizes(x||{}).variants||[];
 if(!opts.length)opts=[{value:100,label:'100 г',price:'',weight:100,kcal:0,protein:0,fat:0,carbs:0}];
 return `<div class="variant-rows">${opts.map((v,i)=>`<div class="variant-row" data-photo="${safe(v.photo||'')}"><b>Размер ${i+1}</b>${reorderHandle()}<div class="form-two">${[['value','Размер / количество'],['label','Подпись'],['price','Цена, ₽'],['weight','Вес, г'],['kcal','Ккал'],['protein','Белки'],['fat','Жиры'],['carbs','Углеводы']].map(([k,title])=>`<label>${title}<input name="variant_${k}" ${k==='label'?'type="text"':'type="number" min="0" step="0.01"'} value="${safe(v[k]??'')}"/></label>`).join('')}</div><label>Фото этого размера (PNG, JPG, WebP)<input type="file" class="variant-photo-input" accept="image/png,image/jpeg,image/webp"/></label><div class="variant-photo-preview">${v.photo?`<img src="${safe(v.photo)}" alt="Фото варианта"/>`:''}</div><button type="button" data-action="clear-variant-photo" class="subtle">Убрать фото</button><button type="button" data-action="remove-variant" class="subtle">Убрать размер</button></div>`).join('')}</div><button type="button" class="subtle" data-action="add-variant">+ Размер</button>`;}
function productFields(x,ps){const hasSizes=x?.variants?.length||itemType(x||{})==='drink';return `<label>Заведение<select name="place">${ps.map(p=>`<option value="${safe(p.name)}" ${p.name===x?.chain?'selected':''}>${safe(p.name)}</option>`).join('')}</select></label><label>Название<input name="name" required maxlength="90" value="${safe(x?.name||'')}"/></label><label>Категория<select name="kind" id="product-kind">${types.map(([v,n])=>`<option value="${v}" ${x&&itemType(x)===v?'selected':''}>${n}</option>`).join('')}</select></label>
<div class="form-two">${[['price','Цена, ₽'],['weight','Вес, г'],['kcal','Ккал'],['protein','Белки, г'],['fat','Жиры, г'],['carbs','Углеводы, г']].map(([id,n])=>`<label>${n}<input name="${id}" type="number" step="0.01" min="0" ${id==='price'?'':'required'} value="${safe(x?.[id]??'')}"/></label>`).join('')}</div>
<div class="base-photo-fields" ${hasSizes?'hidden':''}><label>Фото блюда (необязательно)<input class="photo-input" type="file" accept="image/png,image/jpeg,image/webp"/><small>Изображение сохраняется только на устройстве.</small></label><div class="photo-preview">${x?.photo?`<img alt="Фото блюда" src="${safe(x.photo)}"/>`:''}</div><button type="button" data-action="remove-photo" class="subtle">Убрать фото</button></div>
<details class="size-editor" ${hasSizes?'open':''}><summary>Размеры / количество (один продукт, несколько вариантов)</summary><label><input type="checkbox" name="useVariants" ${hasSizes?'checked':''}/> Использовать варианты размера</label><p class="muted">Каждый размер имеет собственную цену и точные КБЖУ. Например, наггетсы 3/6/9 шт. или фри 60/100/200 г.</p>${variantRows(x)}</details><button class="primary full">Сохранить</button>`;}

function productChoice(items,selected,name){const item=items.find(x=>x.id===selected)||items[0];return '<span class="product-choice"><select name="'+safe(name)+'" class="product-choice-value" required tabindex="-1" aria-hidden="true">'+items.map(x=>'<option value="'+safe(x.id)+'" '+(x.id===item?.id?'selected':'')+'>'+safe(x.name)+'</option>').join('')+'</select><button type="button" class="product-choice-button" data-action="choose-product">'+safe(item?.name||'Выбрать продукт')+' <span>'+uiIcon('right')+'</span></button></span>';}
function openProductPicker(items,onPick){const root=document.createElement('div');root.className='shade product-picker-shade';root.innerHTML='<section class="sheet picker-sheet" role="dialog" aria-modal="true" aria-label="Выбрать продукт"><div class="sheet-top"><b>Выбрать продукт</b><button type="button" class="picker-close">✕</button></div><input type="search" class="picker-search" placeholder="Поиск по названию" aria-label="Поиск продуктов"><div class="picker-filters"></div><div class="picker-items"></div></section>';
 const chains=['Все',...new Set(items.map(x=>x.chain))],types=['Все','Продукты','Комбо'];let chain='Все',kind='Все';
 const search=root.querySelector('.picker-search'),list=root.querySelector('.picker-items'),filters=root.querySelector('.picker-filters');
 const refresh=()=>{const q=search.value.trim().toLowerCase();const matches=items.filter(x=>(chain==='Все'||x.chain===chain)&&(kind==='Все'||(kind==='Комбо')===!!x.combo)&&(!q||(x.name+' '+x.chain).toLowerCase().includes(q)));list.innerHTML=matches.map((x,i)=>'<button class="picker-item" type="button" data-picker-index="'+i+'"><div class="picker-visual">'+mealPhotos([x])+'</div><div><b>'+safe(x.name)+'</b><small>'+safe(x.chain)+(x.combo?' · Комбо':'')+'</small><strong>'+(x.price==null?'Нет цены':rub(x.price))+'</strong></div><span>＋</span></button>').join('')||'<p class="muted">Ничего не найдено</p>';list.onclick=e=>{const b=e.target.closest('[data-picker-index]');if(!b)return;e.stopPropagation();const x=matches[Number(b.dataset.pickerIndex)];if(x){root.remove();onPick(x);}};};
 const chips=()=>{filters.innerHTML='<div>'+chains.map(c=>'<button type="button" data-picker-chain="'+safe(c)+'" aria-pressed="'+(c===chain)+'">'+safe(c)+'</button>').join('')+'</div>'+(items.some(x=>x.combo)?'<div>'+types.map(c=>'<button type="button" data-picker-kind="'+c+'" aria-pressed="'+(c===kind)+'">'+c+'</button>').join('')+'</div>':'');};
 filters.onclick=e=>{const b=e.target.closest('button');if(!b)return;e.stopPropagation();if(b.dataset.pickerChain)chain=b.dataset.pickerChain;if(b.dataset.pickerKind)kind=b.dataset.pickerKind;chips();refresh();};
 root.addEventListener('click',e=>{e.stopPropagation();if(e.target===root||e.target.closest('.picker-close'))root.remove();});
 search.addEventListener('input',refresh);document.body.append(root);chips();refresh();
}
function comboPartPicker(place,selected='',i=0,swaps=[]){const options=comboOptions(place),token=normalizeToken(selected);
 const list=options.map(x=>`<option value="${safe(x.id)}" ${x.id===token?'selected':''}>${safe(x.name)}</option>`).join('');
 const rows=(swaps||[]).flatMap(rule=>(rule.options||[]).map(v=>({id:v.id,delta:v.delta}))).map(v=>swapPicker(place,v)).join('');
 return `<div class="combo-component">${reorderHandle()}<div class="component-line"><label>Продукт в наборе${productChoice(options,token,'part')}</label><button type="button" class="remove-component" data-action="remove-component" aria-label="Убрать компонент">✕</button></div><div class="swap-list">${rows}</div><button type="button" class="subtle swap-add" data-action="add-swap">+ Вариант замены</button></div>`;
}
function swapPicker(place,v={}){const opts=comboOptions(place),target=normalizeToken(v.id||'');return `<div class="swap-row">${reorderHandle()}<label>Заменить на${productChoice(opts,target,'swap_id')}</label><label>Доплата / скидка, ₽<input name="swap_delta" type="number" step="0.01" value="${safe(v.delta??0)}"/></label><button type="button" data-action="remove-swap" aria-label="Убрать замену">✕</button></div>`;}
function comboPickers(place,selected=[],swaps=[]){const ids=selected.length?selected:[null,null];return `<div class="combo-pick">${ids.map((id,i)=>comboPartPicker(place,id||'',i,(swaps||[]).filter(r=>Number(r.slot)===i))).join('')}</div>`;}
function readComboEditor(form){const chain=form.querySelector('[name=place]').value,components=[...form.querySelectorAll('.combo-component')];
 const ids=components.map(x=>x.querySelector('[name=part]').value);
 const rules=components.flatMap((el,slot)=>{const options=[...el.querySelectorAll('.swap-row')].map(row=>({id:row.querySelector('[name=swap_id]').value,delta:Number(row.querySelector('[name=swap_delta]').value)}));return options.length?[{slot,options}]:[];});
 if(components.length<1||!validComboParts(chain,ids)||rules.some(r=>r.options.some(o=>!Number.isFinite(o.delta)||o.delta < -100000||o.delta>100000||!comboOptions(chain).some(x=>x.id===o.id))))return null;
 return {chain,ids,swaps:rules};
}

function editModal(){const x=products().find(a=>a.id===editing);if(!x)return '';return `<div class="shade" data-action="close-edit"><section class="sheet"><div class="sheet-top"><b>Редактировать продукт</b><button data-action="close-edit">✕</button></div><h2>${safe(x.name)}</h2>${x.combo?`<p class="muted">Меняй название, цену, состав и объём напитков. КБЖУ пересчитаются автоматически.</p><form id="edit-combo" class="form"><label>Заведение<select name="place" id="edit-combo-place">${groupsOfPlaces().map(p=>`<option value="${safe(p.name)}" ${p.name===x.chain?'selected':''}>${safe(p.name)}</option>`).join('')}</select></label><label>Название<input name="name" required value="${safe(x.name)}"/></label><label>Цена<input name="price" type="number" step="0.01" min="0.01" value="${x.price}" required/></label><div id="edit-combo-items">${comboPickers(x.chain,x.partIds||[],x.swaps||[])}</div><button type="button" class="subtle full" data-action="add-component">+ Ещё компонент</button><p class="muted">У каждого компонента можно задать замену и доплату. В наборе должен остаться хотя бы один продукт.</p><button class="primary full">Сохранить комбо</button></form>`:`<form id="edit-product" class="form">${productFields(x,groupsOfPlaces())}</form>`}<div class="edit-danger-zone"><button type="button" class="delete-position" data-remove="${safe(x.id)}">Удалить позицию</button><small>Удаление не изменит историю покупок.</small></div></section></div>`;}
function comparisonOptions(){return offerProducts().filter(x=>Number.isFinite(Number(x.price))&&Number(x.price)>0);}
function comparisonMetrics(x){return {cost:Number(x.price),kcal:Number(x.kcal)||0,protein:Number(x.protein)||0,fat:Number(x.fat)||0,carbs:Number(x.carbs)||0,weight:Number(x.weight)||0,
 costKcal:Number(x.kcal)>0?100*Number(x.price)/Number(x.kcal):null,
 costProtein:Number(x.protein)>0?10*Number(x.price)/Number(x.protein):null,
 costMass:Number(x.weight)>0?100*Number(x.price)/Number(x.weight):null};}
function rankComparison(items){const metrics=items.map(comparisonMetrics);
 const features=[['cost',.22,-1],['costProtein',.25,-1],['protein',.20,1],['weight',.15,1],['costKcal',.10,-1],['kcal',.08,1]];
 const scores=items.map((_,i)=>{
  let earned=0,total=0;
  for(const [key,weight,dir] of features){const values=metrics.map(x=>x[key]);if(values.some(v=>v===null||!Number.isFinite(v)))continue;
   const mn=Math.min(...values),mx=Math.max(...values);
   const frac=mx===mn?0.5:dir*(values[i]-mn)/(mx-mn)+(dir<0?1:0);
   earned+=frac*weight;total+=weight;
  }
  return Math.round(100*(total?earned/total:0));
 });return scores;}
function compareIds(idx){const v=comparison[idx];return Array.isArray(v)?v:typeof v==='string'&&v?[v]:[];}
function basketSummary(items){if(!items.length)return null;const sum=k=>items.some(x=>x[k]==null)?null:Math.round(items.reduce((n,x)=>n+Number(x[k]||0),0)*100)/100;return {name:groupTitle(items),price:sum('price'),kcal:sum('kcal'),protein:sum('protein'),fat:sum('fat'),carbs:sum('carbs'),weight:sum('weight'),items};}
function comparePage(){const all=comparisonOptions(),lookup=new Map(all.map(x=>[x.id,x])),chosen=Array.from({length:compareSlots},(_,i)=>basketSummary(compareIds(i).map(id=>lookup.get(id)).filter(Boolean))),ready=chosen.filter(Boolean);
 const opts=(idx)=>{const ids=compareIds(idx),counts=new Map();for(const id of ids)counts.set(id,(counts.get(id)||0)+1);return '<div class="compare-basket"><div class="compare-basket-header"><b>Вариант '+(idx+1)+'</b>'+(compareSlots>2?'<button type="button" class="compare-remove" data-compare-remove="'+idx+'" aria-label="Удалить вариант '+(idx+1)+'">Удалить</button>':'')+'</div>'+[...counts].map(([id,n])=>{const x=lookup.get(id);if(!x)return '';return '<div class="basket-item"><span>'+safe(x.name)+'<small>'+rub(x.price)+' за шт.</small></span><button type="button" data-basket-slot="'+idx+'" data-basket-id="'+safe(id)+'" data-basket-delta="-1">−</button><b>'+n+'</b><button type="button" data-basket-slot="'+idx+'" data-basket-id="'+safe(id)+'" data-basket-delta="1">+</button></div>';}).join('')+'<button type="button" class="subtle full" data-compare-add="'+idx+'">+ Добавить продукт или готовое комбо</button>'+(chosen[idx]?'<strong class="tile-price">'+rub(chosen[idx].price)+'</strong>':'')+'</div>';};
 const metrics=ready.map(comparisonMetrics),scores=ready.length>=2?rankComparison(ready):[];
 const rows=[['Цена, ₽','cost',true],['Калории','kcal',false],['Белки, г','protein',false],['Жиры, г','fat',false],['Углеводы, г','carbs',false],['Масса, г','weight',false],['₽ за 100 ккал','costKcal',true],['₽ за 10 г белка','costProtein',true],['₽ за 100 г продукта','costMass',true]];
 return `<div class="page-heading"><small>ЛИЧНОЕ СРАВНЕНИЕ</small><h1>Сравнить еду</h1></div><p class="muted">Собери от двух до пяти вариантов из продуктов и готовых комбо. Баллы относительные — они показывают лучший вариант только среди выбранных, а не полезность питания.</p>
 <div class="compare-picker">${Array.from({length:compareSlots},(_,i)=>opts(i)).join('')}<div class="compare-actions">${compareSlots<5?'<button type="button" class="subtle full" data-action="compare-more">+ Добавить вариант</button>':''}</div></div>${ready.length>=2?`<section class="compare-results"><div class="compare-overflow"><table class="compare-table"><thead><tr><th>Показатель</th>${ready.map((x,i)=>`<th>${safe(x.name)}</th>`).join('')}</tr></thead><tbody><tr class="compare-score"><th>Итог</th>${ready.map((x,i)=>`<td><strong>${scores[i]} / 100</strong>${scores[i]===Math.max(...scores)?'<small>Лидер</small>':''}</td>`).join('')}</tr>${rows.map(([label,key,lower])=>{
 const values=metrics.map(x=>x[key]),min=Math.min(...values.filter(Number.isFinite)),max=Math.max(...values.filter(Number.isFinite));return `<tr><th>${label}</th>${values.map(v=>`<td class="${v!==null&&v===(lower?min:max)?'metric-best':''}">${v===null?'—':num(v)}</td>`).join('')}</tr>`;
 }).join('')}</tbody></table></div><p class="muted">Баллы: цена 22%, цена за 10 г белка 25%, белок 20%, масса 15%, цена за калории 10%, калории 8%. Показатели сравниваются по диапазону выбранных вариантов; одинаковые значения получают одинаковую оценку. Не учитывает соль, клетчатку, качество ингредиентов и индивидуальные потребности.</p></section>`:'<div class="empty">Выбери минимум два варианта для сравнения.</div>'}`;}
function uiIcon(name){
 const paths={back:'<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M19 12c0-.46-.05-.9-.13-1.34l1.45-1.12-1.88-3.26-1.72.7a7.3 7.3 0 0 0-2.31-1.34L14.15 3h-3.76l-.26 2.64a7.3 7.3 0 0 0-2.31 1.34l-1.72-.7-1.88 3.26 1.45 1.12a7.4 7.4 0 0 0 0 2.68l-1.45 1.12 1.88 3.26 1.72-.7a7.3 7.3 0 0 0 2.31 1.34l.26 2.64h3.76l.26-2.64a7.3 7.3 0 0 0 2.31-1.34l1.72.7 1.88-3.26-1.45-1.12c.08-.44.13-.88.13-1.34Z"/>',up:'<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',down:'<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',right:'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'};
 return '<svg class="ui-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||'')+'</svg>';
}
function updateSettings(){
 const native=typeof ParabyteNative!=='undefined',version=native&&typeof ParabyteNative.appVersion==='function'?ParabyteNative.appVersion():'0.12.0';
 return '<section class="compact-updates"><div class="update-row"><strong>Версия '+safe(version)+'</strong><button type="button" class="update-action" data-action="check-updates">Проверить обновления</button></div>'
 +'<div class="update-row"><button type="button" class="update-action update-releases" data-action="open-releases">Открыть релизы GitHub</button><button type="button" class="update-gear" data-action="update-settings" aria-label="Настройки обновлений" aria-expanded="'+updateSettingsOpen+'">'+uiIcon('settings')+'</button></div>'
 +'<p id="update-status" class="update-status" role="status">'+safe(updateMessage||'Проверка обновлений доступна здесь.')+'</p>'
 +(updateSettingsOpen?'<div class="update-detail"><button type="button" class="setting-switch" data-action="toggle-auto-updates" aria-pressed="'+(state.autoUpdates!==false)+'">Автопроверка при запуске: <b>'+(state.autoUpdates!==false?'Вкл':'Выкл')+'</b></button></div>':'')
 +'</section>';
}
window.__parabyteUpdateStatus=message=>{updateMessage=String(message||'');const node=document.getElementById('update-status');if(node)node.textContent=updateMessage;};
function animationSettings(){return '<button type="button" class="setting-switch animation-switch" data-action="toggle-animations" aria-pressed="'+(state.animations!==false)+'">Анимации: <b>'+(state.animations!==false?'Вкл':'Выкл')+'</b></button>';}
function settings(){const f=finance(state,isoDate(new Date()));return `${updateSettings()}${animationSettings()}<div class="money"><div><small>На питание</small><b>${rub(f.available)}</b></div><div><small>Проезд до стипендии</small><b>${rub(f.transit.cost)}</b></div></div><section class="settings"><form id="settings-form" class="form"><div class="form-two budget-grid"><label>Остаток денег, ₽<input name="balance" required type="number" min="0" step="0.01" value="${state.balance??''}"/></label><label>Следующая стипендия<input name="payday" required type="date" value="${safe(state.payday)}"/></label><label>Размер стипендии, ₽<input name="scholarship" type="number" min="0" step="0.01" value="${state.scholarship??''}"/></label><label>Другие обязательные расходы, ₽<input name="essentials" type="number" min="0" step="0.01" value="${state.essentials}"/></label><label>Цена поездки, ₽<input name="fare" type="number" min="0" step="0.01" value="${state.fare}"/></label><label>Дорога в одну сторону, мин<input name="commute" type="number" min="0" max="240" value="${state.commute}"/></label><label>Не учитывать питание, если день короче (ч)<input name="minMealHours" type="number" min="0" max="24" step="0.5" value="${minimumMealHours(state)}"/></label><label>Верхний лимит на еду в день, ₽<input name="maxDailyFood" type="number" min="0" step="0.01" placeholder="Без лимита" value="${state.maxDailyFood??''}"/></label><button class="primary budget-save" type="submit">Сохранить бюджет</button></div></form></section><details id="settings-group" class="add-panel" ${!state.group||settingsPanels.group?'open':''}><summary>Группа: ${safe(state.group?.name||'не выбрана')}</summary><div class="group-panel"><button type="button" class="subtle full" data-action="sync" ${!state.group||loading?'disabled':''}>Обновить расписание</button>
${state.group&&!groupSearchEditing?'<button type="button" class="subtle full" data-action="change-group">Изменить группу</button>':`<form id="group-form" class="form"><label>Найти группу<input id="group-search" type="search" required minlength="2" placeholder="Название группы" value="${safe(groupQuery)}"/></label><button class="primary full">Найти</button></form>`}
${loading?`<p>${safe(loading)}</p>`:''}${groupResults.map(g=>`<button class="subtle full" data-group="${safe(g.id)}">${safe(g.name)}</button>`).join('')}</div></details><details id="settings-history" class="add-panel" ${settingsPanels.history?'open':''}><summary>История расходов · ${state.history.length}</summary><div class="history-scroll" role="region" aria-label="Операции расходов" tabindex="0">${state.history.slice(0,100).map(x=>`<div class="hist"><div><b>${safe(x.title)}</b><small>${safe(x.dateKey)}</small></div><div><b>${x.type==='income'?'+':'−'} ${rub(x.price)}</b>${['income','travel-out'].includes(x.type)?'':`<button data-undo="${safe(x.id)}">Отмена</button>`}</div></div>`).join('')||'<p class="muted" style="padding:12px">Нет операций</p>'}</div></details>`;}
function render(){const root=document.getElementById('app');if(!root)return;document.body?.classList?.toggle('no-animations',state.animations===false);const entering=lastRenderedView!==null&&lastRenderedView!==view;lastRenderedView=view;root.innerHTML=`<div class="app" data-page-entry="${entering}"><header><div class="identity"><img alt="Логотип ПараБайт" src="${window.PARABYTE_LOGO||''}"/><span><b>ПараБайт</b><small>Что съесть сегодня?</small></span></div><button class="settings-btn" data-tab="settings" aria-label="${view==='settings'?'Вернуться на предыдущий экран':'Настройки'}">${view==='settings'?uiIcon('back'):uiIcon('settings')}</button></header><main class="${entering?'page-enter':''}">${({today,week,places:placesPage,compare:comparePage,settings})[view]()}</main><nav>${[['today','🍽','Сегодня'],['week','🗓️','Месяц'],['places','📖','Меню'],['compare','⚖️','Сравнить']].map(([id,ico,t])=>`<button data-tab="${id}" class="${view===id?'active':''}"><span>${ico}</span>${t}</button>`).join('')}</nav>${openMeal?modal():''}${openProduct&&!editing?productDetail():''}${menuImportDialog()}<button type="button" class="scroll-top" data-action="scroll-top" aria-label="В начало страницы" title="В начало страницы">${uiIcon('up')}</button></div>`;document.body?.classList?.toggle('modal-open',Boolean(openMeal||editing||addChoice||openProduct||pendingMenuImport));layoutMotion=null;if(flash){const msg=flash,error=flashError;flash='';flashError=false;showToast(msg,error);}}
window.__parabyteNativeResult=(id,response,error)=>{const p=pending[id];if(!p)return;delete pending[id];if(error)p.reject(Error(error));else{try{p.resolve(JSON.parse(response));}catch(e){p.reject(Error('Неверный ответ сервера'));}}};
async function upstream(kind,groupId=''){const path=kind==='groups'?'/groups?site=schedule':'/schedule/0/'+encodeURIComponent(groupId)+'/semester/241?site=schedule';if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.request==='function')return new Promise((resolve,reject)=>{const id=uid('p');pending[id]={resolve,reject};ParabyteNative.request(id,kind,String(groupId));setTimeout(()=>{if(pending[id]){delete pending[id];reject(Error('Истекло время запроса'));}},22000);});const r=await fetch('https://dev.uust-time.ru/api/v/852972'+path);if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
async function findGroups(){groupQuery=document.getElementById('group-search')?.value.trim()||'';if(groupQuery.length<2)return tell('Введи хотя бы 2 символа',true);loading='Ищем…';render();try{groupResults=readGroups(await upstream('groups'),groupQuery);flash=groupResults.length?'':'Группа не найдена';}catch(e){flash='Ошибка поиска: '+e.message;}loading='';render();}
async function syncSchedule(){if(!state.group)return;loading='Загружаем расписание…';render();try{state.lessons=readSchedule(await upstream('schedule',state.group.id),state.group.id);state.updated=new Date().toISOString();save();flash='Расписание обновлено';}catch(e){flash='Не удалось загрузить расписание: '+e.message;}loading='';render();}
function chooseGroup(id){const g=groupResults.find(x=>x.id===id);if(!g)return;if(state.group?.id!==id){state.lessons=[];state.updated='';}state.group={id,name:g.name};groupQuery=g.name;groupResults=[];groupSearchEditing=false;settingsPanels.group=false;save();syncSchedule();}
function purchase(key){if(selectedDate>isoDate(new Date()))return tell('Нельзя записать покупку в будущем дне',true);const x=context(selectedDate).offers.find(m=>m.key===key);if(!x||state.balance===null)return tell('Сначала укажи баланс');if(state.payday&&selectedDate>=state.payday&&Number(state.scholarship)>0)return tell('Сначала подтверди получение стипендии',true);if(x.price>state.balance)return tell('Не хватает денег');if(x.price>capDailyFoodBudget(state,selectedDate,x.price))return tell('Превышен дневной лимит на питание',true);if(!confirm('Записать покупку за '+rub(x.price)+'?'))return;state.balance=Math.round((state.balance-x.price)*100)/100;state.history.unshift({id:uid('buy'),dateKey:selectedDate,type:'food',price:x.price,title:groupTitle(x.items),chain:x.chain,key:x.key,ids:x.items.map(y=>y.id)});state.mealDayStatus[selectedDate]='eaten';openMeal='';manualLimit=null;save();tell('Покупка записана · Уже поел');}
function travel(){const day=isoDate(new Date());if(state.balance===null)return tell('Сначала укажи баланс');const a=assessment(day),rides=scheduledRides(state,day),cost=scheduledTransitCost(state,day);if(state.balance<cost)return tell('Недостаточно денег');if(state.history.some(x=>x.type==='travel'&&x.dateKey===day)||rides===0)return;state.balance=Math.round((state.balance-cost)*100)/100;state.history.unshift({id:uid('trip'),dateKey:day,type:'travel',price:cost,rides:ridesForDay(state,day),fare:fareForDay(state,day),fares:tripFaresForDay(state,day),title:'Проезд',chain:'Транспорт'});save();tell('Проезд учтён');}
function undo(id){const h=state.history.find(x=>x.id===id);if(!h||h.type==='income'||h.type==='travel-out'||!confirm('Отменить операцию?'))return;state.balance=Math.round(((Number(state.balance)||0)+Number(h.price))*100)/100;state.history=state.history.filter(x=>x.id!==id);if(h.type==='food'&&!state.history.some(x=>x.type==='food'&&x.dateKey===h.dateKey)&&state.mealDayStatus[h.dateKey]==='eaten')delete state.mealDayStatus[h.dateKey];save();tell('Расход отменён');}
function nform(v,key){const x=Number(String(v.get(key)??'').replace(',','.'));return Number.isFinite(x)?x:NaN;}
function formVariantRows(form){return form?Array.from(form.querySelectorAll('.variant-row')):[];}
function readProductForm(v,id,form){const name=String(v.get('name')||'').trim(),chain=String(v.get('place')||''),kind=String(v.get('kind')||'main');const vals={};for(const key of ['price','weight','kcal','protein','fat','carbs']){const raw=String(v.get(key)??'');vals[key]=raw===''&&key==='price'?null:nform(v,key);}
 if(!name||!groupsOfPlaces().some(p=>p.name===chain)||!types.some(t=>t[0]===kind)||Object.entries(vals).some(([k,n])=>n!==null&&(!Number.isFinite(n)||n<0))||vals.weight<=0)return null;
 const out={id:id||uid('item'),custom:true,createdAt:id?(products().find(x=>x.id===id)?.createdAt||null):new Date().toISOString(),name,chain,category:typeCategory(kind),mealType:kind,combo:false,...vals};

 const variantInput=v.get('useVariants')?v.getAll('variant_value'):[];
 const labels=v.getAll('variant_label'),prices=v.getAll('variant_price'),weights=v.getAll('variant_weight'),kcal=v.getAll('variant_kcal'),pro=v.getAll('variant_protein'),fat=v.getAll('variant_fat'),carbs=v.getAll('variant_carbs');
 const variants=[];const variantRows=formVariantRows(form);
 for(let i=0;i<variantInput.length;i++){
  if(!String(variantInput[i]).trim()&&!String(labels[i]).trim())continue;
  const value=Number(variantInput[i]),label=String(labels[i]||'').trim();
  const nums=[weights[i],kcal[i],pro[i],fat[i],carbs[i]].map(x=>Number(String(x).replace(',','.')));
  const price=String(prices[i]??'').trim()===''?null:Number(prices[i]);
  if(!Number.isFinite(value)||value<=0||!label||nums.some(x=>!Number.isFinite(x)||x<0)||price!==null&&(!Number.isFinite(price)||price<0)||variants.some(x=>x.value===value))return null;
  variants.push({value,label,price,weight:nums[0],kcal:nums[1],protein:nums[2],fat:nums[3],carbs:nums[4],photo:variantRows[i]?.dataset.photo||null});
 }
 if(variants.length){out.variants=variants;out.photo=null;}else if(v.get('useVariants'))return null;
 else out.photo=form?.dataset.photoChanged==='true'?(form.dataset.photo||null):(id?(products().find(x=>x.id===id)?.photo||null):null);
 return out;}

function updateProduct(old,newX){if(!old)return;if(old.custom){const i=state.customProducts.findIndex(x=>x.id===old.id);if(i>=0)state.customProducts[i]=old.liveSource?{...state.customProducts[i],...newX,livePinned:true,liveUnverified:false,liveUnavailable:false}:newX;}else{state.productOverrides[old.id]={name:newX.name,chain:newX.chain,category:newX.category,mealType:newX.mealType,weight:newX.weight,kcal:newX.kcal,protein:newX.protein,fat:newX.fat,carbs:newX.carbs,price:newX.price,volumeMl:newX.volumeMl,drinkPrices:newX.drinkPrices,variants:newX.variants,photo:newX.photo};Object.assign(MENU.find(x=>x.id===old.id),state.productOverrides[old.id]);}}
function updateCombo(old,name,price,chain,partIds,swaps=[]){if(!old)return;const patch={name,price,chain,partIds,swaps};if(old.custom){const i=state.customCombos.findIndex(x=>x.id===old.id);if(i>=0)Object.assign(state.customCombos[i],patch,old.liveSource?{livePinned:true,liveUnverified:false,liveUnavailable:false}:{});}else{state.productOverrides[old.id]={...(state.productOverrides[old.id]||{}),...patch};Object.assign(MENU.find(x=>x.id===old.id),patch);}}
function validComboParts(chain,ids){const dict=new Map(comboOptions(chain).map(x=>[x.id,x]));return ids.length>=1&&ids.every(id=>dict.has(id));}
function menuSnapshot(){return {format:'parabyte-menu',version:2,exportedAt:new Date().toISOString(),places:state.customPlaces,products:state.customProducts.map(x=>({...x,custom:true,combo:false})),combos:state.customCombos.map(x=>({...x,custom:true,combo:true})),overrides:state.productOverrides,deletedSystemCombos:state.deletedSystemCombos,deletedSystemProducts:state.deletedSystemProducts,tasteRatings:state.tasteRatings};}
function normalizeMenuName(v){return String(v||'').trim().toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/\s+/g,' ');}
function validateMenuSnapshot(text){
 if(new Blob([text]).size>25000000)throw Error('Меню слишком большое (максимум 25 МБ)');
 const data=JSON.parse(text);
 if(data?.format!=='parabyte-menu'||data?.version!==2||!Array.isArray(data.places)||!Array.isArray(data.products)||!Array.isArray(data.combos)||typeof data.overrides!=='object'||data.overrides===null||Array.isArray(data.overrides))throw Error('Неизвестный формат меню');
 if(data.places.length>150||data.products.length>1000||data.combos.length>1000)throw Error('Слишком много позиций');
 for(const x of [...data.products,...data.combos,...Object.values(data.overrides)]){
  if(x.id!==undefined&&(typeof x?.name!=='string'||x.name.length>140||typeof x.id!=='string'||!/^[-@a-z0-9_]{1,100}$/i.test(x.id)||typeof x.chain!=='string'||x.chain.length>120))throw Error('Неверные данные продукта');
  const pics=[x.photo,...(Array.isArray(x.variants)?x.variants.map(v=>v.photo):[])];
  if(pics.some(pic=>pic&&((!/^data:image\/(jpeg|png|webp);base64,/.test(pic)&&!(typeof LiveMenus!=='undefined'&&LiveMenus.photo(pic)))||pic.length>350000)))throw Error('Неизвестное или слишком большое фото');
 }
 return data;
}
// Resolve collisions by restaurant, item name and category, never mixing products with combos.
function mergeMenuSnapshot(data,mode){
 const canonical=new Map(groupsOfPlaces().map(p=>[normalizeMenuName(p.name),p.name]));
 const places=state.customPlaces.map(x=>({...x})),aliases=new Map();
 for(const place of data.places){
  const key=normalizeMenuName(place.name);
  if(!key)continue;
  if(canonical.has(key)){aliases.set(place.name,canonical.get(key));continue;}
  canonical.set(key,place.name);aliases.set(place.name,place.name);
  if(!places.some(x=>x.id===place.id))places.push({...place});
 }
 const chain=v=>canonical.get(normalizeMenuName(v))||aliases.get(v)||v;
 const products=state.customProducts.map(x=>({...x})),combos=state.customCombos.map(x=>({...x}));
 const originalProducts=MENU.filter(x=>!x.combo),originalCombos=MENU.filter(x=>x.combo);
 const identity=(x,isCombo)=>normalizeMenuName(chain(x.chain))+'|'+(isCombo?'combo':'product')+'|'+normalizeMenuName(x.name);
 const allProducts=[...originalProducts,...products],allCombos=[...originalCombos,...combos];
 const remap=new Map(),modeReplace=mode==='merge';
 for(const incoming of data.products){
  const x={...incoming,chain:chain(incoming.chain),combo:false};
  const match=allProducts.find(y=>y.id===x.id||identity(y,false)===identity(x,false));
  if(match){
   remap.set(x.id,match.id);
   if(modeReplace&&match.custom){
    const index=products.findIndex(y=>y.id===match.id);if(index>=0)products[index]={...x,id:match.id};
   }
  }else{
   if(products.some(y=>y.id===x.id)||combos.some(y=>y.id===x.id))x.id=uid('item');
   products.push(x);allProducts.push(x);remap.set(incoming.id,x.id);
  }
 }
 for(const incoming of data.combos){
  const x={...incoming,chain:chain(incoming.chain),combo:true,
   partIds:(incoming.partIds||[]).map(id=>{const [root,suffix]=String(id).split('@');return (remap.get(root)||root)+(suffix?'@'+suffix:'');}),
   swaps:(incoming.swaps||[]).map(rule=>({...rule,options:(rule.options||[]).map(opt=>({...opt,id:(()=>{const [root,suffix]=String(opt.id).split('@');return (remap.get(root)||root)+(suffix?'@'+suffix:'');})()}))}))};
  const match=allCombos.find(y=>y.id===x.id||identity(y,true)===identity(x,true));
  if(match){
   if(modeReplace&&match.custom){
    const index=combos.findIndex(y=>y.id===match.id);if(index>=0)combos[index]={...x,id:match.id};
   }
  }else{
   if(products.some(y=>y.id===x.id)||combos.some(y=>y.id===x.id))x.id=uid('combo');
   combos.push(x);allCombos.push(x);
  }
 }
 return {
  customPlaces:places,customProducts:products,customCombos:combos,
  productOverrides:modeReplace?{...state.productOverrides,...data.overrides}:{...data.overrides,...state.productOverrides},
  deletedSystemCombos:[...new Set([...(state.deletedSystemCombos||[]),...(data.deletedSystemCombos||[])])],
  deletedSystemProducts:[...new Set([...(state.deletedSystemProducts||[]),...(data.deletedSystemProducts||[])])],
  tasteRatings:modeReplace?{...state.tasteRatings,...(data.tasteRatings||{})}:{...(data.tasteRatings||{}),...state.tasteRatings}
 };
}
function applyMenuSnapshot(text,mode='replace'){
 if(!['replace','merge','append'].includes(mode))throw Error('Неверный режим импорта');
 const data=validateMenuSnapshot(text);
 const recovered=recoverOrphanEdits({customProducts:data.products.slice(),customCombos:data.combos.slice(),productOverrides:data.overrides,deletedSystemProducts:data.deletedSystemProducts||[],deletedSystemCombos:data.deletedSystemCombos||[]});
 data.products=recovered.customProducts.map(x=>({...x,custom:true,combo:false}));
 data.combos=recovered.customCombos.map(x=>({...x,custom:true,combo:true}));
 const old={customPlaces:state.customPlaces,customProducts:state.customProducts,customCombos:state.customCombos,productOverrides:state.productOverrides,deletedSystemCombos:state.deletedSystemCombos,deletedSystemProducts:state.deletedSystemProducts,tasteRatings:state.tasteRatings};
 const next=mode==='replace'?{
  customPlaces:data.places,customProducts:data.products,customCombos:data.combos,productOverrides:data.overrides,
  deletedSystemCombos:[...new Set([...(data.deletedSystemCombos||[]),...(data.hiddenSystemCombos||[])])].filter(id=>MENU.some(x=>x.combo&&x.id===id)),
  deletedSystemProducts:[...new Set(data.deletedSystemProducts||[])].filter(id=>MENU.some(x=>!x.combo&&x.id===id)),
  tasteRatings:Object.fromEntries(Object.entries(data.tasteRatings||{}).filter(([id,v])=>id.length<=100&&/^[\w@-]+$/.test(id)&&Number.isInteger(v)&&v>=1&&v<=5).slice(0,2500))
 }:mergeMenuSnapshot(data,mode);
 Object.assign(state,next);
 if(!save()){Object.assign(state,old);throw Error('Не удалось записать каталог. Проверь свободное место в памяти телефона');}
 for(const x of MENU)if(state.productOverrides[x.id])Object.assign(x,state.productOverrides[x.id]);
 const names={replace:'Текущее меню заменено',merge:'Меню объединены, совпадения обновлены',append:'Добавлены только новые позиции'};
 tell(names[mode]);
}
let pendingMenuImport=null;
function menuImportDialog(){
 if(!pendingMenuImport)return '';
 return '<div class="shade import-mode-shade"><section class="sheet import-mode-sheet" role="dialog" aria-modal="true"><div class="sheet-top"><b>Импорт меню</b><button type="button" data-action="cancel-menu-import">✕</button></div><h2>Что сделать с текущим меню?</h2><p class="muted">Файл: '+safe(pendingMenuImport.name)+' · '+pendingMenuImport.count+' позиций. Баланс и история покупок не затрагиваются.</p><div class="import-mode-options"><button type="button" data-import-mode="append"><b>Добавить только новые</b><small>Сохранить текущие блюда, пропустить совпадения</small></button><button type="button" data-import-mode="merge"><b>Объединить и обновить</b><small>Сохранить уникальные позиции, обновить совпадающие пользовательские</small></button><button type="button" data-import-mode="replace" class="import-mode-replace"><b>Заменить текущее меню</b><small>Удалить прежнее пользовательское меню и загрузить файл вместо него</small></button></div><button type="button" class="subtle full" data-action="cancel-menu-import">Отмена</button></section></div>';
}
window.__parabyteImport=(content)=>{
 try{
  const parsed=JSON.parse(content);if(Array.isArray(parsed?.log?.entries)){return importCapturedMenu(parsed);}
  const data=validateMenuSnapshot(content);
  pendingMenuImport={text:content,name:'Выбранный файл',count:data.products.length+data.combos.length};
  render();
 }catch(e){tell('Не удалось импортировать: '+e.message,true);}
};
let importChunks=[],importChars=0;
window.__parabyteImportChunk=(chunk,first,last)=>{
 if(first){importChunks=[];importChars=0;}
 importChars+=chunk.length;
 if(importChars>25000000){importChunks=[];if(last)tell('Файл слишком большой',true);return;}
 importChunks.push(chunk);
 if(last){const content=importChunks.join('');importChunks=[];importChars=0;window.__parabyteImport(content);}
};
window.__parabyteExportResult=(success,message)=>tell(message|| (success?'Меню сохранено':'Ошибка экспорта'),!success);
function exportMenu(){
 try {
  const data=JSON.stringify(menuSnapshot(),null,2);
  const bytes=new Blob([data]).size;
  if(bytes>25000000)throw Error('Меню с фотографиями превышает 25 МБ. Уменьши размер фото');
  if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.saveMenu==='function'){
   ParabyteNative.saveMenu(data);
   return;
  }
  const blob=new Blob([data],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='parabyte-menu.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
  tell('Загрузка файла меню запрошена. Проверь папку загрузок.');
 }catch(e){tell('Не удалось экспортировать меню: '+e.message,true);}
}
async function compressPhoto(file){
 if(!file)return null;if(file.size>8000000)throw Error('Фото больше 8 МБ');
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Поддерживаются PNG, JPG и WebP');
 const src=await new Promise((ok,bad)=>{const fr=new FileReader();fr.onload=()=>ok(fr.result);fr.onerror=()=>bad(Error('Ошибка чтения'));fr.readAsDataURL(file)});
 const image=await new Promise((ok,bad)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>bad(Error('Невозможно открыть фото'));im.src=src;});
 const canvas=document.createElement('canvas'),ratio=Math.min(1,480/Math.max(image.width,image.height));
 canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
 const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);
 // PNG (including transparent PNG) must keep its alpha channel.
 let out=canvas.toDataURL(file.type==='image/jpeg'?'image/jpeg':'image/png',file.type==='image/jpeg'?.80:undefined);
 if(out.length>320000&&file.type!=='image/jpeg'){
  // Preserve original transparency even if we need a smaller PNG.
  const r=Math.sqrt(320000/out.length)*.85;canvas.width=Math.max(1,Math.floor(canvas.width*r));canvas.height=Math.max(1,Math.floor(canvas.height*r));ctx.drawImage(image,0,0,canvas.width,canvas.height);out=canvas.toDataURL('image/png');
 }
 if(out.length>350000)throw Error('Фото слишком сложное. Выбери изображение поменьше.');return out;
}
async function handlePhoto(file,row=null,form=null){if(!file||!form)return;const owner=row||form;const revision=String(Number(owner.dataset.photoRevision||0)+1);owner.dataset.photoRevision=revision;owner.dataset.photoPending='true';try{const out=await compressPhoto(file);if(!out||!owner.isConnected||owner.dataset.photoRevision!==revision)return;owner.dataset.photo=out;owner.dataset.photoChanged='true';const target=owner.querySelector(row?'.variant-photo-preview':'.photo-preview');if(target)target.innerHTML='<img alt="Фото" src="'+safe(out)+'"/>';}finally{if(owner.dataset.photoRevision===revision)delete owner.dataset.photoPending;}
}

document.addEventListener('submit',e=>{e.preventDefault();const form=e.target,v=new FormData(form);if(form.id==='group-form')return findGroups();if(form.id==='live-bk-form'||form.id==='live-rs-form')return syncLiveMenu(form.id==='live-bk-form'?'bk':'rs',String(v.get('restaurant')||''),v.get('auto')==='on');if(form.id==='transit-form')return saveTransitSettings(v.getAll('tripFare').map(Number));
 if(form.id==='settings-form'){const capRaw=String(v.get('maxDailyFood')??'').trim(),cap=capRaw===''?null:nform(v,'maxDailyFood');if(cap!==null&&(!Number.isFinite(cap)||cap<0))return tell('Проверь дневной лимит',true);if(!v.get('payday')||v.get('balance')==='')return tell('Укажи баланс и дату',true);state.balance=nform(v,'balance');if(state.payday!==String(v.get('payday')))state.stipendAnchor=Number(String(v.get('payday')).slice(-2));state.payday=String(v.get('payday'));state.scholarship=v.get('scholarship')===''?null:nform(v,'scholarship');state.essentials=nform(v,'essentials');state.commute=nform(v,'commute');state.fare=nform(v,'fare');state.minMealHours=nform(v,'minMealHours');if([state.balance,state.essentials,state.commute,state.fare,state.minMealHours].some(x=>!Number.isFinite(x)||x<0)||state.minMealHours>24)return tell('Проверь суммы',true);state.maxDailyFood=cap;manualLimit=null;save();return tell('Сохранено');}
 if(form.id==='place-form'){const name=String(v.get('name')||'').trim();if(!name||groupsOfPlaces().some(x=>x.name.toLowerCase()===name.toLowerCase()))return tell('Такое заведение уже есть',true);catalogAdd='';state.customPlaces.push({id:uid('place'),name,kind:'fast',buildings:String(v.get('buildings')||'').split(',').map(x=>x.trim()).filter(Boolean)});save();return tell('Точка добавлена');}
 if(form.id==='product-form'||form.id==='edit-product'){if(form.dataset.photoPending||form.querySelector('[data-photo-pending="true"]')){alert('Дождись обработки фотографии и нажми Сохранить ещё раз.');return;}const old=form.id==='edit-product'?products().find(x=>x.id===editing):null;const product=readProductForm(v,old?.id,form);if(!product)return tell('Проверь поля блюда',true);if(old)updateProduct(old,product);else state.customProducts.push(product);editing='';catalogAdd='';imageDraft=null;save();return tell('Продукт сохранён');}
 if(form.id==='edit-combo'){const old=products().find(x=>x.id===editing),price=nform(v,'price'),name=String(v.get('name')||'').trim(),data=readComboEditor(form);if(!old||!name||!(price>0)||!data)return tell('Проверь состав и доплаты замен',true);updateCombo(old,name,price,data.chain,data.ids,data.swaps);editing='';save();return tell('Комбо обновлено');}
 if(form.id==='combo-form'){const data=readComboEditor(form),name=String(v.get('name')||'').trim(),price=nform(v,'price');if(!name||!(price>0)||!data)return tell('Проверь состав и доплаты замен',true);state.customCombos.push({id:uid('combo'),createdAt:new Date().toISOString(),custom:true,chain:data.chain,name,category:'Комбо',combo:true,price,partIds:data.ids,swaps:data.swaps});catalogAdd='';save();return tell('Комбо сохранено');}
});
document.addEventListener('change',e=>{if(e.target.id==='month-mode'){state.monthMode=e.target.value==='stipend'?'stipend':'calendar';calendarOffset=0;save();render();}});
document.addEventListener('click',e=>{const t=e.target.closest('button');if(!t){if(e.target.classList?.contains('shade')){pendingMenuImport=null;openMeal='';openProduct='';editing='';addChoice=false;render();}return;}const d=t.dataset;
 if(d.action==='live-menu-har'){if(liveBusy)return;harRestaurants={};for(const source of ['bk','rs']){const field=document.getElementById('live-'+source+'-form')?.querySelector('[name=restaurant]');harRestaurants[source]=field?.value.trim()||String(liveSettings(source).restaurant);if(!/^\d{1,12}$/.test(harRestaurants[source]))return tell('Проверь ID ресторана',true);}if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.openMenu==='function')return ParabyteNative.openMenu();document.getElementById('menu-import-file')?.click();return;}
 if(d.action==='live-menu-browser'){
  if(liveBusy||!['bk','rs'].includes(d.source))return;
  const restaurant=document.getElementById('live-'+d.source+'-form')?.querySelector('[name=restaurant]')?.value.trim()||String(liveSettings(d.source).restaurant);
  if(!/^\d{1,12}$/.test(restaurant))return tell('Проверь ID ресторана',true);
  if(typeof ParabyteNative==='undefined'||typeof ParabyteNative.openRestaurantBrowser!=='function')return tell('Открой обновлённое Android-приложение',true);
  return ParabyteNative.openRestaurantBrowser(d.source,restaurant);
 }
 if(d.action==='live-menu-remove')return removeLiveMenu(d.source);
 if(d.action==='live-menu-reset'){state.liveHidden=[];save();return tell('Скрытые позиции снова появятся при обновлении');}
 if(d.action==='update-settings'){updateSettingsOpen=!updateSettingsOpen;return render();}
 if(d.action==='toggle-auto-updates'){state.autoUpdates=state.autoUpdates===false;save();return render();}
 if(d.action==='toggle-animations'){state.animations=state.animations===false;save();return render();}
 if(d.action==='toggle-offer-drink'){offerDrink=!offerDrink;offerCount=4;return render();}
 if(d.action==='scroll-top'){window.scrollTo?.({top:0,behavior:state.animations===false?'auto':'smooth'});return;}
 if(d.action==='change-group'){groupSearchEditing=true;settingsPanels.group=true;groupQuery=state.group?.name||'';groupResults=[];render();return;}
 if(d.action==='transit-edit'){tripEditOpen=!tripEditOpen;return render();}
 if(d.action==='compare-more'){compareSlots=Math.min(5,compareSlots+1);return render();}
 if(d.compareRemove!==undefined){const idx=Number(d.compareRemove);if(compareSlots<=2||!Number.isInteger(idx)||idx<0||idx>=compareSlots)return;comparison.splice(idx,1);compareSlots--;return render();}
 if(d.tripAdd){const form=document.getElementById('transit-form'),list=form?.querySelector('#transit-fare-list');if(!list)return;const count=list.querySelectorAll('.transit-fare-row').length;if(count>=6)return;list.insertAdjacentHTML('beforeend',tripFareRow(fareForDay(state,isoDate(new Date())),count));return refreshTripEditor(form);}
 if(d.tripRemove!==undefined){const form=document.getElementById('transit-form');t.closest('.transit-fare-row')?.remove();return refreshTripEditor(form);}
 if(d.action==='cancel-menu-import'){pendingMenuImport=null;return render();}if(d.importMode){if(!pendingMenuImport)return;const value=pendingMenuImport.text,mode=d.importMode;pendingMenuImport=null;try{applyMenuSnapshot(value,mode);}catch(err){tell('Не удалось импортировать: '+err.message,true);}return;}if(d.action==='check-updates'){if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.checkUpdates==='function')return ParabyteNative.checkUpdates(true);return tell('Проверка APK доступна в Android-приложении.',true);}
 if(d.action==='open-releases'){if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.openReleases==='function')return ParabyteNative.openReleases();if(typeof window.open==='function')window.open('https://github.com/VitalDeKanikulshtein/Parabyte/releases','_blank','noopener');return;}
 if(d.layoutKey&&['offerView','menuView'].includes(d.layoutKey)){const from=state[d.layoutKey]==='list'?'list':'grid',to=d.layoutValue==='list'?'list':'grid';if(from===to)return;state[d.layoutKey]=to;const switched=switchLayoutFast(d.layoutKey,to);save();if(!switched)return render();return;}
 if(d.action==='receive-stipend'){if(!confirm('Подтверди поступление стипендии. Первая поездка будет учтена, если ещё не записана.'))return;if(!receiveStipend(state,isoDate(new Date())))return tell('Не удалось учесть стипендию: проверь остаток на первую поездку и сумму',true);manualLimit=null;save();return tell('Стипендия учтена, следующий период начат');}if(d.mealStatus&&['normal','skip','eaten','include'].includes(d.mealStatus)){if(d.mealStatus==='eaten'&&selectedDate>isoDate(new Date()))return tell('Нельзя отмечать будущий день как уже прошедший',true);if(d.mealStatus==='include'&&assessment(selectedDate).level!=='excluded')return;if(d.mealStatus==='normal')delete state.mealDayStatus[selectedDate];else state.mealDayStatus[selectedDate]=d.mealStatus;manualLimit=null;openMeal='';save();return render();}
 if(d.action==='add-menu-tile'){addChoice=true;return render();}
 if(d.action==='close-add-choice'){addChoice=false;return render();}
 if(d.addKind){catalogAdd=d.addKind;addChoice=false;render();document.getElementById('catalog-add-'+catalogAdd)?.scrollIntoView?.({block:'start'});return;}
 if(d.action==='choose-product'){const field=t.parentElement.querySelector('select'),ids=new Set([...field.options].map(o=>o.value));return openProductPicker(offerProducts().filter(x=>ids.has(x.id)),x=>{field.value=x.id;t.innerHTML=safe(x.name)+' <span>'+uiIcon('right')+'</span>';});}
 if(d.compareAdd!==undefined){const idx=Number(d.compareAdd);return openProductPicker(comparisonOptions(),x=>{comparison[idx]=[...compareIds(idx),x.id].slice(0,100);render();});}
 if(d.basketSlot!==undefined){const idx=Number(d.basketSlot),ids=compareIds(idx).slice();if(d.basketDelta==='1'&&ids.length<100)ids.push(d.basketId);if(d.basketDelta==='-1'){const pos=ids.indexOf(d.basketId);if(pos>=0)ids.splice(pos,1);}comparison[idx]=ids;return render();}
 if(d.monthStep){calendarOffset=Math.max(-24,Math.min(24,calendarOffset+Number(d.monthStep)));return render();}if(d.tab)return tab(d.tab);if(d.day){offerCount=4;selectedDate=d.day;manualLimit=null;expanded=false;return render();}if(d.dayOpen){selectedDate=d.dayOpen;manualLimit=null;return tab('today');}
 if(d.tasteId!==undefined){const key=String(d.tasteId),rating=Number(d.tasteValue);if(!products().some(x=>itemRatingId(x)===key)||!Number.isInteger(rating)||rating<0||rating>5)return;if(rating===0)delete state.tasteRatings[key];else state.tasteRatings[key]=rating;save();return render();}if(d.productOpen){openProduct=d.productOpen;productSize='';return render();}if(d.productSize!==undefined){productSize=d.productSize;return render();}if(d.action==='close-product'){openProduct='';return render();}if(d.meal){openMeal=d.meal;return render();}if(d.buy)return purchase(d.buy);if(d.group)return chooseGroup(d.group);if(d.edit){editing=d.edit;imageDraft=null;return render();}
 if(d.remove){const found=products().find(x=>x.id===d.remove);if(!found||found.swapApplied||found.liveSource&&liveBusy)return;
  const dependent=!found.combo?products().filter(x=>x.combo&&!x.swapApplied&&(x.partIds||[]).some(id=>String(normalizeToken(id)).split('@')[0]===found.id)):[],affected=[...new Set(dependent.map(x=>x.id))];
  const warning=affected.length?' Связанные комбо ('+affected.length+' шт.) также исчезнут из меню, пока в них нет этого продукта.':'';
  if(!confirm('Удалить «'+found.name+'» из меню?'+warning+' История покупок сохранится.'))return;
  if(found.custom){if(found.liveSource){state.liveHidden=[...new Set([...(state.liveHidden||[]),found.id])];}state.customProducts=state.customProducts.filter(x=>x.id!==found.id);state.customCombos=state.customCombos.filter(x=>x.id!==found.id);}
  else if(found.combo){if(!state.deletedSystemCombos.includes(found.id))state.deletedSystemCombos.push(found.id);}
  else if(!state.deletedSystemProducts.includes(found.id))state.deletedSystemProducts.push(found.id);
  // Do not destroy dependent user-created combos: hide them while a component is absent.
  editing='';openProduct='';openMeal='';comparison=comparison.map(slot=>Array.isArray(slot)?slot.filter(id=>id!==found.id):slot===found.id?null:slot);
  save();return tell('Позиция удалена из меню');}

 if(d.undo)return undo(d.undo);if(d.action==='sync')return syncSchedule();if(d.action==='close'){openMeal='';return render();}if(d.action==='close-edit'){editing='';return render();}if(d.action==='more'){offerCount+=12;return render();}if(d.action==='collapse-offers'){offerCount=4;return render();}if(d.action==='reset-offer-filters'){offerChain='Все';offerKind='all';offerSort='recommended';offerDrink=false;offerCount=4;return render();}if(d.action==='travel')return travel();if(d.action==='clear'){flash='';return render();}
 if(d.action==='export-menu')return exportMenu();
 if(d.action==='import-menu'){if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.openMenu==='function')return ParabyteNative.openMenu();document.getElementById('menu-import-file')?.click();return;}
 if(d.action==='clear-variant-photo'){const row=t.closest('.variant-row');if(row){row.dataset.photoRevision=String(Number(row.dataset.photoRevision||0)+1);delete row.dataset.photoPending;row.dataset.photo='';const preview=row.querySelector('.variant-photo-preview');if(preview)preview.innerHTML='';}return;}
 if(d.action==='remove-photo'){const form=t.closest('form');if(form){form.dataset.photoRevision=String(Number(form.dataset.photoRevision||0)+1);delete form.dataset.photoPending;form.dataset.photoChanged='true';form.dataset.photo='';const prev=form.querySelector('.photo-preview');if(prev)prev.innerHTML='';}return;}
 if(d.action==='add-variant'){const rows=t.parentElement.querySelector('.variant-rows');if(!rows)return;
  const div=document.createElement('div');div.className='variant-row';div.innerHTML='<b>Новый размер</b>'+reorderHandle()+'<div class="form-two">'+[['value','Размер / количество'],['label','Подпись'],['price','Цена, ₽'],['weight','Вес, г'],['kcal','Ккал'],['protein','Белки'],['fat','Жиры'],['carbs','Углеводы']].map(([key,title])=>'<label>'+title+'<input name="variant_'+key+'" type="'+(key==='label'?'text':'number')+'" '+(key==='label'?'':'min="0" step="0.01"')+'></label>').join('')+'</div><label>Фото размера (PNG, JPG, WebP)<input class="variant-photo-input" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="variant-photo-preview"></div><button type="button" data-action="clear-variant-photo" class="subtle">Убрать фото</button><button type="button" data-action="remove-variant" class="subtle">Убрать размер</button>';
  rows.append(div);t.parentElement.querySelector('[name=useVariants]').checked=true;const box=t.closest('form')?.querySelector('.base-photo-fields');if(box)box.hidden=true;return;}
 if(d.action==='row-up'||d.action==='row-down'){const row=t.closest('.variant-row,.swap-row,.combo-component');if(row){const other=d.action==='row-up'?row.previousElementSibling:row.nextElementSibling;if(other){if(d.action==='row-up')row.parentElement.insertBefore(row,other);else row.parentElement.insertBefore(other,row);}}return;}if(d.action==='remove-variant'){t.closest('.variant-row')?.remove();return;}
 if(d.action==='add-component'){const form=t.closest('form'),container=form?.querySelector('.combo-pick');if(!container)return;const place=form.querySelector('select[name=place]')?.value||'';container.insertAdjacentHTML('beforeend',comboPartPicker(place,'',container.querySelectorAll('.combo-component').length));return;}
 if(d.action==='remove-component'){const list=t.closest('.combo-pick');if(list?.querySelectorAll('.combo-component').length<=1)return tell('В сете нужен хотя бы один продукт',true);t.closest('.combo-component')?.remove();return;}
 if(d.action==='add-swap'){const row=t.closest('.combo-component');const place=t.closest('form')?.querySelector('[name=place]')?.value||'';row?.querySelector('.swap-list')?.insertAdjacentHTML('beforeend',swapPicker(place));return;}
 if(d.action==='remove-swap'){t.closest('.swap-row')?.remove();return;}
});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='animate-ui'){state.animations=t.checked;save();return render();}if(t.id==='auto-updates'){state.autoUpdates=t.checked;save();return;}if(['offer-chain','offer-kind','offer-sort','offer-drink'].includes(t.id)){if(t.id==='offer-chain')offerChain=t.value;if(t.id==='offer-kind')offerKind=t.value;if(t.id==='offer-sort')offerSort=t.value;if(t.id==='offer-drink')offerDrink=t.checked;offerCount=4;return render();}if(t.id==='limit-input'){offerCount=4;manualLimit=capDailyFoodBudget(state,selectedDate,Math.max(0,Number(t.value)||0));return render();}
 
 if(t.id==='catalog-search'){searchTerm=t.value.trim();return render();}if(t.id==='menu-import-file'){const f=t.files?.[0];if(!f)return;if(f.size>25000000)return tell('Файл слишком большой',true);f.text().then(text=>{window.__parabyteImport(text);t.value='';}).catch(err=>tell(err.message,true));return;}if(t.classList?.contains('variant-photo-input')){handlePhoto(t.files?.[0],t.closest('.variant-row'),t.closest('form')).catch(err=>tell(err.message,true));return;}if(t.classList?.contains('photo-input')){handlePhoto(t.files?.[0],null,t.closest('form')).catch(err=>tell(err.message,true));return;}if(t.id==='catalog-sort'){state.menuSort=t.value;save();return render();}if(t.id==='catalog-place'){catalogPlace=t.value;return render();}if(t.id==='kind-filter'){kindFilter=t.value;return render();}
 if(t.dataset.compareSlot!==undefined){comparison[Number(t.dataset.compareSlot)]=t.value||null;return render();}
 if(t.name==='useVariants'){const box=t.closest('form')?.querySelector('.base-photo-fields');if(box)box.hidden=t.checked;return;}if(t.id==='product-kind'){const detail=t.closest('form')?.querySelector('.size-editor');if(detail){detail.open=['drink','side','protein'].includes(t.value);if(t.value==='drink'){detail.querySelector('[name=useVariants]').checked=true;const box=t.closest('form')?.querySelector('.base-photo-fields');if(box)box.hidden=true;}}}if(t.id==='combo-place'||t.id==='edit-combo-place'){const pick=document.querySelector(t.id==='combo-place'?'#combo-items':'#edit-combo-items');if(pick)pick.innerHTML=comboPickers(t.value);}
});

// Separate guest menu sync state; imported dishes use stable source IDs.
const LIVE_DEFAULTS={bk:{name:'Бургер Кинг',restaurant:'296'},rs:{name:'Ростикс',restaurant:'74015173'}};
let liveBusy='',liveProgress='',harRestaurants=null,livePanelOpen=false;
function liveSettings(source){return {...LIVE_DEFAULTS[source],...(state.liveMenus?.[source]||{})};}
function liveCount(source){
 return [...state.customProducts,...state.customCombos].filter(x=>source==='all'?['bk','rs'].includes(x.liveSource):x.liveSource===source).length;
}
function liveRemoveButton(source){
 const n=liveCount(source),canDisable=source==='all'?['bk','rs'].some(s=>liveSettings(s).auto):liveSettings(source).auto;
 const label=source==='all'?'Удалить все онлайн-позиции':'Удалить загруженные позиции';
 return '<button type="button" class="subtle full live-remove" data-action="live-menu-remove" data-source="'+source+'" '+(liveBusy||(!n&&!canDisable)?'disabled':'')+'>'+label+' ('+n+')</button>';
}
function removeLiveMenu(source){
 if(liveBusy||!['bk','rs','all'].includes(source))return;
 const plan=LiveMenus.planRemoval(state,source);
 if(!plan.removed.length&&!(source==='all'?['bk','rs'].some(s=>liveSettings(s).auto):liveSettings(source).auto))return;
 const label=source==='all'?'Бургер Кинга и Ростикса':LIVE_DEFAULTS[source].name;
 const notes=[plan.pinned?'В том числе изменённые вручную онлайн-позиции: '+plan.pinned+'.':'',plan.dependencies.length?'Личные комбо, использующие удаляемые продукты ('+plan.dependencies.length+'), останутся сохранёнными, но не будут отображаться, пока компоненты не вернутся.':'','Ручные блюда, точки питания, оценки и история расходов сохранятся. Автообновление этого источника отключится.'].filter(Boolean);
 if(!confirm('Удалить '+plan.removed.length+' загруженных позиций '+label+'? '+notes.join(' ')))return;
 const old={customProducts:state.customProducts,customCombos:state.customCombos,liveMenus:state.liveMenus};
 state.customProducts=plan.products;state.customCombos=plan.combos;state.liveMenus=plan.settings;
 if(!save()){Object.assign(state,old);return tell('Не удалось сохранить изменения',true);}
 const removedIds=new Set([...plan.removed,...plan.dependencies].map(x=>x.id));
 const invalid=id=>removedIds.has(String(id||'').split(/[~@]/)[0]);
 comparison=comparison.map(slot=>Array.isArray(slot)?slot.filter(id=>!invalid(id)):invalid(slot)?null:slot);
 if(invalid(editing))editing='';if(invalid(openProduct))openProduct='';openMeal='';
 livePanelOpen=true;liveProgress='Удалено онлайн-позиций: '+plan.removed.length;
 return tell(liveProgress);
}
function liveMenuPanel(){
 const available=typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.requestMenu==='function';
 return '<details id="live-menu-panel" class="add-panel" '+(liveBusy||livePanelOpen?'open':'')+'><summary>Онлайн-меню и акции</summary><div style="padding:12px"><p class="muted">Меню ресторана, купоны и цены. После первой загрузки данные доступны без сети. Обновляются только импортированные позиции, ручные правки сохраняются.</p>'+
 ['bk','rs'].map(source=>{
  const s=liveSettings(source);
  const updated=s.updated?new Date(s.updated).toLocaleString('ru-RU'):'ещё не загружалось';
  return '<form class="form" id="live-'+source+'-form"><b>'+safe(s.name)+'</b><label>ID ресторана<input name="restaurant" inputmode="numeric" pattern="[0-9]{1,12}" required value="'+safe(s.restaurant)+'" '+(liveBusy?'disabled':'')+'/></label><label><input name="auto" type="checkbox" '+(s.auto?'checked':'')+' '+(liveBusy?'disabled':'')+'> Обновлять раз в сутки при запуске</label><button class="primary full" type="submit" '+(!available||liveBusy?'disabled':'')+'>Загрузить / обновить</button><small class="muted">Последняя загрузка: '+safe(updated)+(s.partial?' · частичная':'')+' · '+liveCount(source)+' позиций'+'</small>'+(s.capturedAt?'<small class="muted">'+(s.browserCapture?'Получено с сайта: ':'Архив от ')+safe(new Date(s.capturedAt).toLocaleString('ru-RU'))+'</small>':'')+(s.error?'<small class="muted">'+safe(s.error)+'</small>':'')+(source==='rs'&&s.promos?.length?'<small class="muted">Разделов акций: '+s.promos.length+'</small>':'')+('<button type="button" class="subtle full" data-action="live-menu-browser" data-source="'+source+'" '+(liveBusy||typeof ParabyteNative==='undefined'||typeof ParabyteNative.openRestaurantBrowser!=='function'?'disabled':'')+'>Загрузить через официальный сайт</button>')+liveRemoveButton(source)+'</form>';
 }).join('<hr/>')+'<p class="muted" id="live-menu-progress" aria-live="polite">'+safe(liveProgress||(!available?'Онлайн-обновление доступно в Android-приложении.':''))+'</p><button class="subtle full" data-action="live-menu-har" '+(liveBusy?'disabled':'')+'>Импорт из HAR</button><small class="muted">Если прямой запрос не проходит, воспользуйся загрузкой через официальный сайт выше или выбери HAR с ответами меню. Файл обрабатывается только на устройстве; цены будут на дату записи.</small>'+liveRemoveButton('all')+'<button class="subtle full" data-action="live-menu-reset" '+(liveBusy?'disabled':'')+'>Вернуть скрытые онлайн-позиции</button><small class="muted">Купоны с неподтверждённым составом, ценой или КБЖУ показываются в каталоге, но не участвуют в подборе.</small></div></details>';
}
function liveProductInfo(x){
 if(!x.liveSource)return '';
 const flags=[x.liveCoupon?'Купон':'Онлайн-меню',x.liveCapturedAt?(x.liveBrowser?'Получено с сайта ':'Архив от ')+new Date(x.liveCapturedAt).toLocaleDateString('ru-RU'):'','Ресторан '+x.liveRestaurant,x.livePinned?'Изменено вручную':'',x.liveUnavailable?'Больше не в актуальном меню':'',x.liveUnverified?'Цена / состав требуют проверки':''].filter(Boolean);
 const options=(x.liveOptions||[]).map(group=>'<p><b>'+safe(group.name)+'</b><br/>'+group.choices.map(o=>safe(o.name)+(o.delta===null?' (доплата не указана)':o.delta?' ('+(o.delta>0?'+':'')+rub(o.delta)+')':'')).join('<br/>')+'</p>').join('');
 return '<section><p class="muted">'+safe(flags.join(' · '))+'</p>'+(x.liveChannels?.length?'<p class="muted">'+safe(x.liveChannels.map(c=>c==='kiosk_instore'?'Терминал':'Приложение').join(' / '))+'</p>':'')+(x.liveCouponCode&&x.liveCoupon?'<p>Код купона: '+safe(x.liveCouponCode)+'</p>':'')+(x.liveOldPrice!=null&&x.price!=null&&x.liveOldPrice>x.price?'<p>Старая цена: '+rub(x.liveOldPrice)+'</p>':'')+(x.description?'<p>'+safe(x.description)+'</p>':'')+(options?'<h3>Варианты в ресторане</h3>'+options:'')+'</section>';
}
window.__parabyteMenuChunk=(id,chunk,last)=>{
 const p=pending[id];if(!p||!Array.isArray(p.menuChunks)||typeof chunk!=='string')return;
 p.menuChars=(p.menuChars||0)+chunk.length;
 if(p.menuChars>8000000){delete pending[id];p.reject(Error('Слишком большой ответ меню'));return;}
 p.menuChunks.push(chunk);
 if(last){delete pending[id];p.resolve({text:p.menuChunks.join('')});}
};
function liveRequest(operation,restaurant,id='',key=''){
 return new Promise((resolve,reject)=>{
  const rid=uid('p');
  const timeout=setTimeout(()=>{if(pending[rid]){delete pending[rid];reject(Error('Истекло время запроса меню'));}},45000);
  pending[rid]={menuChunks:[],resolve:r=>{clearTimeout(timeout);resolve(r.text);},reject:e=>{clearTimeout(timeout);reject(e);}};
  try{ParabyteNative.requestMenu(rid,operation,String(restaurant),String(id),String(key));}
  catch(e){clearTimeout(timeout);delete pending[rid];reject(e);}
 });
}
async function syncLiveMenu(source,restaurant,auto=false,background=false){
 if(typeof LiveMenus==='undefined'||liveBusy)return false;
 if(!/^[0-9]{1,12}$/.test(restaurant)){tell('Укажи числовой ID ресторана',true);return false;}
 if(typeof ParabyteNative==='undefined'||typeof ParabyteNative.requestMenu!=='function'){if(!background)tell('Обновление доступно в Android-приложении',true);return false;}
 liveBusy=source;liveProgress='Подключение: '+LIVE_DEFAULTS[source].name;
 if(view==='places'&&!editing&&!openProduct&&!catalogAdd&&!background)render();
 const oldSettings=state.liveMenus||{},previous=liveSettings(source);livePanelOpen=true;
 const progress=(i,n)=>{
  liveProgress=LIVE_DEFAULTS[source].name+': '+i+' / '+n;
  const el=document.getElementById('live-menu-progress');if(el)el.textContent=liveProgress;
 };
 let error='',success=false;
 try{
  // Sequential requests and a small delay avoid bursts; no credentials are imported.
  let calls=0;
  const request=async(...args)=>{if(calls++)await new Promise(r=>setTimeout(r,200));return liveRequest(...args);};
  const data=await (source==='bk'?LiveMenus.burgerKing:LiveMenus.rostics)(request,restaurant,progress);
  const aliases=source==='bk'?['бургер кинг','burger king','burgerking']:['ростикс','rostics',"rostic’s","rostic's",'kfc'];
  const place=state.customPlaces.find(p=>aliases.includes(String(p.name).trim().toLowerCase()));
  const name=place?.name||LIVE_DEFAULTS[source].name;
  const at=new Date().toISOString();
  const prepare=x=>({...x,chain:name,createdAt:at,liveUpdatedAt:at});
  const oldProducts=state.customProducts,oldCombos=state.customCombos,oldPlaces=state.customPlaces;
  const different=String(previous.restaurant)!==restaurant;
  const existingProducts=different?oldProducts.map(x=>x.liveSource===source&&!x.livePinned?{...x,liveUnavailable:true}:x):oldProducts;
  const existingCombos=different?oldCombos.map(x=>x.liveSource===source&&!x.livePinned?{...x,liveUnavailable:true}:x):oldCombos;
  state.customProducts=LiveMenus.merge(existingProducts,data.products.map(prepare),source,restaurant,data.partial,state.liveHidden);
  state.customCombos=LiveMenus.merge(existingCombos,data.combos.map(prepare),source,restaurant,data.partial,state.liveHidden);
  if(!place)state.customPlaces=[...oldPlaces,{id:'live_place_'+source,name,kind:'fast',buildings:[]}];
  state.liveMenus={...(state.liveMenus||{}),[source]:{restaurant,auto,updated:at,partial:data.partial,count:data.products.length+data.combos.length,promos:data.promos||[],error:data.partial?'Не все карточки получены ('+data.failed+'); сохранён предыдущий кэш.':''}};
  if(!save()){state.customProducts=oldProducts;state.customCombos=oldCombos;state.customPlaces=oldPlaces;state.liveMenus=oldSettings;throw Error('Не удалось сохранить каталог');}
  success=true;
  liveProgress=LIVE_DEFAULTS[source].name+': '+(data.partial?'частичное обновление':'обновлено')+' · '+(data.products.length+data.combos.length)+' позиций';
 }catch(e){
  error=String(e.message||e);
  // A failed request never invalidates an offline menu.
  state.liveMenus={...(state.liveMenus||{}),[source]:{...previous,auto:/HTTP (401|403|429)/.test(error)?false:auto,error,attempted:new Date().toISOString()}};
  save();liveProgress='Ошибка: '+error;
 }
 liveBusy='';
 if(!background){
  if(view==='places'&&!editing&&!openProduct&&!catalogAdd)tell(liveProgress,!success);
  else showToast(liveProgress,!success);
 }else if(view==='places'&&!editing&&!openProduct&&!catalogAdd)render();
 return success;
}
window.__parabyteBrowserImportStart=(source,restaurant)=>{
 if(!['bk','rs'].includes(source)||!/^\d{1,12}$/.test(String(restaurant)))return;
 harRestaurants={bk:'',rs:'',[source]:String(restaurant)};
};
function importCapturedMenu(har){
 if(liveBusy)return tell('Дождись завершения загрузки меню',true);
 const ids=harRestaurants||{bk:String(liveSettings('bk').restaurant),rs:String(liveSettings('rs').restaurant)};
 harRestaurants=null;
 const fromBrowser=har.log.browserCapture===true;
 const data=LiveMenus.fromHar(har,ids);
 const count=Object.values(data).reduce((n,d)=>n+d.products.length+d.combos.length,0);
 if(typeof confirm==='function'&&!confirm('Импортировать '+count+' позиций '+(fromBrowser?'с официального сайта':'из архива')+'? Возможны неполные данные. Ручные блюда сохранятся.'))return;
 const prev={customProducts:state.customProducts,customCombos:state.customCombos,customPlaces:state.customPlaces,liveMenus:state.liveMenus};
 try{
  for(const [source,d] of Object.entries(data)){
   const restaurant=String(ids[source]),previous=liveSettings(source);
   // An older capture must not overwrite more recent live records or pinned edits.
   const at=d.capturedAt||'';
   const aliases=source==='bk'?['бургер кинг','burger king','burgerking']:['ростикс','rostics',"rostic’s","rostic's",'kfc'];
   const place=state.customPlaces.find(p=>aliases.includes(String(p.name).trim().toLowerCase()));
   const name=place?.name||LIVE_DEFAULTS[source].name;
   const prepare=x=>({...x,chain:name,createdAt:at||new Date().toISOString(),liveCapturedAt:at||null,liveBrowser:fromBrowser,liveUpdatedAt:at||null,liveUnverified:!!x.liveUnverified||!at});
   const combine=(old,incoming)=>{
    const map=new Map(old.map(x=>[x.id,x]));
    for(const entry of incoming.map(prepare)){
     const prior=map.get(entry.id);
     if((state.liveHidden||[]).includes(entry.id)||prior?.livePinned||(prior&&String(prior.liveUpdatedAt||'')>at))continue;
     // Keep a complete previous record rather than replacing it with a partial response.
     if(prior&&['kcal','protein','fat','carbs','weight'].every(k=>prior[k]!=null)&&['kcal','protein','fat','carbs','weight'].some(k=>entry[k]==null))continue;
     map.set(entry.id,{...entry,createdAt:prior?.createdAt||entry.createdAt});
    }
    return [...map.values()].map(x=>x.liveSource===source&&!x.livePinned?{...x,liveUnavailable:String(x.liveRestaurant)!==restaurant}:x);
   };
   state.customProducts=combine(state.customProducts,d.products);
   state.customCombos=combine(state.customCombos,d.combos);
   if(!place)state.customPlaces=[...state.customPlaces,{id:'live_place_'+source,name,kind:'fast',buildings:[]}];
   state.liveMenus={...(state.liveMenus||{}),[source]:{...previous,restaurant,partial:true,capturedAt:at,browserCapture:fromBrowser,...(fromBrowser&&at?{updated:at}:{}),count:d.products.length+d.combos.length,error:fromBrowser?'Данные с официального сайта; загружены только просмотренные разделы.':'Данные из HAR; актуальность в реальном времени не проверена.'}};
  }
  if(!save())throw Error('Не удалось сохранить архив');
 }catch(e){Object.assign(state,prev);throw e;}
 livePanelOpen=true;return tell((fromBrowser?'Импортировано с сайта: ':'Импортировано из HAR: ')+count+' позиций (цены на дату получения)');
}
async function autoLiveMenus(){
 if(typeof LiveMenus==='undefined'||typeof ParabyteNative==='undefined'||typeof ParabyteNative.requestMenu!=='function')return;
 for(const source of ['bk','rs']){
  const s=liveSettings(source);
  if(s.auto&&Date.now()-Math.max(Date.parse(s.updated)||0,Date.parse(s.attempted)||0)>=86400000)
   await syncLiveMenu(source,String(s.restaurant),true,true);
 }
}

render();
if(typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.requestMenu==='function')setTimeout(autoLiveMenus,1500);
if(state.autoUpdates!==false&&typeof ParabyteNative!=='undefined'&&typeof ParabyteNative.checkUpdates==='function')ParabyteNative.checkUpdates(false);

// Pointer-based drag uses actual DOM nodes so photos and unsaved input values stay with their row.
let dragging=null;
document.addEventListener('pointerdown',e=>{const h=e.target.closest?.('.drag-handle');if(!h)return;const row=h.closest('.variant-row,.swap-row,.combo-component');if(!row)return;e.preventDefault();dragging={row,h,id:e.pointerId};row.classList.add('dragging');});
document.addEventListener('pointermove',e=>{if(!dragging||e.pointerId!==dragging.id)return;const row=dragging.row,parent=row.parentElement;for(const other of [...parent.children]){if(other===row||!other.matches('.variant-row,.swap-row,.combo-component'))continue;const b=other.getBoundingClientRect();if(e.clientY>=b.top&&e.clientY<=b.bottom){if(e.clientY<b.top+b.height/2)parent.insertBefore(row,other);else parent.insertBefore(row,other.nextSibling);break;}}});
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,e=>{if(dragging&&e.pointerId===dragging.id){dragging.row.classList.remove('dragging');dragging=null;}});

/* Keep the disclosed settings panel state through partial re-renders. */
document.addEventListener('toggle',e=>{
 const el=e.target;
 if(el?.id==='live-menu-panel')livePanelOpen=el.open;
 if(el?.id==='settings-group')settingsPanels.group=el.open;
 if(el?.id==='settings-history'){
  settingsPanels.history=el.open;
  if(el.open&&typeof el.scrollIntoView==='function')el.scrollIntoView({block:'start',behavior:state.animations===false?'auto':'smooth'});
 }
},true);
function updateScrollTopVisibility(){
 const btn=document.querySelector?.('.scroll-top');
 if(btn)btn.classList.toggle('visible',(window.scrollY||document.documentElement?.scrollTop||0)>260);
}
document.addEventListener('scroll',updateScrollTopVisibility,{passive:true,capture:true});

document.addEventListener('change',e=>{if(e.target?.name==='tripFare')refreshTripEditor(e.target.closest('#transit-form'));});
