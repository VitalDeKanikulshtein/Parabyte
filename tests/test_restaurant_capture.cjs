const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/restaurant-capture.js'),'utf8');
async function run(){
 const messages=[],calls=[];
 const response={status:200,headers:{get:()=> 'application/json'},clone(){return this;},text:async()=>JSON.stringify({result:{group:{dishes:[{main_info:{id:123,name:'Бургер',price:10000}}]},personal_coupons:[{token:'private'}]}})};
 const denied={...response,status:403};
 const win={ParabyteCatalog:{postMessage:text=>messages.push(JSON.parse(text))},fetch:async(url,init)=>{calls.push(url);return init?.testDenied?denied:response;}};
 win.top=win;
 class XHR{open(){}send(){}}
 const location={hostname:'burgerkingrus.ru',href:'https://burgerkingrus.ru/'};
 new Function('window','location','URL','Request','XMLHttpRequest',source)(win,location,URL,Request,XHR);
 const endpoint='https://orderapp.burgerkingrus.ru/gateway/menu-composition/api/v7/menu/group';
 const init={method:'POST',headers:{Authorization:'do-not-copy'},body:JSON.stringify({params:{restaurant_id:296,type:'stay',secret:'private'}})};
 const res=await win.fetch(endpoint,init);
 await win.fetch('https://orderapp.burgerkingrus.ru/gateway/cart-composition/api/v8/cart',init);
 await win.fetch('https://evil.example/gateway/menu-composition/api/v7/menu',init);
 await win.fetch(endpoint,{...init,testDenied:true});
 await win.fetch(endpoint,{...init,body:JSON.stringify({params:{restaurant_id:296,type:'delivery'}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(res,response);
 assert.equal(calls.length,5);assert.equal(messages.length,1);
 const captured=messages[0];
 assert.equal(captured.request.url,endpoint);
 assert.equal(JSON.parse(captured.request.postData.text).params.restaurant_id,296);
 assert.equal(JSON.stringify(captured).includes('do-not-copy'),false);
 assert.equal(JSON.stringify(captured).includes('private'),false);
 assert.equal(JSON.parse(captured.chunk).result.group.dishes[0].main_info.id,123);
 console.log('OK: browser capture observes only successful public menu calls and never copies authorization');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
