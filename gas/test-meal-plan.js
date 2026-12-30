// node gas/test-meal-plan.js — 実際のAPI入口から、外部に接続せずに確認する。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const db=new Map(),props=new Map(),files=new Map(),day='2027-02-10',pin=crypto.randomUUID();
const ctx=vm.createContext({console,Date,SpreadsheetApp:{flush(){}},ContentService:{MimeType:{JSON:'json'},createTextOutput(body){return {setMimeType(){return JSON.parse(body);}};}},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
  Utilities:{getUuid:crypto.randomUUID,formatDate:(d,t,f)=>f==='yyyy-MM-dd'?day:f==='HH:mm'?'12:00':day+' 12:00'}});
for(const f of ['Code.gs','Portal.gs'])vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx);
const sh=vm.runInContext('SH',ctx);
ctx.admin_=p=>{if(p!==pin)throw Error('管理者PIN');};ctx.withLock_=f=>f();
ctx.rows_=ctx.rowsSoft_=name=>db.get(name)||[];
ctx.portalMealFile_=id=>id?JSON.parse(files.get(id)):null;
ctx.portalMealPut_=(_id,_kind,payload)=>{const k=crypto.randomUUID();files.set(k,JSON.stringify(payload));return k;};
ctx.bizDate_=()=>day;ctx.popMaster_=()=>Object.create(null);ctx.popPrices_=()=>Object.create(null);
ctx.limitCheck_=ctx.notifyPush_=ctx.webPush_=()=>{};ctx.newOrderId_=crypto.randomUUID;
ctx.append_=(name,rows)=>db.set(name,[...(db.get(name)||[]),...rows]);
db.set(sh.TOURN,['a','b'].map(id=>[id,'大会'+id,'','有効','','受付中','','qr-'+id]));
db.set(sh.TABLE,['a','b'].map(id=>[id,'1',3,'','有効','','']));
function request(fn,...args){const r=ctx.doPost({postData:{contents:JSON.stringify({fn,args})}});if(!r.ok)throw Error(r.error);return r.result;}
const manage=(action,x={})=>request('portal',{event:'a',pin,action,...x});
const photo='data:image/png;base64,AA==';
const line={name:'品目A',date:day,recv:'10:00',store:'店舗',stock:'20',price:'2',cost:'300',img:photo,exp:'',source:''};
const save=(action,revision,lines,id=crypto.randomUUID())=>manage(action,{revision,request:id,draft:{lines}});
assert.throws(()=>manage('mealPlan',{pin:''}));assert.throws(()=>manage('mealPlan',{event:'missing'}));
const ticket=crypto.randomUUID();
assert.equal(save('saveMealPlan',0,[line],ticket).revision,1);assert.equal(save('saveMealPlan',0,[line],ticket).revision,1);
assert.deepEqual(manage('mealPlan').draft.lines[0],{...line});
assert.equal(request('getPopState','a',day).items.length,0);
assert.throws(()=>save('approveMealPlan',0,[line]));assert.throws(()=>save('approveMealPlan',1,[{...line,price:''}]));
const approved=save('approveMealPlan',1,[line,{...line,recv:'23:00',stock:'4'}]);assert.equal(approved.approved,true);
for(const state of [request('getPopState','a',day),request('getOrderMenu','a','qr-a')]){
  assert.equal(state.info['品目A'].price,2);assert.equal(state.info['品目A'].planQty,24);assert.equal(state.items.length,2);
  assert.ok(!JSON.stringify(state).includes('300'));assert.equal(state.items[1].recv,'23:00');
}
assert.equal(request('getPopImages',['品目A'],'a')['品目A'],photo);
assert.deepEqual(request('getPopImages',['品目A'],'b'),{});assert.equal(request('getOrderMenu','b','qr-b').items.length,0);
assert.equal(request('adminPopList',pin,'a')[0].img,photo);
const eventView=manage('mealContext');assert.equal(eventView.id,'a');assert.equal(eventView.publishedItems[0].qty,24);
assert.equal(eventView.days[0].items.length,2);
assert.equal(manage('mealContext',{event:'b'}).publishedItems,undefined);
assert.equal(request('placeOrder','a','qr-a','1',1,[{name:'品目A',qty:1}],crypto.randomUUID()).lines[0].ticket,'2');
assert.throws(()=>request('placeOrder','b','qr-b','1',1,[{name:'品目A',qty:1}],crypto.randomUUID()));
const oldMeta=props.get('MEAL_PLAN_a'),fail=ctx.portalMealPut_;
ctx.portalMealPut_=(e,k,d)=>{if(k==='menu')throw Error('保存失敗');return fail(e,k,d);};
assert.throws(()=>save('approveMealPlan',2,[{...line,price:'3'}]));assert.equal(props.get('MEAL_PLAN_a'),oldMeta);
ctx.portalMealPut_=fail;
assert.equal(save('saveMealPlan',2,[{...line,price:'3'}]).approved,false);
assert.equal(request('getPopState','a',day).info['品目A'].price,2);
request('adminPopSave',pin,'品目A','4',null,'a');assert.equal(request('getOrderMenu','a','qr-a').info['品目A'].price,4);
assert.equal(request('getPopImages',['品目A'],'a')['品目A'],photo);
assert.throws(()=>save('approveMealPlan',3,[line]));assert.equal(request('getPopState','a','2027-02-11').items.length,0);
assert.equal(request('getOrderMenu','a','qr-a').tables[0].seats,3);
const last=manage('mealPlan');save('approveMealPlan',last.revision,[{...line,stock:'0'}]);
assert.equal(request('getPopState','a',day).items[0].sold,true);
assert.throws(()=>request('placeOrder','a','qr-a','1',1,[{name:'品目A',qty:1}],crypto.randomUUID()));
console.log('PASS: 下書き・承認・再送・同時編集・失敗時の整合、大会別の公開メニュー・画像・注文実受付');
