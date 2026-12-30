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
ctx.sheet_=name=>({getRange:(row,col,n,width)=>({setValues(values){
  assert.equal(col,1);assert.equal(n,values.length);
  const data=(db.get(name)||[]).slice();
  values.forEach((v,i)=>{assert.equal(v.length,width);data[row-2+i]=v;});db.set(name,data);
}})});
ctx.replace_=(name,remove,rows)=>db.set(name,[...(db.get(name)||[]).filter(r=>!remove(r)),...rows]);
ctx.ensureSheet_=ctx.tournSheet_=()=>{};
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

// 実際の在庫設定、受取・締めAPI、POP、卓上注文を一度の承認でそろえる。
const later='2027-02-11',staff=String(crypto.randomInt(100000,1000000)),stockRow=(id,d,name,qty,recv)=>[id,'大会'+id,d,1,name,qty,'西店',recv,'','配達','','','請求書',''];
db.get(sh.TOURN).push(['c','大会c',staff,'有効','','停止','','qr-c']);
const elsewhere=stockRow('b',day,'別大会',99,'10:00');
db.get(sh.STOCK).push(stockRow('c',day,'お茶',1,'10:00'),elsewhere,stockRow('c',day,'手入力品',3,'12:00'));
const draftLines=[{...line,name:'お茶',store:'西店',source:'お茶',stock:'12'},
  {...line,name:'お茶',store:'西店',recv:'18:00',stock:'7'}, {...line,name:'パン',store:'東店',date:later,stock:'4'}];
const callC=(action,args={})=>manage(action,{event:'c',...args});
const approveC=(lines,revision,request=crypto.randomUUID())=>callC('approveMealPlan',{draft:{lines},revision,request});
const stockC=()=>db.get(sh.STOCK).filter(r=>r[0]==='c');
const tableConfig=JSON.stringify(db.get(sh.TABLE)),settings=JSON.stringify(db.get(sh.TOURN));
const before=callC('mealContext');
callC('saveMealPlan',{revision:0,request:crypto.randomUUID(),draft:{lines:draftLines}});
assert.deepEqual(stockC().map(r=>r[5]),[1,3]);
const receipt=approveC(draftLines,1);
assert.equal(receipt.approved,true);assert.equal(stockC().length,4);assert.ok(db.get(sh.STOCK).includes(elsewhere));
const first=stockC().find(r=>r[4]==='お茶');assert.equal(first[5],12);assert.equal(first[9],'配達');assert.equal(first[12],'請求書');
assert.deepEqual(stockC().filter(r=>r[7]==='18:00').map(r=>r[5]),[7]);
for(const state of [request('getPopState','c',day),request('getOrderMenu','c','qr-c')]){
  assert.equal(state.info['お茶'].planQty,19);assert.equal(state.info['お茶'].price,2);
}
assert.equal(request('getOrderMenu','c','qr-c').open,false);assert.equal(request('getPopImages',['お茶'],'c')['お茶'],photo);
assert.equal(JSON.stringify(db.get(sh.TABLE)),tableConfig);assert.equal(JSON.stringify(db.get(sh.TOURN)),settings);
assert.equal(request('getDayState','c',staff,day).items.find(r=>r.name==='お茶').stock,12);
assert.ok(request('markReceived','c',staff,day,'西店','10:00','テスト',true).received['西店|10:00']);
request('submitClose','c',staff,day,[{item:'お茶',remain:3}],'テスト');
assert.deepEqual(Array.from(db.get(sh.CLOSE).find(r=>r[0]==='c')).slice(3,7),['お茶',12,3,9]);
assert.throws(()=>request('adminSave',pin,before),/最新の在庫/);
const savedHistory=JSON.stringify(db.get(sh.CLOSE)),dedup=crypto.randomUUID();
const revised=[{...draftLines[0],stock:'21'},{...draftLines[1],recv:'21:00',stock:'6'}];
approveC(revised,2,dedup);approveC(revised,2,dedup);
assert.equal(stockC().length,3);assert.ok(stockC().some(r=>r[4]==='手入力品'));
assert.ok(stockC().every(r=>r[7]!=='18:00'&&r[2]!==later));
assert.equal(request('getPopState','c',day).info['お茶'].planQty,27);
assert.equal(JSON.stringify(db.get(sh.CLOSE)),savedHistory);
const append=ctx.append_;ctx.append_=(name,rows)=>{if(name===sh.STOCK)throw Error('模擬書込中断');return append(name,rows);};
const next=[{...revised[0],stock:'30'},revised[1],{...draftLines[2]}],retry=crypto.randomUUID();
assert.throws(()=>approveC(next,3,retry),/模擬書込中断/);
assert.ok(JSON.parse(props.get('MEAL_PLAN_c')).pendingStock);
assert.equal(request('getDayState','c',staff,day).items.find(r=>r.name==='お茶').stock,30);
assert.equal(request('getPopState','c',later).info['パン'].planQty,4);
ctx.append_=append;
assert.equal(approveC(next,3,retry).revision,4);assert.equal(stockC().length,4);assert.ok(!JSON.parse(props.get('MEAL_PLAN_c')).pendingStock);
assert.equal(JSON.stringify(db.get(sh.TOURN)),settings);assert.deepEqual(db.get(sh.STOCK).find(r=>r[0]==='b'),elsewhere);
// 旧承認版は、未承認の下書きがあっても最後の承認内容だけを在庫に引き継ぐ。
const legacyMenu=ctx.portalMealPut_('b','menu',{version:'legacy',lines:[{...draftLines[0],stock:8}],products:[{name:'お茶',price:2,img:photo}]});
props.set('MEAL_PLAN_b',JSON.stringify({menu:legacyMenu,revision:2,approved:false,approvedAt:1}));
vm.runInContext("portalMenuMemo_.delete('b')",ctx);
const legacy=manage('mealContext',{event:'b'});
assert.equal(legacy.stockVersion,'legacy');assert.equal(db.get(sh.STOCK).filter(r=>r[0]==='b'&&r[5]===8).length,1);
assert.equal(manage('mealPlan',{event:'b'}).approved,false);
console.log('PASS: 在庫シート・受取・日次締め、3画面の再承認、旧版移行、途中再開、他大会・手入力・履歴の保持');

// 承認取消、再承認、旧サイトでチェックを入れた場合を、実際の入口から確認する。
const cancel=(event,revision,id=crypto.randomUUID(),opts={})=>manage('withdrawMealPlan',{event,revision,request:id,...opts});
const originalLogs=JSON.stringify([db.get(sh.ORDER),db.get(sh.RECV),db.get(sh.CLOSE)]);
const draftC=callC('mealPlan').draft,stockPrior=callC('mealPlan').revision;
assert.throws(()=>cancel('c',stockPrior-1),/更新/);
assert.throws(()=>cancel('c',stockPrior,crypto.randomUUID(),{pin:''}),/PIN/);
const cancelId=crypto.randomUUID(),currentHand=stockC().find(r=>r[4]==='手入力品');currentHand[5]=5;
const cancelled=cancel('c',stockPrior,cancelId);assert.equal(cancelled.approved,false);assert.ok(cancelled.approvedAt);
assert.equal(cancel('c',stockPrior,cancelId).revision,cancelled.revision);
assert.deepEqual(callC('mealPlan').draft,draftC);assert.equal(stockC().find(r=>r[4]==='手入力品')[5],5);
for(const s of [request('getPopState','c',day),request('getOrderMenu','c','qr-c')])assert.equal(s.info['お茶'].planQty,27);
assert.ok(stockC().every(r=>r[2]!==later));assert.ok(stockC().some(r=>r[5]===21));
assert.throws(()=>cancel('c',cancelled.revision),/承認済み/);
approveC(next,cancelled.revision);assert.equal(request('getPopState','c',later).info['パン'].planQty,4);
assert.equal(JSON.stringify([db.get(sh.ORDER),db.get(sh.RECV),db.get(sh.CLOSE)]),originalLogs);
// 初回承認前の実在庫と未公開状態を復旧し、編集中の古い在庫画面からの上書きを拒む。
db.get(sh.TOURN).push(['d','大会d',staff,'有効','','受付中','','qr-d']);
ctx.append_(sh.STOCK,[stockRow('d',day,'お茶',2,'10:00')]);
const approveD=manage('approveMealPlan',{event:'d',draft:{lines:draftLines},revision:0,request:crypto.randomUUID()});
const staleD=manage('mealContext',{event:'d'}),replay=crypto.randomUUID();
const flush=ctx.SpreadsheetApp.flush;ctx.SpreadsheetApp.flush=()=>{throw Error('模擬中断');};
assert.throws(()=>cancel('d',approveD.revision,replay),/模擬中断/);ctx.SpreadsheetApp.flush=flush;
const cleanD=cancel('d',approveD.revision,replay);assert.equal(cleanD.approvedAt,0);
assert.deepEqual(db.get(sh.STOCK).filter(r=>r[0]==='d').map(r=>[r[4],r[5]]),[['お茶',2]]);
assert.throws(()=>request('adminSave',pin,staleD),/最新の在庫/);
assert.equal(request('getOrderMenu','d','qr-d').items.length,1);assert.equal(request('getPopState','d',later).items.length,0);
assert.deepEqual(request('getPopImages',['お茶'],'d'),{});
assert.equal(manage('mealPlan',{event:'d'}).approved,false);
const oldD=manage('approveMealPlan',{event:'d',draft:{lines:draftLines},revision:cleanD.revision,request:crypto.randomUUID()});
const linkedMeta=JSON.parse(props.get('MEAL_PLAN_d'));delete linkedMeta.approvalUndo;props.set('MEAL_PLAN_d',JSON.stringify(linkedMeta));
const protectedInventory=JSON.stringify(db.get(sh.STOCK).filter(r=>r[0]==='d'));
assert.ok(manage('mealPlan',{event:'d'}).legacyWithdrawal);assert.ok(cancel('d',oldD.revision).stockPreserved);
assert.equal(JSON.stringify(db.get(sh.STOCK).filter(r=>r[0]==='d')),protectedInventory);
assert.equal(request('getOrderMenu','d','qr-d').items.length,0);assert.equal(request('getPopState','d',day).items.length,0);
assert.equal(request('adminPopList',pin,'d').length,0);
assert.throws(()=>request('placeOrder','d','qr-d','1',1,[{name:'お茶',qty:1}],crypto.randomUUID()));
const bmeta=JSON.parse(props.get('MEAL_PLAN_b'));bmeta.approved=true;props.set('MEAL_PLAN_b',JSON.stringify(bmeta));
cancel('b',bmeta.revision);assert.deepEqual(db.get(sh.STOCK).filter(r=>r[0]==='b').map(r=>Array.from(r)),[elsewhere]);
console.log('PASS: 承認取消・下書き保持・取消前後の注文制御・再承認・記録保護・旧版互換・再送');
