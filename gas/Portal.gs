// 大阪サービスポータル。既存の軽食シートとは別の非公開ブックを利用する。
const PORTAL_TABLES = ['teams','members','tasks','devices','events'];
const PORTAL_LEGACY_EVENT = 'osaka-existing';
const PORTAL_DAY = 86400000;
function portalLock_(fn){
  return withLock_(function(){try{return fn();}finally{SpreadsheetApp.flush();}});
}
function setupOsakaPortal() {
  if (ScriptApp.getScriptId() !== '18bldE18xsyoErj76LxhIf60b5j7__kzLQ7pO2_AS4N_swxRCe5uY5pNQ') {
    throw new Error('大阪の軽食在庫管理アプリのプロジェクトで実行してください。');
  }
  if (API.portal !== portalApi_) throw new Error('コード.gs にポータルの接続行を追加してから実行してください。');
  setupPortal_();
  console.log('大阪ポータルの初期設定が完了しました。');
}
function setupPortal_() {
  portalLock_(function () {
    const p = PropertiesService.getScriptProperties();
    let id = p.getProperty('PORTAL_BOOK');
    if (!id) { id = SpreadsheetApp.create('大阪サービスポータル 運用データ').getId(); p.setProperty('PORTAL_BOOK', id); }
    const book = SpreadsheetApp.openById(id);
    PORTAL_TABLES.forEach(function (name) {
      let sheet = book.getSheetByName(name);
      if (!sheet) sheet = book.insertSheet(name);
      if (!sheet.getLastRow()) sheet.appendRow(['ID', 'データ']);
    });
    if (!p.getProperty('PORTAL_PHOTOS')) p.setProperty('PORTAL_PHOTOS', DriveApp.createFolder('大阪サービスポータル 完了報告').getId());
    if (!portalRows_('teams').length) portalSave_('teams',{id:'osaka-food',name:'大阪軽食',food:true});
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction()==='portalTick_'; }))
      ScriptApp.newTrigger('portalTick_').timeBased().everyMinutes(1).create();
  });
}
function portalSheet_(table) {
  const id=PropertiesService.getScriptProperties().getProperty('PORTAL_BOOK');
  if (!id) throw Error('管理者によるポータルの初期設定が必要です。');
  return SpreadsheetApp.openById(id).getSheetByName(table);
}
function portalRows_(table) {
  const sh=portalSheet_(table);
  if (!sh && table==='events') return [];
  const count=sh.getLastRow()-1;
  return count>0 ? sh.getRange(2,2,count,1).getValues().map(function(r){return JSON.parse(r[0]);}) : [];
}
function portalSave_(table,obj) {
  let sh=portalSheet_(table);
  if (!sh && table==='events') {
    const book=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('PORTAL_BOOK'));
    sh=book.insertSheet('events');
  }
  if (table==='events' && !sh.getLastRow()) sh.appendRow(['ID','データ']);
  const n=sh.getLastRow()-1;
  const found=n>0 ? sh.getRange(2,1,n,1).createTextFinder(obj.id).matchEntireCell(true).findNext() : null;
  if (found) sh.getRange(found.getRow(),2).setValue(JSON.stringify(obj));
  else sh.appendRow([obj.id,JSON.stringify(obj)]);
}
function portalId_(){return Utilities.getUuid().replace(/-/g,'');}
function portalHash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8));}
function portalText_(s,max){s=String(s||'').trim();if(!s||s.length>max)throw Error('入力内容を確認してください。');return s;}
function portalOwn_(rows,id){const row=rows.find(function(r){return r.id===id;});if(!row)throw Error('対象が見つかりません。');return row;}
function portalEventOf_(row) { return row.event || PORTAL_LEGACY_EVENT; }
function portalInEvent_(table,event) {
  return portalRows_(table).filter(function(row){return portalEventOf_(row)===event;});
}
function portalTeams_(event) {
  const teams=portalInEvent_('teams',event);
  if(event!==PORTAL_LEGACY_EVENT) teams.unshift({id:'food-'+event,event:event,name:'大阪軽食',food:true});
  return teams;
}
// 全イベントの一覧は管理者、スタッフには参加が許可されたイベントだけを返す。
function portalCatalog_() {
  const list=getTournaments().list.map(function(e){return {id:e.id,name:e.name};});
  portalRows_('events').forEach(function(e){list.push({id:e.id,name:e.name});});
  if(portalInEvent_('members',PORTAL_LEGACY_EVENT).length ||
      portalInEvent_('teams',PORTAL_LEGACY_EVENT).some(function(g){return g.id!=='osaka-food';}) ||
      portalInEvent_('tasks',PORTAL_LEGACY_EVENT).length)
    list.push({id:PORTAL_LEGACY_EVENT,name:'既存のポータル'});
  return list;
}
function portalCreateEvent_(a) {
  admin_(a.pin);
  const name=portalText_(a.name,80),request=portalText_(a.request,64);
  if(!/^[a-zA-Z0-9-]{16,64}$/.test(request)) throw Error('イベントを登録し直してください。');
  const id='ev-'+request;
  return portalLock_(function(){
    const events=portalCatalog_(), prior=events.find(function(e){return e.id===id;});
    if(prior && prior.name===name) return prior;
    if(prior || events.some(function(e){return e.name===name;})) throw Error('同じ名前のイベントが登録されています。');
    const event={id:id,name:name};
    portalSave_('events',event);
    return event;
  });
}
function portalAccount_(key, members) {
  const hash=portalHash_(portalText_(key,100).replace(/[\s-]/g,'').toLowerCase());
  const account=members.find(function(m){return !m.account && m.key===hash;});
  if(!account)throw Error('参加コードを確認してください。');
  return account;
}
function portalMember_(key,event) {
  const members=portalRows_('members'),account=portalAccount_(key,members);
  const member=members.find(function(m){return (m.account||m.id)===account.id && portalEventOf_(m)===event;});
  if(!member)throw Error('このイベントには参加していません。');
  return Object.assign({},member,{generation:account.generation});
}
function portalMemberEvents_(key) {
  const members=portalRows_('members'),account=portalAccount_(key,members);
  const memberships=new Map(members.filter(function(m){return (m.account||m.id)===account.id;})
    .map(function(m){return [portalEventOf_(m),m.id];}));
  const events=portalCatalog_().filter(function(e){return memberships.has(e.id);})
    .map(function(e){return {id:e.id,name:e.name,memberId:memberships.get(e.id)};});
  return {name:account.name,events:events};
}
function portalAdminView_(event){
  const all=portalRows_('members'),members=all.filter(function(m){return portalEventOf_(m)===event;});
  const enrolled=new Set(members.map(function(m){return m.account||m.id;}));
  const events=new Map(portalCatalog_().map(function(e){return [e.id,e.name];}));
  return {teams:portalTeams_(event),members:members.map(function(m){return {id:m.id,name:m.name,teams:m.teams};}),
    availableAccounts:all.filter(function(m){return !m.account && !enrolled.has(m.id);})
      .map(function(m){return {id:m.id,name:m.name,origin:events.get(portalEventOf_(m))||'過去のイベント'};})};
}
function portalAdmin_(a) {
  admin_(a.pin);
  const event=a.event || PORTAL_LEGACY_EVENT;
  if(event!==PORTAL_LEGACY_EVENT) portalOwn_(portalCatalog_(),event);
  if(a.action==='adminState')return portalAdminView_(event);
  return portalLock_(function(){
    const teams=portalTeams_(event), members=portalInEvent_('members',event);
    if(a.action==='addTeam'){
      const name=portalText_(a.name,50);
      if(teams.some(function(g){return g.name===name;}))throw Error('同名のサービスがあります。');
      portalSave_('teams',{id:portalId_(),event:event,name:name,food:false});
    } else if(a.action==='member'){
      const ids=Array.isArray(a.teams)?Array.from(new Set(a.teams)):[];
      if(!ids.length)throw Error('所属サービスを選んでください。');ids.forEach(function(id){portalOwn_(teams,id);});
      const m=a.id?portalOwn_(members,a.id):{id:portalId_(),event:event};
      let account=m;
      if(a.accountId){
        if(a.id)throw Error('登録済みメンバーのアカウントは変更できません。');
        account=portalOwn_(portalRows_('members'),a.accountId);
        if(account.account || members.some(function(x){return (x.account||x.id)===account.id;}))
          throw Error('このメンバーはすでに登録されています。');
        m.account=account.id;
      }else if(m.account){
        account=portalOwn_(portalRows_('members'),m.account);
      }
      m.name=portalText_(a.name||account.name,50);m.teams=ids;
      let code='';
      if(!account.key||a.reissue===true){
        code=portalId_();account.key=portalHash_(code);account.generation=portalId_();
      }
      portalSave_('members',m);
      if(account.id!==m.id && code)portalSave_('members',account);
      return {state:portalAdminView_(event),code:code};
    } else if(a.action==='addTask'){
      const team=portalOwn_(teams,a.team), member=portalOwn_(members,a.assignee), due=Number(a.due);
      if(!member.teams.includes(team.id)||!Number.isSafeInteger(due)||due<=Date.now())throw Error('所属する担当者と未来の予定日時を指定してください。');
      const id=portalText_(a.request,64);
      if(!/^[a-zA-Z0-9-]{16,64}$/.test(id))throw Error('再度登録してください。');
      const existing=portalRows_('tasks').find(function(t){return t.id===id;});
      if(existing && portalEventOf_(existing)!==event) throw Error('登録し直してください。');
      if(!existing)portalSave_('tasks',{id:id,event:event,team:team.id,title:portalText_(a.title,100),due:due,assignee:member.id,owner:member.name,started:0,done:0});
    } else throw Error('不明な管理操作です。');
    return {state:portalAdminView_(event)};
  });
}
function portalState_(m){
  return {me:{id:m.id,name:m.name},teams:portalTeams_(portalEventOf_(m)).filter(function(g){return m.teams.includes(g.id);}),
    tasks:portalRows_('tasks').filter(function(t){return portalEventOf_(t)===portalEventOf_(m)&&m.teams.includes(t.team);}).map(function(t){
      return {id:t.id,team:t.team,title:t.title,due:t.due,assignee:t.assignee,owner:t.owner,started:t.started,done:t.done};
    })};
}
function portalJpeg_(data){
  const pre='data:image/jpeg;base64,';
  if(typeof data!=='string'||!data.startsWith(pre)||data.length>1500000)throw Error('カメラで撮り直してください。');
  const bytes=Utilities.base64Decode(data.slice(pre.length)), l=bytes.length;
  if(l<64||(bytes[0]&255)!==255||(bytes[1]&255)!==216||(bytes[2]&255)!==255||(bytes[l-2]&255)!==255||(bytes[l-1]&255)!==217)throw Error('撮影画像が正しくありません。');
  const word=function(p){return ((bytes[p]&255)<<8)+(bytes[p+1]&255);};
  let p=2,frame=false;
  while(p+4<l&&(bytes[p]&255)===255){
    const marker=bytes[p+1]&255,len=word(p+2);
    if(len<2||p+2+len>l-2)break;
    if((marker===192||marker===194)&&len>=11){
      const h=word(p+5),w=word(p+7);frame=w>0&&h>0&&w<=1600&&h<=1600;
    }
    if(marker===218&&frame&&p+2+len<l-2)return bytes;
    p+=2+len;
  }
  throw Error('撮影画像を読み取れません。撮り直してください。');
}
function portalTaskAction_(a,m){
  return portalLock_(function(){
    const t=portalOwn_(portalRows_('tasks'),a.task);
    if(portalEventOf_(t)!==portalEventOf_(m)||t.assignee!==m.id||!m.teams.includes(t.team))throw Error('このタスクは担当者が操作できます。');
    const now=Date.now();
    const audience=function(){return portalRows_('members').filter(function(x){return portalEventOf_(x)===portalEventOf_(t)&&x.teams.includes(t.team);}).map(function(x){return x.id;});};
    if(a.action==='start'){
      if(!t.started){t.started=now;t.startAudience=audience();portalSave_('tasks',t);}return true;
    }
    if(!t.started)throw Error('先に開始してください。');
    if(t.done){
      if(a.action==='finish'&&t.proof===portalHash_(a.ticket||''))return true;
      throw Error('このタスクは完了済みです。');
    }
    if(a.action==='camera'){
      const ticket=portalId_();t.proof=portalHash_(ticket);t.expires=now+5*60000;
      portalSave_('tasks',t);return {ticket:ticket,expires:t.expires};
    }
    if(!t.proof||t.expires<=now||t.proof!==portalHash_(a.ticket||''))throw Error('撮影の有効時間を過ぎました。カメラを開き直してください。');
    const bytes=portalJpeg_(a.photo);
    const folder=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('PORTAL_PHOTOS'));
    const name=t.id+'-'+t.proof+'.jpg', prior=folder.getFilesByName(name);
    const photo=prior.hasNext()?prior.next():folder.createFile(Utilities.newBlob(bytes,'image/jpeg',name));
    t.photo=photo.getId();t.done=now;t.doneAudience=audience();delete t.expires;portalSave_('tasks',t);return true;
  });
}
function portalEndpoint_(s){
  const m=String(s||'').match(/^https:\/\/([a-z0-9.-]+)(\/[^\s#]*)$/i);
  if(!m||s.length>1500||!(/^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*(?:notify|wns)\.windows\.com)$/i).test(m[1]))throw Error('この通知サービスには登録できません。');
  return m[0];
}
function portalSubscribe_(a,m){
  const endpoint=portalEndpoint_(a.endpoint),event=portalEventOf_(m);
  const id=portalHash_(event===PORTAL_LEGACY_EVENT?endpoint:event+'|'+endpoint);
  return portalLock_(function(){
    const prev=portalRows_('devices').find(function(d){return d.id===id;}), key=portalText_(a.deviceKey,128);
    if(a.action==='unsubscribe'){
      if(prev&&prev.member===m.id&&prev.secret===portalHash_(key)){prev.enabled=false;portalSave_('devices',prev);}return true;
    }
    if(key.length<32)throw Error('通知を登録し直してください。');
    if(prev&&prev.enabled&&prev.member===m.id&&prev.generation===m.generation&&prev.secret===portalHash_(key))return {id:id};
    portalSave_('devices',{id:id,endpoint:endpoint,member:m.id,generation:m.generation,secret:portalHash_(key),since:Date.now(),sent:0,acks:{},enabled:true});
    return {id:id};
  });
}
function portalEvents_(device,member,tasks,now){
  const after=Math.max(device.since,now-PORTAL_DAY), out=[];
  tasks.forEach(function(t){
    if(portalEventOf_(member)!==portalEventOf_(t)||!member.teams.includes(t.team))return;
    const add=function(type,at,body){
      const id=t.id+':'+type;
      if(at&&at>=after&&at<=now&&!Object.prototype.hasOwnProperty.call(device.acks,id))out.push({id:id,event:portalEventOf_(t),at:at,team:t.team,task:t.id,title:t.title,body:body});
    };
    if(!t.started&&t.assignee===member.id)add('due',t.due,'予定時刻です。タスクを開始してください。');
    if(t.startAudience&&t.startAudience.includes(member.id))add('start',t.started,t.owner+'が開始しました。');
    if(t.doneAudience&&t.doneAudience.includes(member.id))add('done',t.done,t.owner+'が写真付きで完了を報告しました。');
  });
  return out.sort(function(a,b){return a.at-b.at;});
}
function portalInbox_(a){
  const read=function(){
    const d=portalOwn_(portalRows_('devices'),a.deviceId);
    if(!d.enabled||d.secret!==portalHash_(a.deviceKey||''))throw Error('通知登録が無効です。');
    const members=portalRows_('members'),m=portalOwn_(members,d.member);
    const account=m.account?portalOwn_(members,m.account):m;
    if(account.generation!==d.generation)throw Error('通知を登録し直してください。');
    const now=Date.now(),events=portalEvents_(d,m,portalRows_('tasks'),now);
    if(a.action==='inbox')return events.slice(0,20);
    const ids=new Set(Array.isArray(a.ids)?a.ids:[]);
    events.filter(function(e){return ids.has(e.id);}).forEach(function(e){d.acks[e.id]=e.at;});
    Object.keys(d.acks).forEach(function(id){if(d.acks[id]<now-PORTAL_DAY)delete d.acks[id];});
    d.sent=0;portalSave_('devices',d);return true;
  };
  return a.action==='ack'?portalLock_(read):read();
}
// 送信前に短いリースを保存。受信端末が表示済みを返すまで時限トリガーで再試行する。
function portalTick_(){
  const batch=portalLock_(function(){
    const members=new Map(portalRows_('members').map(function(m){return [m.id,m];})), tasks=portalRows_('tasks'), now=Date.now();
    return portalRows_('devices').filter(function(d){
      const m=members.get(d.member);
      const account=m&&members.get(m.account||m.id);
      return d.enabled&&account&&d.generation===account.generation&&now-d.sent>=120000&&portalEvents_(d,m,tasks,now).length;
    }).sort(function(a,b){return a.sent-b.sent;}).slice(0,80).map(function(d){d.sent=now;portalSave_('devices',d);return d;});
  });
  if(!batch.length)return;
  const keys=vapidKeys_(),cache={};
  const responses=UrlFetchApp.fetchAll(batch.map(function(d){
    const endpoint=portalEndpoint_(d.endpoint),origin=endpoint.match(/^https:\/\/[^/]+/)[0];
    return {url:endpoint,method:'post',payload:'',followRedirects:false,muteHttpExceptions:true,
      headers:{Authorization:vapidAuth_(origin,keys,cache),TTL:'300',Urgency:'high'}};
  }));
  const gone=batch.filter(function(_,i){return [404,410].includes(responses[i].getResponseCode());});
  if(gone.length)portalLock_(function(){
    const devices=portalRows_('devices');
    gone.forEach(function(old){const d=devices.find(function(x){return x.id===old.id;});if(d&&d.secret===old.secret&&d.sent===old.sent){d.enabled=false;portalSave_('devices',d);}});
  });
}
function portalApi_(a){
  if(!a||typeof a!=='object')throw Error('操作を指定してください。');
  if(a.action==='adminEvents'||a.action==='listEvents'){admin_(a.pin);return portalCatalog_();}
  if(a.action==='memberEvents')return portalMemberEvents_(a.key);
  if(a.action==='createEvent')return portalCreateEvent_(a);
  if(['adminState','addTeam','member','addTask'].includes(a.action))return portalAdmin_(a);
  if(['inbox','ack'].includes(a.action))return portalInbox_(a);
  const m=portalMember_(a.key,a.event || PORTAL_LEGACY_EVENT);
  if(a.action==='state')return portalState_(m);
  if(['start','camera','finish'].includes(a.action)){
    const result=portalTaskAction_(a,m);
    if(a.action!=='camera')try{portalTick_();}catch(e){console.warn('次回の定時処理で通知を再試行します。');}
    return result;
  }
  if(['subscribe','unsubscribe'].includes(a.action))return portalSubscribe_(a,m);
  if(a.action==='photo'){
    const t=portalOwn_(portalRows_('tasks'),a.task);
    if(portalEventOf_(t)!==portalEventOf_(m)||!t.done||!t.photo||!m.teams.includes(t.team))throw Error('報告を閲覧できません。');
    return 'data:image/jpeg;base64,'+Utilities.base64Encode(DriveApp.getFileById(t.photo).getBlob().getBytes());
  }
  throw Error('不明な操作です。');
}
