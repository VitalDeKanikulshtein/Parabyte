'use strict';
const MS=86400000, START_2026=Date.UTC(2026,7,31);
function isoDate(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function parseISO(iso){const [y,m,d]=String(iso).split('-').map(Number);return Date.UTC(y,m-1,d);}
function fromUTC(ms){return new Date(ms).toISOString().slice(0,10);}
function addDays(iso,n){return fromUTC(parseISO(iso)+MS*n);}
function daysBetween(a,b){return Math.round((parseISO(b)-parseISO(a))/MS);}
const dayFormat=iso=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(parseISO(iso)));
const wdFormat=iso=>new Intl.DateTimeFormat('ru-RU',{weekday:'short',timeZone:'UTC'}).format(new Date(parseISO(iso)));
function toMinutes(t){const m=/^(\d{1,2}):(\d{2})$/.exec(t||'');if(!m)return NaN;const h=Number(m[1]),mi=Number(m[2]);return h<24&&mi<60?h*60+mi:NaN;}
function timeStr(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
function readGroups(data,query){if(!Array.isArray(data))throw Error('Сайт вернул неизвестный формат групп');const q=query.trim().toLocaleLowerCase('ru').replaceAll('ё','е');return data.filter(x=>x&&/^\d+$/.test(String(x.group_id))&&typeof x.group_title==='string'&&x.group_title.toLocaleLowerCase('ru').replaceAll('ё','е').includes(q)).map(x=>({id:String(x.group_id),name:x.group_title.trim(),faculty:String(x.faculty||''),campus:String(x.filial_title||'')})).filter(x=>x.name).sort((a,b)=>Number(b.name.toLowerCase()===q)-Number(a.name.toLowerCase()===q)||a.name.localeCompare(b.name,'ru')).slice(0,35);}
function readSchedule(data,groupId){
 if(!Array.isArray(data))throw Error('Изменился формат расписания');let lessons=[];
 for(const x of data){
  if(!x||typeof x!=='object'||!('schedule_subject_title' in x))throw Error('В ответе отсутствуют ожидаемые поля');
  if(String(x.student_group_number_id)!==String(groupId))throw Error('Получены пары другой группы. Данные не сохранены');
  const subject=String(x.schedule_subject_title||'').trim();if(!subject)continue;
  const day=Number(x.schedule_weekday_id),match=/^\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*$/.exec(String(x.schedule_time_title||''));
  if(!Number.isInteger(day)||day<1||day>7||!match)throw Error('Неизвестный день или время пары');
  const start=match[1].padStart(5,'0'),end=match[2].padStart(5,'0');
  if(!Number.isFinite(toMinutes(start))||toMinutes(start)>=toMinutes(end)||!Number.isFinite(toMinutes(end)))throw Error('Некорректное время пары');
  if(!Array.isArray(x.schedule_weeks)||x.schedule_weeks.length===0)throw Error('В расписании нет номеров учебных недель');
  for(const weekV of x.schedule_weeks){const week=Number(weekV);if(!Number.isInteger(week)||week<1||week>53)throw Error('Неверный номер учебной недели');
   const date=fromUTC(START_2026+(week-1)*7*MS+(day-1)*MS);
   lessons.push({id:[groupId,date,start,subject].join(':'),date,start,end,title:subject,room:String(x.room_title_short||x.room_title||''),teacher:String(x.teacher_fullname||x.teacher||'')});
  }
 }
 if(!lessons.length)throw Error('В ответе не найдено занятий этой группы');
 const unique=new Map(lessons.map(x=>[[x.date,x.start,x.end,x.title,x.room].join('|'),x]));
 return [...unique.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.title.localeCompare(b.title));
}
function dateLessons(state,date){return (state.lessons||[]).filter(l=>l.date===date).sort((a,b)=>a.start.localeCompare(b.start));}
function isPE(x){return /физ\s*культ|физ\s*восп|физическ|\bфиз-?ра\b|\bспорт\b/i.test(String(x.title||''));}
function getCorpus(room){const s=String(room||'').toLowerCase();let m=s.match(/(?:корпус|корп\.?|\bк\.?)[\s№-]*([0-9]{1,2})(?!\d)/i);if(m)return String(Number(m[1]));m=s.match(/^([1679])[-/.\s]?[0-9]{2,4}\b/);if(m)return m[1];m=s.match(/\b([1-9])\s*(?:-?й\s*)?(?:корпус|корп\.?|к\b)/i);return m?m[1]:'';}
function campusForDay(state,date){const assigned=state.campusOverrides?.[date];if(assigned)return String(assigned);const x=dateLessons(state,date);const counts={};for(const l of x){if(isPE(l))continue;const c=getCorpus(l.room);if(c)counts[c]=(counts[c]||0)+1;}
 const best=Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];return best||String(state.homeCampus||'');}
function ridesForDay(state,date){const forced=state.tripOverrides?.[date];if(forced!==undefined&&forced!==null&&Number.isInteger(Number(forced))&&Number(forced)>=0&&Number(forced)<=6)return Number(forced);
 const ls=dateLessons(state,date);if(!ls.length)return 0;const phys=ls.filter(isPE),other=ls.filter(x=>!isPE(x));if(!phys.length||!other.length)return 2;
 const firstPhys=isPE(ls[0]),lastPhys=isPE(ls[ls.length-1]);return firstPhys||lastPhys?3:4;}
function mealWindow(ls,kind){
 if(!ls.length)return null;
 const minGap=kind==='meal'?27:15, gaps=[];
 for(let i=0;i<ls.length-1;i++){
  const end=toMinutes(ls[i].end),next=toMinutes(ls[i+1].start),gap=next-end;
  if(gap>=minGap+8){const start=end+4,finish=next-4;
   gaps.push({start:timeStr(start),end:timeStr(finish),score:Math.abs((start+finish)/2-13*60)+(gap<40?12:0),inBreak:true,label:(gap>=55?'Окно ':'Большая перемена ')+timeStr(start)+'–'+timeStr(finish)});
  }
 }
 if(gaps.length){gaps.sort((a,b)=>a.score-b.score);return gaps[0];}
 const end=toMinutes(ls[ls.length-1].end);
 return {start:timeStr(end),end:timeStr(Math.min(1439,end+40)),label:'После пар, с '+timeStr(end),inBreak:false};
}
function rawDayAssessment(state,date){
 if(!state.group||!state.updated||!state.lessons?.length)return {level:'unknown',title:'Укажи группу',detail:'Нужно расписание для определения подходящего времени.',hours:0,weight:0,rides:0,window:null,lessons:0};
 const ls=dateLessons(state,date);if(!ls.length)return {level:'off',title:'Сегодня без занятий',detail:'Можно поесть дома.',hours:0,weight:0,rides:0,window:null,lessons:0};
 const hours=(toMinutes(ls[ls.length-1].end)-toMinutes(ls[0].start)+2*Number(state.commute??45))/60;
 const level=hours>=6.6?'meal':hours>=3.9?'snack':'home';
 const title=level==='meal'?'Время для обеда':level==='snack'?'Можно перекусить':'Короткий учебный день';
 const detail=level==='meal'?'Стоит запланировать нормальную еду, а не только снеки.':level==='snack'?'Выбирай перекус по голоду.':'При желании можно поесть дома.';
 return {level,title,detail,hours,weight:level==='meal'?2.4:level==='snack'?1.3:0.25,rides:ridesForDay(state,date),window:mealWindow(ls,level),lessons:ls.length,first:ls[0].start,last:ls[ls.length-1].end,corpus:campusForDay(state,date)};
}
function minimumMealHours(state){const n=Number(state.minMealHours??0);return Number.isFinite(n)?Math.min(24,Math.max(0,n)):0;}
function mealDayStatus(state,date){const x=state.mealDayStatus?.[date];return x==='eaten'||x==='skip'||x==='include'?x:'normal';}
function dayAssessment(state,date){const a=rawDayAssessment(state,date),status=mealDayStatus(state,date);
 if(status==='normal'&&a.level!=='unknown'&&a.level!=='off'&&a.hours<minimumMealHours(state))return {...a,level:'excluded',weight:0,window:null,title:'Короткий день исключён',detail:'Продолжительность дня меньше установленного порога '+minimumMealHours(state)+' ч. Проезд учитывается.'};
 if(status==='normal'||status==='include')return a;
 return {...a,level:status,weight:0,window:null,title:status==='eaten'?'Уже поел':'Не буду есть',detail:'День исключён из расчёта питания. Проезд и записанные расходы остаются.'};
}
// A stipend period ends just before the next payment, after reserving its outbound ride.
function nextPayday(date,anchor){const d=new Date(parseISO(date)),day=Number(anchor)||d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return fromUTC(d.getTime());}
function fareForDay(state,date){const fare=Number(state.tripFares?.[date]??state.fare??35);return [35,42,46].includes(fare)?fare:Math.max(0,Number(state.fare??35));}
function tripFaresForDay(state,date){
 const rides=ridesForDay(state,date),fallback=fareForDay(state,date);
 const saved=state.tripFareItems?.[date];
 return Array.from({length:rides},(_,i)=>Array.isArray(saved)&&[35,42,46].includes(Number(saved[i]))?Number(saved[i]):fallback);
}
function scheduledTransitCost(state,date,skip=0,count=null){
 const fares=tripFaresForDay(state,date);
 const prepaid=(state.history||[]).some(h=>h.type==='travel-out'&&h.dateKey===date)?1:0;
 const from=Math.min(fares.length,prepaid+skip);
 const remaining=fares.slice(from,count===null?undefined:from+count);
 return Math.round(remaining.reduce((sum,v)=>sum+v,0)*100)/100;
}
function scheduledRides(state,date){if((state.history||[]).some(h=>h.type==='travel'&&h.dateKey===date))return 0;return Math.max(0,ridesForDay(state,date)-((state.history||[]).some(h=>h.type==='travel-out'&&h.dateKey===date)?1:0));}
function periodTransit(state,start,end,afterPayment=false){let rides=0,cost=0;const count=Math.min(120,Math.max(0,daysBetween(start,end)));for(let i=0;i<count;i++){const d=addDays(start,i),extra=i===0&&afterPayment?1:0,n=Math.max(0,scheduledRides(state,d)-extra);rides+=n;cost+=scheduledTransitCost(state,d,extra,n);}const last=Math.min(1,scheduledRides(state,end));rides+=last;cost+=scheduledTransitCost(state,end,0,last);return {rides,cost:Math.round(cost*100)/100};}
function budgetPeriod(state,date,today){if(!state.payday||!Number.isFinite(daysBetween(today,state.payday))||daysBetween(today,date)<0)return null;
 const first=state.payday,amount=Math.max(0,Number(state.scholarship)||0),balance=Math.max(0,Number(state.balance)||0);
 if(date<first&&today<first)return {start:today,end:first,balance,afterPayment:false,projected:false};
 if(date<first)return null;
 const anchor=state.stipendAnchor||Number(first.slice(-2));let start=first,end=nextPayday(start,anchor);for(let i=0;i<24&&date>=end;i++){start=end;end=nextPayday(start,anchor);}
 if(date>=end||!amount)return null;
 return {start,end,balance:amount,afterPayment:true,projected:true};
}
function periodFinance(state,period){const {start,end,balance,afterPayment}=period,days=Math.max(0,daysBetween(start,end)),transit=periodTransit(state,start,end,afterPayment);
 const available=Math.max(0,balance-Math.max(0,Number(state.essentials)||0)-transit.cost);
 let weighted=0;for(let i=0;i<Math.min(days,120);i++){const date=addDays(start,i);weighted+=dayAssessment(state,date).weight;}
 return {...period,available,days,weighted,valid:true,transit};
}
function transitForecast(state,today){const period=budgetPeriod(state,today,today);return period?periodTransit(state,period.start,period.end,period.afterPayment):{rides:0,cost:0};}
function finance(state,today,date=today){const period=budgetPeriod(state,date,today);if(!period)return {available:Math.max(0,Number(state.balance)||0),days:null,budget:null,weighted:0,valid:false,transit:{rides:0,cost:0}};
 const f=periodFinance(state,period),weight=dayAssessment(state,date).weight;return {...f,budget:capDailyFoodBudget(state,date,f.weighted?Math.floor(f.available*weight/f.weighted):0)};
}
function plannedPaidDays(state,today){const period=budgetPeriod(state,today,today),out=[];if(!period)return out;
 for(let i=0;i<Math.min(120,daysBetween(period.start,period.end));i++){const date=addDays(period.start,i),a=dayAssessment(state,date);if(a.level==='meal'||a.level==='snack')out.push({date,index:i,weight:a.weight});}return out;
}
function capDailyFoodBudget(state,date,amount){
 if(state.maxDailyFood==null||state.maxDailyFood==='')return amount;
 const cap=Number(state.maxDailyFood);
 if(!Number.isFinite(cap)||cap<0)return amount;
 const spent=(state.history||[]).filter(x=>x.type==='food'&&x.dateKey===date).reduce((s,x)=>s+Math.max(0,Number(x.price)||0),0);
 const remaining=Math.max(0,Math.round((cap-spent)*100)/100);
 return amount==null?remaining:Math.min(Math.max(0,amount),remaining);
}
function dailyAllowance(state,date,today){const f=finance(state,today,date);return f.valid?f.budget:null;}
function receiveStipend(state,today){if(!state.payday||today<state.payday||!(Number(state.scholarship)>0))return false;
 const day=state.payday,rides=scheduledRides(state,day),fares=tripFaresForDay(state,day),outbound=rides?(fares[0]??fareForDay(state,day)):0;
 if(Number(state.balance||0)<outbound)return false;
 state.balance=Math.round((Number(state.balance||0)-outbound+Number(state.scholarship))*100)/100;
 if(outbound)state.history.unshift({id:'stipend-out-'+day,dateKey:day,type:'travel-out',price:outbound,title:'Проезд до стипендии'});
 state.history.unshift({id:'stipend-'+day,dateKey:day,type:'income',price:Number(state.scholarship),title:'Стипендия'});
 state.stipendAnchor=state.stipendAnchor||Number(day.slice(-2));state.payday=nextPayday(day,state.stipendAnchor);state.stipendPaidDay=day;return true;
}
function availableProducts(chain='Все',products=typeof MENU==='undefined'?[]:MENU){return products.filter(x=>Number.isFinite(Number(x.price))&&Number(x.price)>0&&(chain==='Все'||x.chain===chain));}
function itemType(x){
 if(x.combo)return 'combo';
 if(['pizza','shawarma','rolls'].includes(x.mealType))return x.mealType;
 if(x.mealType==='hot'||x.category==='Обеды')return 'hot';
 if(x.category==='Напитки'||x.mealType==='drink')return 'drink';
 if(x.category==='Гарниры'||x.mealType==='side')return 'side';
 if(x.category==='Десерты'||x.mealType==='dessert')return 'dessert';
 if(x.category==='Наггетсы'||x.mealType==='protein')return 'protein';return 'main';
}
function expandParts(x,byId){if(x.combo&&x.partIds?.length)return x.partIds.flatMap(id=>{const part=byId.get(id);return part?expandParts(part,byId):[];});return [x];}
// Bounded candidate generator, not a spending optimiser: many choices, including 4–8 repeated small items.
// Never increases portions merely to exhaust the user's funds.
// A meal is built around an entree, never around an unlimited quantity of nuggets.
// Protein sides, drinks, desserts and fries complement the entree instead of replacing it.
function combineMeals(limit,products){
 const max=Math.max(0,Number(limit)||0),priced=availableProducts('Все',products).filter(x=>x.price<=max);
 const byId=new Map(products.map(x=>[x.id,x])),groups=new Map(),out=[],seen=new Set();
 for(const x of priced){if(!groups.has(x.chain))groups.set(x.chain,[]);groups.get(x.chain).push(x);}
 function add(items){
  if(!items.length||items.length>9)return;
  const key=items.map(x=>x.id).sort().join('~');if(seen.has(key))return;seen.add(key);
  const components=items.flatMap(x=>x.visualParts?.length?x.visualParts:expandParts(x,byId)),types=components.map(itemType);
  if(!types.some(t=>['main','hot','pizza','shawarma','rolls','combo','protein'].includes(t)))return;
  // Limit separately purchased nuggets, not those already included in a combo.
  if(items.filter(x=>!x.combo&&itemType(x)==='protein').length>2)return;
  if(!items.some(x=>x.combo)&&(types.filter(t=>t==='drink').length>1||types.filter(t=>t==='side').length>1||types.filter(t=>t==='dessert').length>1))return;
  const price=Math.round(items.reduce((n,x)=>n+Number(x.price),0)*100)/100;if(price>max+0.001)return;
  const sum=k=>Math.round(items.reduce((n,x)=>n+Number(x[k]||0),0)*100)/100;
  out.push({key,items,chain:items[0].chain,price,weight:sum('weight'),kcal:sum('kcal'),protein:sum('protein'),fat:sum('fat'),carbs:sum('carbs'),hot:types.some(t=>['hot','pizza','shawarma','rolls'].includes(t)),drink:types.includes('drink'),types});
 }
 for(const list of groups.values()){
  const entrees=list.filter(x=>['main','hot','combo','pizza','shawarma','rolls'].includes(itemType(x)));
  const protein=list.filter(x=>itemType(x)==='protein');
  const sides=list.filter(x=>itemType(x)==='side');
  const drinks=list.filter(x=>itemType(x)==='drink');
  const desserts=list.filter(x=>itemType(x)==='dessert');
  const anchor=entrees.length?entrees:protein;
  const combos=list.filter(x=>x.combo),extras=list.filter(x=>!x.combo);
  // Enumerate all affordable pairs, including variants and two identical combos.
  // Also allow a third purchased item with a combo. Bound the search to avoid
  // explosive growth on phones with many custom combos and size variants.
  for(let i=0;i<combos.length;i++){
   const combo=combos[i];add([combo]);
   for(const extra of extras){if(combo.price+extra.price>max)continue;add([combo,extra]);
    for(const drink of drinks)if(combo.price+extra.price+drink.price<=max)add([combo,extra,drink]);
    if(['main','hot','pizza','shawarma','rolls'].includes(itemType(extra))){
     add([combo,extra,extra]);
     for(const side of sides)if(combo.price+extra.price+side.price<=max)add([combo,extra,side]);
    }
   }
   for(let j=i;j<combos.length;j++){const other=combos[j];if(combo.price+other.price>max)continue;add([combo,other]);}
  }
  for(const main of anchor){add([main]);if(main.combo)continue;
   const type=itemType(main);
   for(let count=1;count<=((type==='main')?6:2);count++){
    if(count*main.price>max)break;
    const base=Array(count).fill(main);add(base);
    for(const drink of drinks)add([...base,drink]);
    if(count>3)continue;
    for(const side of sides){add([...base,side]);for(const drink of drinks)add([...base,side,drink]);}
    for(const extra of protein){
     if(type==='protein')continue;
     add([...base,extra]);for(const drink of drinks)add([...base,extra,drink]);
     if(count<=2){for(const side of sides){add([...base,side,extra]);for(const drink of drinks)add([...base,side,extra,drink]);}}
    }
    if(count<=2)for(const dessert of desserts){add([...base,dessert]);for(const drink of drinks)add([...base,dessert,drink]);}
   }
   if(type==='protein')continue;
   for(const other of entrees){if(other.id<=main.id||other.combo)continue;
    const items=[main,other];add(items);
    for(const drink of drinks)add([...items,drink]);
    for(const side of sides)add([...items,side]);
    for(const extra of protein)add([...items,extra]);
   }
  }
 }
 return out;
}

function groupTitle(items){const seen=new Map();for(const x of items)seen.set(x.name,(seen.get(x.name)||0)+1);return [...seen].map(([name,n])=>n>1?name+' ×'+n:name).join(' + ');}
function recommendMeals(state,date,limit,products,places,previous=[],all=false){
 const a=dayAssessment(state,date);if(['off','unknown','skip','eaten','excluded'].includes(a.level))return [];
 const isMeal=a.level==='meal',near=a.corpus||campusForDay(state,date),budget=Math.max(0,Number(limit)||0);
 const candidates=combineMeals(budget,products||MENU).filter(x=>x.kcal>=(isMeal?260:140)&&x.weight>=(isMeal?120:65));
 for(const x of candidates){
  const desired=isMeal?790:430,high=isMeal?1450:930;
  const hasMain=x.types.some(t=>['main','hot','pizza','shawarma','rolls'].includes(t))||x.items.some(y=>y.combo);
  const fullEntree=x.types.some(t=>['hot','pizza','shawarma','rolls'].includes(t));
  const proteinSide=x.types.filter(t=>t==='protein').length;
  const extrasPenalty=Math.max(0,x.types.filter(t=>t==='drink').length-1)*28+Math.max(0,x.types.filter(t=>t==='side').length-1)*18+Math.max(0,x.types.filter(t=>t==='dessert').length-1)*20+Math.max(0,proteinSide-2)*25;
  const repeated=new Map();for(const part of x.items)repeated.set(part.id,(repeated.get(part.id)||0)+1);
  const repeatPenalty=[...repeated.values()].reduce((n,count)=>n+Math.max(0,count-2)**1.4*12,0);
  const snackPenalty=!hasMain?(isMeal?105:22):0;
  const kcalGood=Math.min(x.kcal,desired),kcalFit=75-Math.abs(desired-kcalGood)*.10;
  const portionPenalty=Math.max(0,x.kcal-high)*.50+Math.max(0,x.weight-(isMeal?850:550))*.18;
  const proteinReward=Math.min(x.protein,isMeal?50:32)*1.4;
  const pricePenalty=18*Math.sqrt(x.price/Math.max(1,budget)); // price vs nutrition, no fixed 300 ₽ preference
  const place=places.find(p=>p.name===x.chain),close=near&&place?.buildings?.map(String).includes(String(near));
  const recentPenalty=previous.reduce((sum,p)=>sum+(p.key===x.key?70:0)+(p.chain===x.chain?4:0)+x.items.reduce((n,z)=>n+((p.ids||[]).includes(z.id)?8:0),0),0);
  const rated=x.items.map(item=>Number(state.tasteRatings?.[String(item.comboRoot||item.id).split('@')[0]])).filter(n=>Number.isInteger(n)&&n>=1&&n<=5);const tasteBonus=rated.length?(rated.reduce((sum,n)=>sum+n,0)/rated.length-3)*12:0;
  const dietBonus=fullEntree?32:0,drinkBonus=x.drink?11:0;
  x.score=kcalFit+proteinReward+Math.min(x.weight,desired*.8)*.045+dietBonus+drinkBonus+tasteBonus+(close?10:0)
   -portionPenalty-repeatPenalty-snackPenalty-extrasPenalty-(proteinSide>=2?25:0)-Math.max(0,x.fat-(isMeal?65:40))*.9-pricePenalty-recentPenalty;
  x.reason=fullEntree?'Горячий обед':x.drink?'С напитком':close?'Рядом с корпусом '+near:hasMain?'Основное блюдо':'Лёгкий перекус';
 }
 candidates.sort((a,b)=>b.score-a.score||a.price-b.price);
 const picked=[],seen=new Set();
 function take(x){if(!x||seen.has(x.key))return;seen.add(x.key);picked.push(x);}
 take(candidates[0]);
 take(candidates.find(x=>x.hot&&x.score>=candidates[0]?.score-85));
 take(candidates.find(x=>x.drink&&x.score>=candidates[0]?.score-70));
 take(candidates.filter(x=>x.items.length>=4&&x.items.every(y=>y.id===x.items[0].id)&&itemType(x.items[0])==='main'&&x.items[0].price<=100&&x.kcal<=1800).sort((a,b)=>a.items[0].price-b.items[0].price||a.price-b.price)[0]);
 take(candidates.find(x=>x.items.length>=4&&x.types.filter(t=>t==='main').length>=4&&x.kcal<=2000));
 // Present different price bands, locations and entree choices, not 14 variants of the same nugget box.
 for(const fraction of [.25,.45,.65,.85])take(candidates.find(x=>x.price>=budget*fraction&&x.kcal<=1700&&x.score>=candidates[0]?.score-125));
 const signatures=new Set(picked.map(x=>x.chain+'|'+x.items.find(y=>['main','hot','pizza','shawarma','rolls','combo'].includes(itemType(y)))?.id));
 for(const x of candidates){const entree=x.items.find(y=>['main','hot','pizza','shawarma','rolls','combo'].includes(itemType(y))),sig=x.chain+'|'+(entree?.id||x.items[0]?.id);
  if(!signatures.has(sig)){take(x);signatures.add(sig);}if(picked.length>=10)break;
 }
 for(const x of candidates){take(x);if(picked.length>=14)break;}
 return all?[...picked,...candidates.filter(x=>!seen.has(x.key))]:picked.slice(0,14);
}

if(typeof module!=='undefined')module.exports={isoDate,parseISO,addDays,daysBetween,readGroups,readSchedule,dateLessons,isPE,getCorpus,campusForDay,ridesForDay,mealWindow,mealDayStatus,minimumMealHours,dayAssessment,transitForecast,finance,plannedPaidDays,dailyAllowance,capDailyFoodBudget,nextPayday,receiveStipend,scheduledRides,fareForDay,tripFaresForDay,scheduledTransitCost,combineMeals,groupTitle,recommendMeals,availableProducts,itemType};
