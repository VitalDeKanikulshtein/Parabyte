const assert=require('node:assert/strict');
const L=require('../web-src/live-menus.js');
const dish=(id,name,price,weight,kcal,protein,fat,carbs)=>({main_info:{id,name,price,adult:false},composition:{unit:{amount:weight,name:'г'},kcals:{amount:kcal},proteins:{amount:protein},fats:{amount:fat},carbs:{amount:carbs}}});
const rows=(...values)=>values.map((v,i)=>i.toString(16)+':'+JSON.stringify(v)).join('\n');

async function run(){
 const angus=dish(1735,'Ангус Пармеджано',62999,320,900,39,56,59);
 const parsed=L.bkDish(angus,'296');
 assert.equal(parsed.price,629.99);assert.equal(parsed.weight,320);assert.equal(parsed.kcal,900);
 // Sanitized shape and numeric example from the public group/coupon response.
 const nuggets=dish(103,'Наггетсы (9 шт.)',9999,124,360,19,21,24);
 const bigger={...dish(105,'Наггетсы (12 шт.)',15998,165,480,26,28,32),upsale:true,upsale_price:5999};
 const coupon={main_info:{id:7382,name:'9 наггетсов за 99,99',price:0},slots:[{min_limit:1,max_limit:1,dishes:[{...nuggets,upsale:false},bigger]}]};
 const c=L.bkCoupon(coupon,'296');
 assert.equal(c.price,99.99);assert.equal(c.kcal,360);assert.equal(c.liveOptions[0].choices[1].delta,59.99);
 assert.equal(L.bkCoupon({...coupon,main_info:{...coupon.main_info,price:2000}},'296').liveUnverified,true);
 const catalog={result:{categories:[{menu_positions:[{id:271,type:'group'},{id:7382,type:'general_coupon'}]}],keys:{prices_key:'guest-test'}}};
 const calls=[];
 const b=await L.burgerKing(async(op,r,id,key)=>{
  calls.push([op,id,key]);
  if(op==='bk-menu')return JSON.stringify(catalog);
  assert.equal(key,'guest-test');
  if(op==='bk-group')return JSON.stringify({result:{group:{dishes:[angus,nuggets,bigger]}}});
  return JSON.stringify({result:{general_coupon:coupon}});
 },'296');
 assert.equal(b.products.length,3);assert.equal(b.combos.length,1);assert.equal(b.partial,false);
 assert.equal(b.combos[0].partIds[0],L.idFor('bk','296','dish',103));
 assert.equal(b.combos[0].swaps[0].options[0].delta,59.99);
 assert.equal(calls.length,3);

 const info={id:'1727535',rkeeperCode:'1',name:'Шефбургер оригинальный',priceMinor:14900,type:'dish',salesChannels:['kiosk_instore','mobile_instore']};
 const schema={'@type':'Product',sku:'1727535',name:info.name,offers:{price:'149'}};
 const detail=rows({dangerouslySetInnerHTML:{__html:JSON.stringify(schema)}},{nutrition:{calories:212.75,proteins:14.13,fats:8.45,carbohydrates:20.04},weight:{value:203,unit:'gr'}});
 const rs=L.rsBase(info,'74015173',L.flight(detail));assert.equal(rs.kcal,431.88);assert.equal(rs.protein,28.68);assert.equal(rs.price,149);
 const menu=rows({currentStoreId:'74015173',currentAddress:'Уфа'},{dishes:[info]});
 const offer={id:'758025',rkeeperCode:'8358',name:'Чизбургер комбо',priceMinor:28700,oldPriceMinor:34100,type:'combo',salesChannels:['mobile_instore','kiosk_instore']};
 const coupons=rows({mobileCoupons:[offer],kioskCoupons:[offer]});
 const comboRows=rows({dangerouslySetInnerHTML:{__html:JSON.stringify({'@type':'Product',sku:'758025',name:offer.name,offers:{price:'287'}})}},
  ['$','section','758054',{children:[['$','h2',null,{children:'Бургер'}],{href:'/product/921657',children:{alt:'Чизбургер'}}]}]);
 const result=await L.rostics(async(op,r,id)=>{
  if(op==='rs-menu')return menu;
  if(op==='rs-coupons')return coupons;
  if(op==='rs-promo')return rows({href:'/promo/crazydays'});
  if(op==='rs-product')return id==='758025'?comboRows:detail;
  throw Error('unexpected request '+op);
 },'74015173');
 assert.equal(result.products.length,1);assert.equal(result.combos.length,1);
 assert.equal(result.combos[0].price,287);assert.equal(result.combos[0].liveUnverified,true);
 assert.equal(result.combos[0].liveOptions[0].choices[0].delta,null);
 assert.equal(result.promos[0],'/promo/crazydays');
 await assert.rejects(()=>L.rostics(async()=>rows({currentStoreId:'123'}),'74015173'),/ресторан/);

 const local={id:'user_1',name:'Ручной продукт',price:100};
 const updated={...parsed,price:500};
 assert.equal(L.merge([local,parsed],[updated],'bk','296',false)[0],local);
 assert.equal(L.merge([parsed],[updated],'bk','296',false)[0].price,500);
 assert.equal(L.merge([{...parsed,livePinned:true}],[updated],'bk','296',false)[0].price,629.99);
 assert.equal(L.merge([parsed],[],'bk','296',true)[0].liveUnavailable,false);
 assert.equal(L.merge([parsed],[],'bk','296',false)[0].liveUnavailable,true);
 assert.equal(L.merge([parsed],[],'bk','999',true)[0].liveUnavailable,true);
 assert.equal(L.merge([], [updated], 'bk','296',false,[updated.id]).length,0);
 assert.equal(L.photo('https://evil.example/x.png'),null);
 assert.equal(L.photo('https://s82079.cdn.ngenix.net/imo/transform/profile=web0common0product0card/a-b'), 'https://s82079.cdn.ngenix.net/imo/transform/profile=web0common0product0card/a-b');
 const e=(url,method,raw,params)=>({startedDateTime:'2026-12-09T04:30:00Z',request:{url,method,postData:params?{text:JSON.stringify({params})}:undefined,headers:[{name:'Authorization',value:'must-not-be-copied'}]},response:{status:200,content:{text:raw}}});
 const base='https://orderapp.burgerkingrus.ru/gateway/menu-composition/api/v7/menu';
 const har={log:{entries:[
  e(base+'/group','POST','{"result":{"group":{"dishes":['+JSON.stringify(angus)+',{"main_info":', {restaurant_id:296,type:'stay'}),
  e(base+'/general_coupon','POST',JSON.stringify({result:{general_coupon:coupon}}),{restaurant_id:296,type:'stay'}),
  e(base+'/group','POST',JSON.stringify({result:{group:{dishes:[bigger]}}}),{restaurant_id:999,type:'stay'}),
  e('https://rostics.ru/','GET',menu),
  e('https://rostics.ru/coupons','GET',coupons),
  e('https://rostics.ru/product/1727535','GET',detail)
 ]}};
 const imported=L.fromHar(har,{bk:'296',rs:'74015173'});
 assert.equal(imported.bk.products.length,1);assert.equal(imported.bk.products[0].price,629.99);
 assert.equal(imported.bk.combos.length,1);assert.equal(imported.rs.products[0].price,149);
 assert.equal(imported.rs.combos[0].price,287);assert.equal(imported.bk.capturedAt,'2026-12-09T04:30:00.000Z');
 assert.equal(JSON.stringify(imported).includes('must-not-be-copied'),false);
 const {capDailyFoodBudget}=require('../app/src/main/assets/core.js');
 assert.equal(capDailyFoodBudget({maxDailyFood:200,history:[]},'2026-12-09',500),200);
 assert.equal(capDailyFoodBudget({maxDailyFood:200,history:[{type:'food',price:140,dateKey:'2026-12-09'},{type:'travel',price:35,dateKey:'2026-12-09'}]},'2026-12-09',500),60);
 assert.equal(capDailyFoodBudget({maxDailyFood:null},'2026-12-09',500),500);
 assert.equal(capDailyFoodBudget({maxDailyFood:0},'2026-12-09',500),0);
 // Guest catalog shape: group membership is a list of IDs, not dish objects.
 const guest={result:{categories:[{menu_positions:[{id:3,type:'group'},{id:3761,type:'combo'}]}],
  groups:[{main_info:{id:3,name:'Кинг Фри',price:11999,type:'group'},included_dishes:[103]}],
  dishes:[{main_info:{id:103,name:nuggets.main_info.name,price:19999,type:'dish',image:{name:'catalog/images/dishes/7b8b6567d08ccdb79d74e3940919dc91.png'}}}],
  combos:[{main_info:{id:3761,name:'Перекусить комбо Малое',price:38999,type:'combo'}}],keys:{prices_key:'guest-test'}}};
 const realCombo={main_info:{id:3761,name:'Перекусить комбо Малое',price:0},slots:[{min_limit:1,max_limit:1,dishes:[{...nuggets,upsale:false}]}]};
 const parsedGuest=L.bkMenu(guest,'296');
 assert.equal(parsedGuest.products.size,1);
 assert.equal(parsedGuest.products.get(nuggets.main_info.id.toString())===undefined,true);
 assert.equal([...parsedGuest.products.values()][0].price,199.99);
 assert.equal(parsedGuest.comboDetails[0],'3761');
 const guestHar={log:{entries:[e(base,'POST',JSON.stringify(guest),{restaurant_id:296,type:'stay'}),e(base+'/combo','POST',JSON.stringify({result:{combo:realCombo}}),{restaurant_id:296,type:'stay'})]}};
 const recovered=L.fromHar(guestHar,{bk:'296',rs:''}).bk;
 assert.equal(recovered.products[0].price,199.99);assert.equal(recovered.products[0].kcal,360);
 assert.equal(recovered.combos[0].price,99.99);
 assert.equal(recovered.products[0].photo,'https://orderapp-app-static.burgerkingrus.ru/x256/catalog/images/dishes/7b8b6567d08ccdb79d74e3940919dc91.png');
 const guestLive=await L.burgerKing(async(op)=>{
  if(op==='bk-menu')return JSON.stringify(guest);
  if(op==='bk-group')return JSON.stringify({result:{group:{dishes:[{...nuggets,main_info:{...nuggets.main_info,price:19999}}]}}});
  if(op==='bk-combo')return JSON.stringify({result:{combo:realCombo}});
  throw Error('unexpected '+op);
 },'296');
 assert.equal(guestLive.combos[0].price,99.99);assert.equal(guestLive.products[0].price,199.99);
 const manual={id:'manual',name:'Ручной бургер',chain:'Бургер Кинг'};
 const edited={...parsed,livePinned:true};
 const manualCombo={id:'personal-combo',partIds:[parsed.id+'@300',manual.id]};
 const rsCombo={id:'live_rs_test',liveSource:'rs',combo:true};
 const existing={customProducts:[manual,edited],customCombos:[manualCombo,rsCombo],liveMenus:{bk:{restaurant:'296',auto:true,updated:'old'},rs:{restaurant:'74015173',auto:true}},history:[{id:'purchase'}]};
 const remove=L.planRemoval(existing,'bk');
 assert.equal(remove.removed.length,1);assert.equal(remove.pinned,1);
 assert.equal(remove.products[0],manual);assert.equal(remove.combos.length,2);
 assert.equal(remove.dependencies[0],manualCombo);assert.equal(remove.settings.bk.auto,false);
 assert.equal(remove.settings.bk.restaurant,'296');assert.equal(remove.settings.bk.updated,undefined);
 assert.equal(remove.settings.rs.auto,true);assert.equal(existing.customProducts.length,2);
 const all=L.planRemoval(existing,'all');
 assert.equal(all.removed.length,2);assert.equal(all.combos[0],manualCombo);
 assert.equal(all.settings.rs.auto,false);assert.equal(existing.history.length,1);
 // Shape reproduced from a saved public Rostic's card (title, Flight ref, price).
 const card={href:'/product/1764395',children:['$','article',null,{children:[
  ['$','h3',null,{children:'Китайский Бургер оригинальный'}],
  ['$','$L3a',null,{src:'https://s82079.cdn.ngenix.net/imo/transform/profile=web0common0product0card/a-b',alt:'Китайский Бургер оригинальный'}],
  '$L3b'
 ]}]};
 const priceNode=['$','p',null,{className:'font-open-sans-condensed',children:['$','span',null,{children:['от 300',['$','span',null,{children:' ₽'}]]}]}];
 const cardRaw=rows({currentStoreId:'74015173'},card)+'\n3b:'+JSON.stringify(priceNode);
 const cardHtml='<html><script>self.__next_f.push([1,'+JSON.stringify(cardRaw)+'])</script></html>';
 const cardRec=L.rsListing(L.flight(cardHtml)).get('1764395');
 assert.equal(cardRec.name,'Китайский Бургер оригинальный');
 assert.equal(cardRec.priceMinor,30000);assert.equal(cardRec.pricePrefix,'from');
 assert.equal(L.rsBase(cardRec,'74015173',null).liveUnverified,true);
 const browserHar={log:{browserCapture:true,entries:[
  e('https://rostics.ru/product/1727535','GET',detail),
  e('https://rostics.ru/','GET',rows({currentStoreId:'999'})),
  e('https://rostics.ru/','GET',cardHtml)
 ]}};
 const browserImport=L.fromHar(browserHar,{bk:'',rs:'74015173'});
 assert.equal(browserImport.rs.products.length,1);assert.equal(browserImport.rs.products[0].price,300);
 assert.equal(browserImport.rs.products[0].liveUnverified,true);
 const mixed={log:{browserCapture:true,entries:[...browserHar.log.entries,e('https://rostics.ru/','GET',rows({currentStoreId:'999'}))]}};
 await assert.rejects(async()=>L.fromHar(mixed,{bk:'',rs:'74015173'}),/выбранного ресторана/);
 console.log('OK: browser import and rendered Rostic card');
 console.log('OK: bulk removal and manual record preservation');
 console.log('OK: live menu parsing, local HAR fallback, price units, coupon swaps, RSC, restaurant checks, cache, user edits and daily food cap');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
