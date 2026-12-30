// node gas/test-portal.js （本番のGAS・Drive・通知サービスには接続しない）
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
// 接続はGASファイルの読み込み順に依存しないこと。公開用のdoPostからも確認する。
for (const order of [['Code.gs', 'Portal.gs'], ['Portal.gs', 'Code.gs']]) {
  const context = vm.createContext({
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) { return { setMimeType() { return JSON.parse(text); } }; }
    }
  });
  for (const file of order) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context, { filename: file });
  }
  assert.equal(vm.runInContext('API.portal === portalApi_', context), true, order.join(' → '));
  const result = context.doPost({ postData: { contents: JSON.stringify({ fn: 'portal', args: [] }) } });
  assert.equal(result.error, '操作を指定してください。');
}
const store={events:new Map(),teams:new Map(),members:new Map(),tasks:new Map(),devices:new Map()},files=new Map(),deliveries=[];
const adminKey=crypto.randomUUID();let now=Date.now(),failWrite=false;
const copy=x=>JSON.parse(JSON.stringify(x));
const ctx={getTournaments:()=>({list:[{id:'T-example',name:'在庫登録済みイベント'}]}),Date:class extends Date{static now(){return now}},console,withLock_:fn=>fn(),SpreadsheetApp:{flush(){}},
  admin_:pin=>{if(pin!==adminKey)throw Error('認証が必要です');},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test-folder'})},
  Utilities:{getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,v)=>crypto.createHash(alg).update(v).digest(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),base64Decode:v=>Buffer.from(v,'base64'),base64Encode:b=>Buffer.from(b).toString('base64'),newBlob:(b,m,n)=>({b,m,n})},
  DriveApp:{getFolderById:()=>({getFilesByName:n=>({hasNext:()=>files.has(n),next:()=>files.get(n)}),createFile:blob=>{const f={getId:()=>blob.n,getBlob:()=>({getBytes:()=>blob.b})};files.set(blob.n,f);return f;}}),getFileById:n=>files.get(n)},
  vapidKeys_:()=>({}),vapidAuth_:()=> 'mock',UrlFetchApp:{fetchAll:req=>{deliveries.push(...req.map(r=>r.url));return req.map(()=>({getResponseCode:()=>201}));}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'Portal.gs'),'utf8'),ctx);
// ポータルの在庫イベントは最終開催日の翌朝7:00 JSTまで。
ctx.SH={STOCK:'在庫設定'};ctx.str_=String;ctx.ds_=String;
ctx.sheet_=()=>({getLastRow:()=>4,getRange:()=>({getValues:()=>[
  ['A','','2026-12-30'],['A','','2026-12-31'],['B','','2027-01-01']
]})});
assert.equal(ctx.portalInventoryEnds_().get('A'),Date.parse('2027-01-01T07:00:00+09:00'));
assert.equal(ctx.portalInventoryEnds_().get('B'),Date.parse('2027-01-02T07:00:00+09:00'));
ctx.portalInventoryEnds_=()=>new Map();
ctx.portalRows_=table=>Array.from(store[table].values(),copy);
ctx.portalSave_=(table,o)=>{if(failWrite&&table==='tasks'&&o.done){failWrite=false;throw Error('書き込み再試行');}store[table].set(o.id,copy(o));};
const api=(action,fields={})=>ctx.portalApi_({action,...fields}),manage=(action,fields)=>api(action,{...fields,pin:adminKey});
const team=name=>manage('addTeam',{name}).state.teams.at(-1).id;
const food=team('軽食'),other=team('別サービス');
const add=(name,t)=>{const res=manage('member',{name,teams:[t]});return {id:res.state.members.at(-1).id,key:res.code};};
const a=add('担当',food),b=add('同チーム',food),c=add('別チーム',other);
const subscribe=m=>{const endpoint='https://fcm.googleapis.com/fcm/send/'+m.id, deviceKey=crypto.randomUUID();const r=api('subscribe',{key:m.key,endpoint,deviceKey});return {deviceId:r.id,deviceKey,endpoint};};
const da=subscribe(a),db=subscribe(b),dc=subscribe(c);
const task=crypto.randomUUID(),due=now+60000;
const form={request:task,team:food,assignee:a.id,title:'受取確認',due};manage('addTask',form);manage('addTask',form);assert.equal(store.tasks.size,1);
const inbox=d=>api('inbox',d),ack=(d,events)=>api('ack',{...d,ids:events.map(e=>e.id)});
ctx.portalTick_();assert.equal(deliveries.length,0);now=due;ctx.portalTick_();
assert.deepEqual(deliveries,[da.endpoint]);assert.equal(inbox(da)[0].id,task+':due');assert.equal(inbox(db).length,0);ack(da,inbox(da));assert.equal(inbox(da).length,0);
assert.throws(()=>api('start',{key:b.key,task}));assert.throws(()=>api('camera',{key:a.key,task}));
now+=1000;api('start',{key:a.key,task});api('start',{key:a.key,task});assert.equal(inbox(da).length,1);assert.equal(inbox(db)[0].id,task+':start');assert.equal(inbox(dc).length,0);
ack(da,inbox(da));ack(db,inbox(db));
const ticket=api('camera',{key:a.key,task}).ticket;
assert.throws(()=>api('finish',{key:a.key,task,ticket,photo:''}));assert.throws(()=>api('finish',{key:a.key,task,ticket,photo:'data:image/jpeg;base64,'+Buffer.alloc(100).toString('base64')}));
now+=301000;assert.throws(()=>api('finish',{key:a.key,task,ticket,photo:''}));const next=api('camera',{key:a.key,task}).ticket;
const photo='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKgA/9k=';
assert.throws(()=>api('finish',{key:a.key,task,ticket,photo}));assert.throws(()=>api('finish',{key:c.key,task,ticket:next,photo}));
failWrite=true;assert.throws(()=>api('finish',{key:a.key,task,ticket:next,photo}));assert.equal(files.size,1);assert.equal(store.tasks.get(task).done,0);
api('finish',{key:a.key,task,ticket:next,photo});api('finish',{key:a.key,task,ticket:next,photo});assert.equal(files.size,1);
assert.equal(inbox(da)[0].id,task+':done');assert.equal(inbox(db)[0].id,task+':done');assert.equal(inbox(dc).length,0);
assert.equal(api('photo',{key:b.key,task}),photo);assert.throws(()=>api('photo',{key:c.key,task}));assert.equal(api('state',{key:c.key}).tasks.length,0);
assert.throws(()=>api('inbox',{...db,deviceKey:'invalid'}));manage('member',{id:b.id,name:'同チーム',teams:[food],reissue:true});assert.throws(()=>inbox(db));assert.throws(()=>api('state',{key:b.key}));
assert.ok(!deliveries.includes(dc.endpoint));console.log('PASS: 時刻・担当者・チーム別配信、開始、撮影必須、有効期限、再送、写真閲覧、コード再発行');

// 同じサービス名・同じ表示名でも、イベントをまたいで認証・閲覧・配信しない。
const request=crypto.randomUUID();
const first=manage('createEvent',{endAt:now+86400000,name:'テストイベントA',request});
const second=manage('createEvent',{endAt:now+86400000,name:'テストイベントB',request:crypto.randomUUID()});
assert.equal(manage('createEvent',{endAt:now+86400000,name:first.name,request}).id,first.id);
assert.throws(()=>api('createEvent',{name:'権限なし',request:crypto.randomUUID()}));
assert.throws(()=>manage('createEvent',{endAt:now+86400000,name:first.name,request:crypto.randomUUID()}));
assert.throws(()=>api('listEvents'));assert.throws(()=>api('adminEvents'));
const publicEvents=manage('adminEvents');
assert.ok(publicEvents.some(e=>e.id==='T-example')&&publicEvents.some(e=>e.id==='osaka-existing'));
assert.ok(publicEvents.every(e=>e.code.length===12&&!e.ended));
const foodFor=e=>manage('adminState',{event:e.id}).teams.find(t=>t.food).id;
const foodA=foodFor(first),foodB=foodFor(second);
const enroll=(e,team)=>manage('member',{event:e.id,name:'スタッフ',teams:[team]});
const alice=enroll(first,foodA),bob=enroll(second,foodB);
assert.throws(()=>enroll(second,foodA));
assert.throws(()=>api('state',{event:second.id,key:alice.code}));
assert.throws(()=>api('state',{key:alice.code}));
assert.equal(api('state',{event:'osaka-existing',key:a.key}).me.id,a.id);
assert.equal(manage('adminState',{event:first.id}).members.length,1);
const taskA=crypto.randomUUID();
manage('addTask',{event:first.id,team:foodA,assignee:alice.state.members[0].id,title:'Aの受付',request:taskA,due:now+60000});
assert.equal(api('state',{event:second.id,key:bob.code}).tasks.length,0);
assert.throws(()=>api('start',{event:second.id,key:bob.code,task:taskA}));
assert.throws(()=>api('photo',{event:second.id,key:bob.code,task:task}));
const endpoint='https://fcm.googleapis.com/fcm/send/multi-event';
function registerFor(e,code){const deviceKey=crypto.randomUUID();const result=api('subscribe',{event:e.id,key:code,endpoint,deviceKey});return {deviceId:result.id,deviceKey};}
const deviceA=registerFor(first,alice.code),deviceB=registerFor(second,bob.code);
assert.notEqual(deviceA.deviceId,deviceB.deviceId);
now+=60000;
assert.equal(inbox(deviceA)[0].event,first.id);
assert.equal(inbox(deviceB).length,0);
api('unsubscribe',{event:second.id,key:bob.code,endpoint,deviceKey:deviceB.deviceKey});
assert.equal(inbox(deviceA)[0].task,taskA);
console.log('PASS: イベント一覧・作成・二重送信・個別認証・権限分離・同一端末の複数イベント通知・既存データ互換');

const allowed=code=>Array.from(api('memberEvents',{key:code}).events,e=>e.id);
assert.throws(()=>api('memberEvents',{key:'not-a-member'}));
assert.deepEqual(allowed(alice.code),[first.id]);
assert.deepEqual(allowed(bob.code),[second.id]);
assert.deepEqual(allowed(a.key),['osaka-existing']);
const account=alice.state.members[0].id;
const grant=manage('member',{event:second.id,accountId:account,teams:[foodB]});
assert.equal(grant.code,'');
assert.deepEqual(allowed(alice.code),[first.id,second.id]);
const linked=api('state',{event:second.id,key:alice.code}).me.id;
assert.notEqual(linked,account);
assert.deepEqual(allowed(bob.code),[second.id]);
assert.throws(()=>manage('member',{event:second.id,accountId:account,teams:[foodB]}));
assert.throws(()=>api('member',{event:second.id,accountId:account,teams:[foodB]}));
assert.throws(()=>api('state',{event:'T-example',key:alice.code}));
const linkedDevice=registerFor(second,alice.code);
const replacement=manage('member',{event:second.id,id:linked,name:'スタッフ',teams:[foodB],reissue:true}).code;
assert.throws(()=>api('memberEvents',{key:alice.code}));
assert.deepEqual(allowed(replacement),[first.id,second.id]);
assert.throws(()=>inbox(linkedDevice));assert.throws(()=>inbox(deviceA));
console.log('PASS: 管理者専用のイベント管理、ログイン後の参加イベント選択、同名の別人・既存コード・全イベントの再発行');

const setup=manage('adminEvents'),existing=setup.find(e=>e.id==='T-example');
assert.equal(manage('adminEvents').find(e=>e.id===existing.id).code,existing.code);
assert.equal(new Set(setup.map(e=>e.code)).size,setup.length);
const entry=api('eventEntry',{code:existing.code.toLowerCase().match(/.{4}/g).join('-')});
assert.equal(entry.event.id,existing.id);
assert.ok(!JSON.stringify(entry).includes(existing.code));
const profile={code:existing.code,key:crypto.randomBytes(32).toString('hex'),name:'テスト担当',team:entry.teams[0].id};
const me=api('joinEvent',profile).events[0].memberId;
assert.equal(api('joinEvent',profile).events[0].memberId,me);
const another=api('joinEvent',{...profile,key:crypto.randomBytes(32).toString('hex')}).events[0].memberId;
assert.notEqual(me,another);
assert.throws(()=>api('joinEvent',{...profile,team:foodA}));
assert.throws(()=>api('state',{event:first.id,key:profile.key}));
assert.throws(()=>api('eventEntry',{code:profile.key}));
assert.throws(()=>api('setEnd',{event:existing.id,endAt:now+1000}));
const dev=registerFor(existing,profile.key);
manage('addTask',{event:existing.id,team:profile.team,assignee:me,title:'テスト',request:crypto.randomUUID(),due:now+1000});
manage('setEnd',{event:existing.id,endAt:now+1000});now+=1000;
assert.throws(()=>api('eventEntry',{code:existing.code}));
assert.throws(()=>api('joinEvent',profile));
assert.throws(()=>api('state',{event:existing.id,key:profile.key}));
assert.deepEqual(allowed(profile.key),[]);
assert.equal(inbox(dev).length,0);
assert.equal(manage('adminEvents').find(e=>e.id===existing.id).ended,true);
assert.throws(()=>manage('createEvent',{name:'日時なし',request:crypto.randomUUID()}));
console.log('PASS: イベントコード自動発行・既存イベント・本人登録・同名分離・終了時刻ちょうどの非表示と配信停止');

ctx.portalSheet_=()=>({getLastRow:()=>3,getRange:()=>({createTextFinder:()=>({matchEntireCell:()=>({findNext:()=>({getRow:()=>3})})})}),getSheetId:()=>1,getParent:()=>({getUrl:()=>'mock-private-sheet'})});
ctx.prepareOsakaNotificationTrial();ctx.prepareOsakaNotificationTrial();
const trial=manage('adminEvents').find(e=>e.name==='通知テスト（大阪）');
const trialEntry=api('eventEntry',{code:trial.code});
assert.equal(trialEntry.teams.length,1);
const tester={code:trial.code,key:crypto.randomBytes(32).toString('hex'),name:'試験',team:trialEntry.teams[0].id};
const testerId=api('joinEvent',tester).events[0].memberId;
const trialFields={event:trial.id,key:tester.key};
assert.equal(api('state',trialFields).tasks.length,1);
assert.equal(api('state',trialFields).tasks[0].due,0);
assert.throws(()=>api('scheduleTrial',{...trialFields,...dev}));
const testDevice=registerFor(trial,tester.key), scheduled=api('scheduleTrial',{...trialFields,...testDevice});
assert.equal(scheduled.due,now+120000);
assert.equal(api('scheduleTrial',{...trialFields,...testDevice}).task,scheduled.task);
assert.equal(api('state',trialFields).tasks[0].assignee,testerId);
now+=119999;assert.equal(inbox(testDevice).length,0);now++;
assert.equal(inbox(testDevice)[0].task,scheduled.task);
assert.equal(inbox(dev).length,0);ack(testDevice,inbox(testDevice));
api('start',{...trialFields,task:scheduled.task});
assert.equal(inbox(testDevice)[0].id,scheduled.task+':start');
console.log('PASS: テストイベントとタスクの準備、本人端末だけの2分後予約、二重予約防止、他イベントへの配信なし');

// 管理者は正しいイベントの完了済みタスクだけ写真を閲覧できる。
assert.equal(manage('adminState',{}).reports[0].id,task);
assert.equal(manage('adminPhoto',{task}),photo);
assert.throws(()=>api('adminReports',{event:trial.id,key:tester.key}));
assert.throws(()=>api('adminPhoto',{task,key:a.key}));
assert.throws(()=>manage('adminPhoto',{event:trial.id,task}));
assert.throws(()=>manage('adminPhoto',{event:trial.id,task:scheduled.task}));
assert.equal(manage('adminReports',{event:trial.id}).length,0);
const practice={...tester,key:crypto.randomBytes(32).toString('hex'),name:'実行担当'};
api('joinEvent',practice);
const fields={event:trial.id,key:practice.key};
const exercise=api('openTrialTask',fields);
assert.equal(exercise.due,now);
assert.equal(api('openTrialTask',fields).task,exercise.task);
assert.notEqual(exercise.task,scheduled.task);
assert.throws(()=>api('openTrialTask',{event:'osaka-existing',key:a.key}));
api('start',{...fields,task:exercise.task});
const camera=api('camera',{...fields,task:exercise.task});
api('finish',{...fields,task:exercise.task,ticket:camera.ticket,photo});
const reports=manage('adminReports',{event:trial.id});
assert.equal(reports.length,1);
assert.equal(reports[0].owner,practice.name);
assert.ok(reports[0].started&&reports[0].done&&reports[0].hasPhoto);
assert.ok(!('photo' in reports[0])&&!('proof' in reports[0]));
manage('setEnd',{event:trial.id,endAt:now});
assert.equal(manage('adminPhoto',{event:trial.id,task:exercise.task}),photo);
assert.equal(manage('adminState',{event:trial.id}).reports[0].id,exercise.task);
assert.throws(()=>api('photo',{...fields,task:exercise.task}));
console.log('PASS: 通知登録なしの実行テスト、本人の開始・撮影・完了、管理者の報告一覧と写真、終了後閲覧');

const schedule=manage('adminState',{event:trial.id}).tasks;
assert.ok(schedule.some(t=>t.id===scheduled.task&&!t.done&&t.due===scheduled.due));
assert.ok(schedule.some(t=>t.id===exercise.task&&t.done&&t.hasPhoto));
assert.ok(!schedule.some(t=>t.id===task));
assert.ok(schedule.every(t=>!('proof' in t)&&!('photo' in t)));
console.log('PASS: 管理者の日程一覧に予定・完了を表示、イベントの境界は翌朝7時');

// 日次締めの実績は、終了・非表示の大会も管理者だけが確認できる。
ctx.tournaments_=()=>[{id:'archived',active:false},{id:'other',active:true}];
ctx.SH={CLOSE:'close'};
ctx.str_=ctx.ds_=ctx.rhm_=v=>String(v??'');
ctx.rows_=table=>{
  assert.equal(table,'close');
  return [['archived','','2027-02-10','テスト品目',4,0,4,'06:30','private','timestamp'],
    ['archived','','2027-02-11','未集計','','','',null],
    ['other','','2027-02-10','別大会',2,0,2,'']];
};
assert.throws(()=>api('mealResults',{event:'archived'}));
assert.throws(()=>manage('mealResults',{event:'missing'}));
assert.deepEqual(copy(manage('mealResults',{event:'archived'})),[
  {date:'2027-02-10',name:'テスト品目',stock:4,expired:0,consumed:4,soldOut:'06:30'},
  {date:'2027-02-11',name:'未集計',stock:null,expired:null,consumed:null,soldOut:''}
]);
console.log('PASS: 過去実績の管理者認証、大会別抽出、非表示大会、未記録とゼロの区別');
