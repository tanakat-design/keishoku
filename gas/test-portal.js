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
const store={teams:new Map(),members:new Map(),tasks:new Map(),devices:new Map()},files=new Map(),deliveries=[];
const adminKey=crypto.randomUUID();let now=Date.now(),failWrite=false;
const copy=x=>JSON.parse(JSON.stringify(x));
const ctx={Date:class extends Date{static now(){return now}},console,withLock_:fn=>fn(),SpreadsheetApp:{flush(){}},
  admin_:pin=>{if(pin!==adminKey)throw Error('認証が必要です');},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test-folder'})},
  Utilities:{getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,v)=>crypto.createHash(alg).update(v).digest(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),base64Decode:v=>Buffer.from(v,'base64'),base64Encode:b=>Buffer.from(b).toString('base64'),newBlob:(b,m,n)=>({b,m,n})},
  DriveApp:{getFolderById:()=>({getFilesByName:n=>({hasNext:()=>files.has(n),next:()=>files.get(n)}),createFile:blob=>{const f={getId:()=>blob.n,getBlob:()=>({getBytes:()=>blob.b})};files.set(blob.n,f);return f;}}),getFileById:n=>files.get(n)},
  vapidKeys_:()=>({}),vapidAuth_:()=> 'mock',UrlFetchApp:{fetchAll:req=>{deliveries.push(...req.map(r=>r.url));return req.map(()=>({getResponseCode:()=>201}));}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'Portal.gs'),'utf8'),ctx);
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
