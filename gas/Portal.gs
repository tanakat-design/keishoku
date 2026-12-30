// 大阪サービスポータル。既存の軽食シートとは別の非公開ブックを利用する。
const PORTAL_TABLES = ['teams','members','tasks','devices','events'];
const PORTAL_LEGACY_EVENT = 'osaka-existing';
const PORTAL_TRIAL_EVENT='trial-osaka-notifications';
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
  if(event!==PORTAL_LEGACY_EVENT && event!==PORTAL_TRIAL_EVENT) teams.unshift({id:'food-'+event,event:event,name:'大阪軽食',food:true});
  return teams;
}
// 終了日時を個別設定していない軽食イベントは、ポータルの最終開催日の翌朝7時で終了する。
function portalInventoryEnds_(){
  const sheet=sheet_(SH.STOCK), count=sheet.getLastRow()-1, ends=new Map();
  if(count<=0)return ends;
  sheet.getRange(2,1,count,3).getValues().forEach(function(r){
    const day=ds_(r[2]), at=Date.parse(day+'T07:00:00+09:00')+PORTAL_DAY;
    if(Number.isFinite(at)&&at>(ends.get(str_(r[0]))||0))ends.set(str_(r[0]),at);
  });
  return ends;
}
function portalCatalog_(saved,includeHidden){
  saved=saved||portalRows_('events');
  const meta=new Map(saved.map(e=>[e.id,e])), ends=portalInventoryEnds_();
  const inventory=includeHidden&&typeof tournaments_==='function'?tournaments_():getTournaments().list;
  const list=inventory.map(e=>({id:e.id,name:e.name,source:'inventory',hidden:e.active===false}));
  saved.filter(e=>(!e.source||e.source==='portal')&&!list.some(t=>t.id===e.id)).forEach(e=>list.push({id:e.id,name:e.name,source:'portal'}));
  if(portalInEvent_('members',PORTAL_LEGACY_EVENT).length ||
      portalInEvent_('teams',PORTAL_LEGACY_EVENT).some(g=>g.id!=='osaka-food') ||
      portalInEvent_('tasks',PORTAL_LEGACY_EVENT).length)
    list.push({id:PORTAL_LEGACY_EVENT,name:'従来のポータル',source:'legacy'});
  return list.map(function(e){
    const endAt=meta.get(e.id)?.endAt||ends.get(e.id)||0;
    return Object.assign(e,{endAt:endAt,ended:!!e.hidden||(!!endAt&&Date.now()>=endAt)});
  });
}
function portalNewCode_(rows){
  let code;
  do{code=portalId_().slice(0,12).toUpperCase();}while(rows.some(e=>e.code===code));
  return code;
}
function portalAdminEvents_(){
  return portalLock_(function(){
    const saved=portalRows_('events');
    return portalCatalog_(saved,true).map(function(e){
      let row=saved.find(v=>v.id===e.id);
      if(!e.ended&&!(row&&row.code)){
        if(!row){row={id:e.id,name:e.name,source:e.source};saved.push(row);}
        row.code=portalNewCode_(saved);portalSave_('events',row);
      }
      return Object.assign({},e,{code:e.ended?'':row.code});
    });
  });
}
// 既存の開催予定イベントにもコードを発行する。再実行してもコードは変わらない。
function prepareOsakaEventCodes(){
  const events=portalAdminEvents_();
  console.log('開催中・開催予定 '+events.filter(e=>!e.ended).length+'件、終了 '+events.filter(e=>e.ended).length+'件。');
}
function portalEndTime_(v){
  if(!Number.isSafeInteger(v)||v<=0||!Number.isFinite(new Date(v).getTime()))throw Error('終了日時を入力してください。');
  return v;
}
function portalCreateEvent_(a) {
  admin_(a.pin);
  const name=portalText_(a.name,80),request=portalText_(a.request,64),endAt=portalEndTime_(a.endAt);
  if(!/^[a-zA-Z0-9-]{16,64}$/.test(request))throw Error('イベントを登録し直してください。');
  const id='ev-'+request;
  return portalLock_(function(){
    const saved=portalRows_('events'), events=portalCatalog_(saved), prior=saved.find(e=>e.id===id);
    if(prior&&prior.name===name&&prior.endAt===endAt)return Object.assign({},prior,{ended:Date.now()>=endAt});
    if(prior||events.some(e=>e.name===name))throw Error('同じ名前のイベントが登録されています。');
    const event={id:id,name:name,source:'portal',endAt:endAt,code:portalNewCode_(saved)};
    portalSave_('events',event);
    return Object.assign({},event,{ended:Date.now()>=endAt});
  });
}
function portalSetEnd_(a){
  admin_(a.pin);
  const endAt=portalEndTime_(a.endAt);
  portalLock_(function(){
    const saved=portalRows_('events'),e=portalOwn_(portalCatalog_(saved),a.event);
    const row=saved.find(v=>v.id===e.id)||{id:e.id,name:e.name,source:e.source};
    row.endAt=endAt;portalSave_('events',row);
  });
  return portalAdminEvents_();
}
function portalByCode_(input){
  const code=String(input||'').replace(/[\s-]/g,'').toUpperCase();
  const fail='イベントコードを確認してください。終了したイベントにはログインできません。';
  if(!/^[A-F0-9]{12}$/.test(code))throw Error(fail);
  const rows=portalRows_('events'), row=rows.find(e=>e.code===code);
  if(!row)throw Error(fail);
  const e=portalCatalog_(rows).find(e=>e.id===row.id&&!e.ended);
  if(!e)throw Error(fail);
  return e;
}
function portalEntry_(a){
  const e=portalByCode_(a.code);
  return {event:{id:e.id,name:e.name,endAt:e.endAt},teams:portalTeams_(e.id).map(g=>({id:g.id,name:g.name}))};
}
function portalJoin_(a){
  const name=portalText_(a.name,50),key=String(a.key||'');
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('もう一度ログインしてください。');
  return portalLock_(function(){
    const e=portalByCode_(a.code),team=portalOwn_(portalTeams_(e.id),a.team);
    const hash=portalHash_(key),members=portalRows_('members');
    let m=members.find(v=>v.key===hash);
    if(m&&(portalEventOf_(m)!==e.id||m.name!==name||!m.teams.includes(team.id)))throw Error('登録内容を確認してください。');
    if(!m){m={id:portalId_(),event:e.id,name:name,teams:[team.id],key:hash,generation:portalId_()};portalSave_('members',m);}
    return {name:m.name,events:[{id:e.id,name:e.name,memberId:m.id,endAt:e.endAt}]};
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
  if(member&&!portalCatalog_().some(e=>e.id===event&&!e.ended))throw Error('このイベントは終了しました。');
  if(!member)throw Error('このイベントには参加していません。');
  return Object.assign({},member,{generation:account.generation});
}
function portalMemberEvents_(key) {
  const members=portalRows_('members'),account=portalAccount_(key,members);
  const memberships=new Map(members.filter(function(m){return (m.account||m.id)===account.id;})
    .map(function(m){return [portalEventOf_(m),m.id];}));
  const events=portalCatalog_().filter(function(e){return !e.ended&&memberships.has(e.id);})
    .map(function(e){return {id:e.id,name:e.name,endAt:e.endAt,memberId:memberships.get(e.id)};});
  return {name:account.name,events:events};
}
function portalAdminTasks_(event){
  return portalInEvent_('tasks',event).map(t=>({
    id:t.id,title:t.title,team:t.team,owner:t.owner,due:t.due,started:t.started,done:t.done,hasPhoto:!!t.photo
  }));
}
function portalReports_(tasks){
  return tasks.filter(t=>t.done).sort((a,b)=>b.done-a.done);
}
function portalReportPhoto_(t){
  if(!t.done||!t.photo)throw Error('報告写真がありません。');
  return 'data:image/jpeg;base64,'+Utilities.base64Encode(DriveApp.getFileById(t.photo).getBlob().getBytes());
}
function portalAdminView_(event){
  const all=portalRows_('members'),members=all.filter(function(m){return portalEventOf_(m)===event;});
  const enrolled=new Set(members.map(function(m){return m.account||m.id;}));
  const events=new Map(portalCatalog_().map(function(e){return [e.id,e.name];}));
  const tasks=portalAdminTasks_(event);
  return {tasks:tasks,reports:portalReports_(tasks),teams:portalTeams_(event),members:members.map(function(m){return {id:m.id,name:m.name,teams:m.teams};}),
    availableAccounts:all.filter(function(m){return !m.account && !enrolled.has(m.id);})
      .map(function(m){return {id:m.id,name:m.name,origin:events.get(portalEventOf_(m))||'過去のイベント'};})};
}
function portalAdmin_(a) {
  admin_(a.pin);
  const event=a.event || PORTAL_LEGACY_EVENT;
  if(event!==PORTAL_LEGACY_EVENT) portalOwn_(portalCatalog_(null,true),event);
  if(a.action==='adminState')return portalAdminView_(event);
  if(a.action==='adminReports')return portalReports_(portalAdminTasks_(event));
  if(a.action==='adminPhoto')return portalReportPhoto_(portalOwn_(portalInEvent_('tasks',event),a.task));
  if(portalCatalog_().some(e=>e.id===event&&e.ended))throw Error('このイベントは終了しました。');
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
// 管理者がエディタから一度だけ試験用のイベントと待機タスクを準備する。
function prepareOsakaNotificationTrial(){
  const event=portalLock_(function(){
    const saved=portalRows_('events'),id=PORTAL_TRIAL_EVENT;
    let e=saved.find(row=>row.id===id);
    if(!e){
      e={id:id,name:'通知テスト（大阪）',source:'portal',code:portalNewCode_(saved),endAt:Date.now()+7*PORTAL_DAY};
      portalSave_('events',e);
    }
    const team=id+'-service';
    if(!portalInEvent_('teams',id).some(g=>g.id===team))portalSave_('teams',{id:team,event:id,name:'通知テスト',food:false});
    if(!portalInEvent_('tasks',id).some(t=>t.id===id+'-first'))
      portalSave_('tasks',{id:id+'-first',event:id,team:team,title:'テストタスク：通知を確認',due:0,assignee:'',owner:'',started:0,done:0});
    return e;
  });
  // コードはログに出さず、このテストイベントの非公開レコードだけを案内する。
  const sheet=portalSheet_('events'),cell=sheet.getRange(2,1,sheet.getLastRow()-1,1).createTextFinder(event.id).matchEntireCell(true).findNext();
  console.log('通知テスト準備完了 '+sheet.getParent().getUrl().split('#')[0]+'#gid='+sheet.getSheetId()+'&range=B'+cell.getRow());
}
function portalScheduleTrial_(a,m){
  const event=portalEventOf_(m);
  if(event!==PORTAL_TRIAL_EVENT)throw Error('通知テスト用イベントで操作してください。');
  return portalLock_(function(){
    const immediate=a.action==='openTrialTask';
    if(!immediate){
      const d=portalOwn_(portalRows_('devices'),a.deviceId);
      if(!d.enabled||d.member!==m.id||d.generation!==m.generation||d.secret!==portalHash_(a.deviceKey||''))
        throw Error('このスマホの通知を有効にしてください。');
    }
    const tasks=portalInEvent_('tasks',event),prior=tasks.find(t=>t.assignee===m.id&&!t.done);
    if(prior)return {task:prior.id,due:prior.due};
    const first=portalOwn_(tasks,event+'-first'),due=Date.now()+(immediate?0:120000);
    if(!m.teams.includes(first.team)||portalOwn_(portalRows_('events'),event).endAt<=due)
      throw Error('通知テストの受付は終了しました。');
    const t=first.assignee?{id:portalId_(),event:event,team:first.team,title:first.title,started:0,done:0}:first;
    t.assignee=m.id;t.owner=m.name;t.due=due;portalSave_('tasks',t);
    return {task:t.id,due:due};
  });
}
function portalState_(m){
  return {trial:portalEventOf_(m)===PORTAL_TRIAL_EVENT,me:{id:m.id,name:m.name},teams:portalTeams_(portalEventOf_(m)).filter(function(g){return m.teams.includes(g.id);}),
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
    if(!portalCatalog_().some(e=>e.id===portalEventOf_(m)&&!e.ended))return a.action==='inbox'?[]:true;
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
    const devices=portalRows_('devices').filter(d=>d.enabled&&now-d.sent>=120000);
    if(!devices.length)return [];
    const active=new Set(portalCatalog_().filter(e=>!e.ended).map(e=>e.id));
    return devices.filter(function(d){
      const m=members.get(d.member);
      const account=m&&members.get(m.account||m.id);
      return account&&active.has(portalEventOf_(m))&&d.generation===account.generation&&portalEvents_(d,m,tasks,now).length;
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
// 日次締め済みの記録を読む。終了・非表示の大会も管理者は参照できる。
function portalMealContext_(a){
  admin_(a.pin);
  const id=portalText_(a.event,100);
  if(!tournaments_().some(t=>t.id===id)){
    portalLock_(function(){
      if(tournaments_().some(t=>t.id===id))return;
      const e=portalOwn_(portalCatalog_(null,true),id);
      const staffPin=String(parseInt(portalId_().slice(0,10),16)%100000000).padStart(8,'0');
      sheet_(SH.TOURN).appendRow([id,e.name,staffPin,'有効',new Date(),'','','']);
    });
  }
  portalEnsureStock_(id);
  const view=adminInventoryView_(portalOwn_(tournaments_(),id)),menu=portalMealMenu_(id);
  if(menu?.lines)view.publishedItems=menu.products.map(p=>({name:p.name,price:p.price,qty:menu.lines.filter(r=>r.name===p.name).reduce((n,r)=>n+r.stock,0)}));
  return view;
}

// 私有フォルダに変更不能な版を作り、最後に大会別の参照を1回で切り替える。
function portalMealMeta_(id){
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('MEAL_PLAN_'+id)||'{"revision":0}');
}
function portalMealFile_(file){
  if(!file)return null;
  return JSON.parse(Utilities.ungzip(DriveApp.getFileById(file).getBlob().setContentType('application/x-gzip')).getDataAsString('UTF-8'));
}
function portalMealPut_(id,kind,value){
  const folder=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('PORTAL_PHOTOS'));
  const blob=Utilities.newBlob(JSON.stringify(value),'application/json','meal-'+id+'-'+kind+'-'+portalId_()+'.json');
  return folder.createFile(Utilities.gzip(blob)).getId();
}
const portalMenuMemo_=new Map();
function portalMealMenu_(id){
  if(!portalMenuMemo_.has(id)){
    const meta=portalMealMeta_(id);
    portalMenuMemo_.set(id,portalMealFile_(meta.menu));
  }
  return portalMenuMemo_.get(id);
}
function portalMealRead_(a){
  admin_(a.pin);
  portalOwn_(tournaments_(),a.event);
  portalEnsureStock_(a.event);
  const meta=portalMealMeta_(a.event);
  return {review:portalReviewAdminView_(meta),revision:meta.revision,approved:!!meta.approved,approvedAt:meta.approvedAt||0,stockPreserved:!!meta.stockPreserved,legacyWithdrawal:!!meta.approved&&!meta.approvalUndo&&!!meta.stockVersion,draft:portalMealFile_(meta.draft)};
}
function portalMealPlan_(draft,publish){
  if(!draft||!Array.isArray(draft.lines)||!draft.lines.length&&publish)throw Error('提案の品目を入力してください。');
  const lines=draft.lines.map(r=>{
    const text=(k,max)=>{const v=String(r[k]??'').trim();if(v.length>max)throw Error('入力が長すぎます。');return v;};
    const row={date:text('date',10),name:text('name',60),store:text('store',100),recv:text('recv',5),exp:text('exp',16),
      stock:text('stock',9),price:text('price',4),cost:text('cost',10),img:text('img',49000),source:text('source',200)};
    if(row.img&&!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(row.img))throw Error('商品写真の形式を確認してください。');
    return row;
  });
  const products=new Map(),keys=new Set();
  let approvalIssue=lines.length?'':'提案の品目を入力してください。';
  for(const r of lines){
    if(!validDT_(r.date+' 00:00')||!r.name||!/^\d+$/.test(r.stock)||!/^\d+$/.test(r.price)||
      r.recv&&!hm2_(r.recv)||r.exp&&!validDT_(r.exp.replace('T',' '))||r.cost&&!/^\d+$/.test(r.cost)){
      approvalIssue='販売日・品目・数量・ドリチケ枚数と時刻を確認してください。';break;
    }
    const key=JSON.stringify([r.date,r.store,hm2_(r.recv),r.name,r.exp]);
    if(keys.has(key)){approvalIssue='同じ日・店舗・便の品目が重複しています。';break;}
    keys.add(key);
    const prior=products.get(r.name);
    if(prior&&(prior.price!==Number(r.price)||prior.img!==r.img)){approvalIssue='同じ品目のドリチケ枚数・写真を統一してください：'+r.name;break;}
    products.set(r.name,{name:r.name,price:Number(r.price),img:r.img});
  }
  if(publish&&approvalIssue)throw Error(approvalIssue);
  return {lines,products:Array.from(products.values()),approvalIssue,sheetText:String(draft.sheetText||''),rate:String(draft.rate||'')};
}

function portalPublishMeal_(tournament,meta,plan){
  const lines=plan.lines.map(r=>({date:r.date,name:r.name,source:r.source,stock:Number(r.stock),store:r.store,recv:hm2_(r.recv),exp:r.exp.replace('T',' ')}));
  portalStageStock_(tournament,meta,portalMealFile_(meta.menu),{lines,products:plan.products,version:portalId_()});
  meta.approvedAt=Date.now();delete meta.stockPreserved;
}

// リンクは大会と保存版に限定する。片方を停止してももう片方の共有は継続する。
function portalCurrentReview_(meta){
  const review=meta.review;
  return review&&review.revision===meta.revision&&review.draft===meta.draft?review:null;
}
function portalReviewAdminView_(meta){
  const review=portalCurrentReview_(meta);
  return review?{grants:review.grants,accepted:review.accepted||0}:null;
}
function portalGrantReview_(meta,event,stores,mode){
  if(!portalCurrentReview_(meta)){
    // 共有する数値と商品説明だけを保存する。発注計画の貼付原文は共有しない。
    const amount=n=>Number.isSafeInteger(n)?n:null;
    const extras=(Array.isArray(stores)?stores:[]).map(g=>({
      name:String(g.name||'').slice(0,100),qty:amount(g.qty),cost:amount(g.cost),tgt:amount(g.tgt),
      descriptions:(Array.isArray(g.descriptions)?g.descriptions:[]).map(d=>({name:String(d.name||'').slice(0,60),text:String(d.text||'').slice(0,3000)}))
    }));
    meta.review={revision:meta.revision,draft:meta.draft,created:Date.now(),grants:{},extras:portalMealPut_(event,'review-info',extras)};
  }
  const review=meta.review;
  if(!review.grants[mode]){
    const grant={token:portalId_()+portalId_()};
    if(mode==='code')grant.code=portalId_().slice(0,10).toUpperCase();
    review.grants[mode]=grant;
  }
  if(mode==='code')delete review.codeStopped;
  return review;
}
function portalReviewIssue_(a){
  admin_(a.pin);portalOwn_(tournaments_(),a.event);
  if(!['code','link'].includes(a.mode))throw Error('共有方法を選んでください。');
  const request=portalText_(a.request,80),plan=portalMealPlan_(a.draft,true);
  const draft={lines:plan.lines,sheetText:plan.sheetText,rate:plan.rate};
  return portalLock_(function(){
    const meta=portalMealMeta_(a.event);
    portalFinishStock_(a.event,meta);
    const result=()=>({review:portalReviewAdminView_(meta),revision:meta.revision,approved:!!meta.approved,approvedAt:meta.approvedAt||0});
    if(portalCurrentReview_(meta)?.issueRequest===request)return result();
    if(meta.revision!==a.revision)throw Error('別の画面で更新されました。最新の提案を開き直してください。');
    if(JSON.stringify(portalMealFile_(meta.draft))!==JSON.stringify(draft)){
      meta.draft=portalMealPut_(a.event,'draft',draft);meta.revision++;meta.approved=false;delete meta.request;
    }
    const review=portalGrantReview_(meta,a.event,a.stores,a.mode);
    review.issueRequest=request;
    PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+a.event,JSON.stringify(meta));return result();
  });
}
function portalReviewStop_(a){
  admin_(a.pin);portalOwn_(tournaments_(),a.event);
  return portalLock_(function(){
    const meta=portalMealMeta_(a.event),review=portalCurrentReview_(meta);
    if(!review||a.revision!==meta.revision||!['code','link'].includes(a.mode)||review.grants[a.mode]?.token!==a.token)throw Error('共有状態が変わりました。提案を開き直してください。');
    delete review.grants[a.mode];delete review.issueRequest;
    if(a.mode==='code')review.codeStopped=true;
    PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+a.event,JSON.stringify(meta));
    return portalReviewAdminView_(meta);
  });
}
function portalSharedMeal_(a){
  const invalid='この承認リンクは無効です。担当者に最新のリンクをご確認ください。';
  if(typeof a.event!=='string'||!a.event||a.event.length>100||! (/^[a-f0-9]{64}$/).test(a.token))throw Error(invalid);
  const confirm=a.action==='acceptSharedMeal';
  function access(){
    const meta=portalMealMeta_(a.event),review=portalCurrentReview_(meta);
    const grant=review&&Object.values(review.grants).find(g=>g.token===a.token);
    if(!grant)throw Error(invalid);
    if(grant.code){
      if(!a.code&&!confirm)return {requiresCode:true};
      const code=String(a.code||'').normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
      if(code!==grant.code)throw Error('承認コードをご確認ください。');
    }
    const t=portalOwn_(tournaments_(),a.event);
    if(confirm){
      portalFinishStock_(t.id,meta);
      if(!review.accepted){
        if(!meta.approved)portalPublishMeal_(t,meta,portalMealPlan_(portalMealFile_(review.draft),true));
        meta.approved=true;meta.revision++;review.revision=meta.revision;review.accepted=Date.now();
        delete meta.request;delete review.issueRequest;
        PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+t.id,JSON.stringify(meta));
        portalMenuMemo_.delete(t.id);portalFinishStock_(t.id,meta);
      }
      return {accepted:review.accepted};
    }
    const draft=portalMealFile_(review.draft);
    return {name:t.name,created:review.created,accepted:review.accepted||0,applied:!!meta.approved,
      rate:draft.rate,stores:portalMealFile_(review.extras),
      lines:draft.lines.map(({date,name,store,recv,exp,stock,price,cost,img})=>({date,name,store,recv,exp,stock,price,cost,img}))};
  }
  return confirm?portalLock_(access):access();
}

function portalMealSave_(a){
  admin_(a.pin);const tournament=portalOwn_(tournaments_(),a.event);
  const publish=a.action==='approveMealPlan',request=portalText_(a.request,80);
  const plan=portalMealPlan_(a.draft,publish);
  return portalLock_(function(){
    const meta=portalMealMeta_(a.event);
    portalFinishStock_(a.event,meta);
    const result=()=>({revision:meta.revision,approved:!!meta.approved,approvedAt:meta.approvedAt||0,
      review:portalReviewAdminView_(meta),approvalIssue:plan.approvalIssue});
    if(meta.request===request&&meta.lastAction===a.action)return result();
    if(a.revision!==meta.revision)throw Error('別の画面で更新されました。最新の提案を開き直してください。');
    const draft={lines:plan.lines,sheetText:plan.sheetText,rate:plan.rate};
    const changed=publish||JSON.stringify(portalMealFile_(meta.draft))!==JSON.stringify(draft);
    if(changed){
      meta.draft=portalMealPut_(a.event,'draft',draft);
      if(publish)portalPublishMeal_(tournament,meta,plan);
      meta.revision++;meta.approved=publish;
    }
    if(!publish&&!plan.approvalIssue&&!portalCurrentReview_(meta)?.codeStopped){
      portalGrantReview_(meta,a.event,a.stores,'code');
    }
    meta.request=request;meta.lastAction=a.action;
    PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+a.event,JSON.stringify(meta));
    portalMenuMemo_.delete(a.event);
    portalFinishStock_(a.event,meta);
    return result();
  });
}
// 承認した新しい便もスタッフが売り切れ・日次締めを記録できるようにする。
function portalLegacyStock_(menu,days){
  for(const r of menu.lines){
    const items=days[r.date]||(days[r.date]=[]);
    const existing=items.find(i=>popBase_(i.name)===r.name&&i.store===r.store&&i.recv===r.recv&&(!r.exp||i.exp===r.exp));
    if(existing){existing.stock=r.stock;continue;}
    const known=items.map(i=>i.name),suffix=[r.store,r.recv,r.exp].filter(Boolean).map(v=>'（'+v+'）').join('');
    let name=known.includes(r.name)||suffix?r.name+suffix:r.name;
    while(known.includes(name))name+='（提案）';
    items.push({name,stock:r.stock,order:items.length+1,store:r.store,recv:r.recv,exp:r.exp,method:'',addr:'',tel:'',pay:'',amt:''});
  }
}

// 同じ日・店舗・便を照合し、既存の受取情報とスタッフの記録キーを引き継ぐ。
function portalStockMatch_(items,r,used,loose){
  const available=items.filter(i=>!used.has(i));
  const sameSlot=available.filter(i=>(i.name===r.name||popBase_(i.name)===r.name)&&i.store===r.store&&hm2_(i.recv)===hm2_(r.recv));
  return sameSlot.find(i=>i.name===r.stockName)
    ||sameSlot.find(i=>i.name===r.source&&(!r.exp||i.exp===r.exp))
    ||sameSlot.find(i=>i.exp===(r.exp||''))
    ||(loose&&sameSlot.length===1?sameSlot[0]:null);
}
function portalApprovalInventory_(id,previous,menu){
  const days=rawConfig_(id);
  if(previous?.lines&&!previous.stockLinked)portalLegacyStock_(previous,days);
  const managed=new Set(),used=new Set(),matches=new Map();
  for(const r of previous?.lines||[]){
    const old=portalStockMatch_(days[r.date]||[],r,managed,true);
    if(old)managed.add(old);
  }
  // 先に期限まで一致する行を確保し、期限の変更で別の便の記録を取り違えない。
  for(const loose of [false,true])for(const r of menu.lines){
    if(matches.has(r))continue;
    const row=portalStockMatch_(days[r.date]||[],r,used,loose);
    if(row){used.add(row);matches.set(r,row);}
  }
  for(const r of menu.lines){
    if(matches.has(r)||!r.source)continue;
    const source=(days[r.date]||[]).find(i=>i.name===r.source&&!used.has(i));
    if(source){used.add(source);matches.set(r,source);}
  }
  const result={};
  for(const [date,items] of Object.entries(days)){
    result[date]=items.filter(i=>!managed.has(i)&&!used.has(i));
  }
  const reserved=new Map();
  for(const [date,items] of Object.entries(days)){
    reserved.set(date,new Set(items.filter(i=>!managed.has(i)||used.has(i)).map(i=>i.name)));
  }
  for(const r of menu.lines){
    const items=result[r.date]||(result[r.date]=[]);
    const match=matches.get(r);
    const delivery=match||(days[r.date]||[]).find(i=>i.store===r.store&&hm2_(i.recv)===hm2_(r.recv));
    if(!reserved.has(r.date))reserved.set(r.date,new Set());
    const names=reserved.get(r.date);
    let name=match&&(match.name===r.name||popBase_(match.name)===r.name)&&match.store===r.store&&hm2_(match.recv)===hm2_(r.recv)?match.name:'';
    if(!name){
      name=r.name+(r.recv?'（'+r.recv+'）':'');
      if(names.has(name))name=r.name+[r.store,r.recv,r.exp].filter(Boolean).map(v=>'（'+v+'）').join('');
      while(names.has(name))name+='（提案）';
    }
    names.add(name);r.stockName=name;
    items.push({name,stock:r.stock,store:r.store,recv:r.recv,exp:r.exp||(!managed.has(match)&&match?.exp)||'',
      method:delivery?.method||'',addr:delivery?.addr||'',tel:delivery?.tel||'',pay:delivery?.pay||'',amt:delivery?.amt||''});
  }
  for(const [date,items] of Object.entries(result)){
    if(!items.length){delete result[date];continue;}
    items.forEach((item,i)=>item.order=i+1);
  }
  return result;
}

// 承認版と入力済み在庫を一緒に公開する。シート書込中もアプリはこの確定版を読む。
function portalStageStock_(tournament,meta,previous,menu,migration=false){
  const before=rawConfig_(tournament.id);
  if(!migration&&previous?.lines&&!previous.stockLinked)portalLegacyStock_(previous,before);
  const days=portalApprovalInventory_(tournament.id,previous,menu);
  menu.stockLinked=true;
  meta.pendingStock=portalMealPut_(tournament.id,'inventory',{name:tournament.name,days});
  meta.approvalUndo=portalMealPut_(tournament.id,'undo',{before,applied:meta.pendingStock,
    menu:migration?null:meta.menu||null,approvedAt:migration?0:meta.approvedAt||0});
  meta.menu=portalMealPut_(tournament.id,'menu',menu);
  meta.stockVersion=menu.version;
}
function portalOperationalStock_(id,days){
  const meta=portalMealMeta_(id);
  if(meta.pendingStock){
    const pending=portalMealFile_(meta.pendingStock);
    for(const date of Object.keys(days))delete days[date];
    Object.assign(days,pending.days);
  }else if(!meta.stockVersion){
    const menu=portalMealMenu_(id);
    if(menu?.lines)portalLegacyStock_(menu,days);
  }
}
// 対象大会の行だけを書き換える。途中で中断しても、確定版から同じ結果を再作成できる。
function portalFinishStock_(id,meta){
  if(!meta.pendingStock)return;
  const snapshot=portalMealFile_(meta.pendingStock),rows=[];
  const literal=v=>typeof v==='string'&&v.startsWith('=')?"'"+v:v;
  for(const [date,items] of Object.entries(snapshot.days))for(const i of items){
    rows.push([id,snapshot.name,date,i.order,i.name,i.stock,i.store,i.recv,i.exp,i.method,i.addr,i.tel,i.pay,i.amt].map(literal));
  }
  const indices=[];
  rows_(SH.STOCK).forEach((r,i)=>{if(str_(r[0])===id)indices.push(i+2);});
  const sh=sheet_(SH.STOCK),width=HEAD[SH.STOCK].length;
  for(let from=0;from<indices.length;){
    let end=from+1;
    while(end<indices.length&&indices[end]===indices[end-1]+1)end++;
    const block=indices.slice(from,end).map((_,j)=>rows[from+j]||Array(width).fill(''));
    sh.getRange(indices[from],1,block.length,width).setValues(block);
    from=end;
  }
  append_(SH.STOCK,rows.slice(indices.length));
  SpreadsheetApp.flush();
  delete meta.pendingStock;
  PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+id,JSON.stringify(meta));
}
function portalEnsureStock_(id){
  const needs=meta=>meta.pendingStock||(meta.approvedAt&&!meta.stockVersion);
  if(!needs(portalMealMeta_(id)))return;
  portalLock_(function(){
    const meta=portalMealMeta_(id);
    if(!needs(meta))return;
    if(!meta.pendingStock){
      const menu=portalMealFile_(meta.menu);
      if(!menu?.lines)return;
      portalStageStock_(portalOwn_(tournaments_(),id),meta,menu,menu,true);
      PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+id,JSON.stringify(meta));
      portalMenuMemo_.delete(id);
    }
    portalFinishStock_(id,meta);
  });
}
// 承認で変わった項目だけを戻す。承認後の手入力や注文・受取・締めの記録は保持する。
function portalUndoInventory_(before,applied,current){
  const result={};
  for(const date of new Set([...Object.keys(before),...Object.keys(applied),...Object.keys(current)])){
    const byName=items=>new Map((items||[]).map(i=>[i.name,i]));
    const prev=byName(before[date]),published=byName(applied[date]),live=byName(current[date]);
    const items=[];
    for(const name of new Set([...prev.keys(),...live.keys()])){
      const was=prev.get(name),after=published.get(name),now=live.get(name);
      if(!now){if(was&&!after)items.push({...was});continue;}
      if(!after){items.push({...now});continue;}
      const fields=Object.keys(after).filter(k=>k!=='order'&&k!=='name');
      if(!was&&fields.every(k=>now[k]===after[k]))continue;
      const item={...now};
      if(was)for(const key of fields)if(now[key]===after[key])item[key]=was[key];
      items.push(item);
    }
    if(items.length){items.forEach((r,i)=>r.order=i+1);result[date]=items;}
  }
  return result;
}

function portalWithdrawMeal_(a){
  admin_(a.pin);
  const t=portalOwn_(tournaments_(),a.event),request=portalText_(a.request,80);
  return portalLock_(function(){
    const meta=portalMealMeta_(t.id);
    portalFinishStock_(t.id,meta);
    const state=()=>({revision:meta.revision,approved:!!meta.approved,approvedAt:meta.approvedAt||0,stockPreserved:!!meta.stockPreserved});
    if(meta.request===request&&meta.lastAction==='withdraw')return state();
    if(meta.revision!==a.revision)throw Error('別の画面で更新されました。最新の提案を開き直してください。');
    if(!meta.approved)throw Error('この提案は承認済みではありません。');
    const undo=portalMealFile_(meta.approvalUndo),menu=portalMealFile_(meta.menu);
    const current=rawConfig_(t.id);
    meta.stockPreserved=!undo&&!!menu?.stockLinked;
    if(undo){
      const days=portalUndoInventory_(undo.before,portalMealFile_(undo.applied).days,current);
      meta.pendingStock=portalMealPut_(t.id,'inventory',{name:t.name,days});
      meta.menu=undo.menu;meta.approvedAt=undo.approvedAt;
    }else{
      // 控えを持たない旧版で既に実在庫へ転記した分は、手入力を推測で消さず公開だけを取り下げる。
      meta.menu=null;meta.approvedAt=0;
      if(meta.stockPreserved){
        const withdrawn=(menu.lines||[]).map(r=>({date:r.date,name:r.stockName||r.source||r.name}));
        meta.menu=portalMealPut_(t.id,'withdrawn',{lines:null,products:[],withdrawn,event:t.id,version:portalId_()});
      }
    }
    delete meta.approvalUndo;
    meta.stockVersion=portalId_();meta.approved=false;meta.revision++;meta.request=request;meta.lastAction='withdraw';
    PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+t.id,JSON.stringify(meta));
    portalMenuMemo_.delete(t.id);portalFinishStock_(t.id,meta);
    return state();
  });
}
function portalSaleItems_(menu,date,items){
  if(menu?.withdrawn){
    const hidden=new Set(menu.withdrawn.filter(r=>r.date===date).map(r=>r.name));
    return items.filter(i=>!hidden.has(i.name));
  }
  if(!menu||!Array.isArray(menu.lines))return items;
  return menu.lines.filter(r=>r.date===date).map(r=>{
    const stock=items.find(i=>r.stockName&&i.name===r.stockName&&i.store===r.store&&i.recv===r.recv)
      ||items.find(i=>r.source&&i.name===r.source&&popBase_(i.name)===r.name&&i.store===r.store&&i.recv===r.recv&&(!r.exp||i.exp===r.exp))
      ||items.find(i=>popBase_(i.name)===r.name&&i.store===r.store&&i.recv===r.recv&&(!r.exp||i.exp===r.exp));
    return {name:r.name,base:r.name,stock:r.stock,store:r.store,recv:r.recv,exp:r.exp||stock?.exp||'',soldOut:r.stock===0||stock?.soldOut};
  });
}
function portalMenuMaster_(menu,master){
  if(menu)for(const p of menu.products)master[p.name]={price:p.price,img:p.img,has:!!p.img,v:menu.version};
  return master;
}
function portalEventPopList_(menu,list){
  if(!menu)return list;
  if(menu.withdrawn){
    const visible=new Set();
    for(const [date,items] of Object.entries(rawConfig_(menu.event))){
      for(const item of portalSaleItems_(menu,date,items))visible.add(popBase_(item.name));
    }
    list=list.filter(p=>visible.has(p.name));
  }
  const byName=new Map(list.map(p=>[p.name,p]));
  for(const p of menu.products)byName.set(p.name,p);
  return Array.isArray(menu.lines)?menu.products:Array.from(byName.values());
}
function portalEventPopSave_(pin,id,name,price,img){
  admin_(pin);portalOwn_(tournaments_(),id);
  return portalLock_(function(){
    const meta=portalMealMeta_(id);
    portalFinishStock_(id,meta);
    const menu=portalMealFile_(meta.menu)||{lines:null,products:[]};
    const found=adminPopList(pin,id).find(p=>p.name===name);
    if(!found)throw Error('この大会の品目が見つかりません。');
    const product={name,price:price===''?'':Number(price),img:img==null?found.img:img};
    menu.products=menu.products.filter(p=>p.name!==name).concat(product);menu.version=portalId_();
    meta.menu=portalMealPut_(id,'pop',menu);meta.revision++;delete meta.request;
    PropertiesService.getScriptProperties().setProperty('MEAL_PLAN_'+id,JSON.stringify(meta));portalMenuMemo_.delete(id);return product;
  });
}
function portalMealResults_(a){
  admin_(a.pin);
  if(!tournaments_().some(t=>t.id===a.event))throw Error('軽食イベントが見つかりません。');
  const count=v=>v===''||v==null||!Number.isFinite(Number(v))?null:Number(v);
  return rows_(SH.CLOSE).filter(r=>str_(r[0])===a.event).map(r=>({
    date:ds_(r[2]),name:str_(r[3]),stock:count(r[4]),expired:count(r[5]),
    consumed:count(r[6]),soldOut:rhm_(r[7])
  }));
}
function portalApi_(a){
  if(!a||typeof a!=='object')throw Error('操作を指定してください。');
  if(a.action==='adminEvents'||a.action==='listEvents'){admin_(a.pin);return portalAdminEvents_();}
  if(a.action==='mealContext')return portalMealContext_(a);
  if(a.action==='mealReviewStatus'){
    admin_(a.pin);const meta=portalMealMeta_(a.event);
    return {revision:meta.revision,approved:!!meta.approved,approvedAt:meta.approvedAt||0,review:portalReviewAdminView_(meta)};
  }
  if(a.action==='issueMealReview')return portalReviewIssue_(a);
  if(a.action==='stopMealReview')return portalReviewStop_(a);
  if(a.action==='readSharedMeal'||a.action==='acceptSharedMeal')return portalSharedMeal_(a);
  if(a.action==='mealPlan')return portalMealRead_(a);
  if(a.action==='withdrawMealPlan')return portalWithdrawMeal_(a);
  if(['saveMealPlan','approveMealPlan'].includes(a.action))return portalMealSave_(a);
  if(a.action==='mealResults')return portalMealResults_(a);
  if(a.action==='eventEntry')return portalEntry_(a);
  if(a.action==='joinEvent')return portalJoin_(a);
  if(a.action==='setEnd')return portalSetEnd_(a);
  if(a.action==='memberEvents')return portalMemberEvents_(a.key);
  if(a.action==='createEvent')return portalCreateEvent_(a);
  if(['adminState','adminReports','adminPhoto','addTeam','member','addTask'].includes(a.action))return portalAdmin_(a);
  if(['inbox','ack'].includes(a.action))return portalInbox_(a);
  const m=portalMember_(a.key,a.event || PORTAL_LEGACY_EVENT);
  if(a.action==='state')return portalState_(m);
  if(a.action==='scheduleTrial'||a.action==='openTrialTask')return portalScheduleTrial_(a,m);
  if(['start','camera','finish'].includes(a.action)){
    const result=portalTaskAction_(a,m);
    if(a.action!=='camera')try{portalTick_();}catch(e){console.warn('次回の定時処理で通知を再試行します。');}
    return result;
  }
  if(['subscribe','unsubscribe'].includes(a.action))return portalSubscribe_(a,m);
  if(a.action==='photo'){
    const t=portalOwn_(portalRows_('tasks'),a.task);
    if(portalEventOf_(t)!==portalEventOf_(m)||!t.done||!t.photo||!m.teams.includes(t.team))throw Error('報告を閲覧できません。');
    return portalReportPhoto_(t);
  }
  throw Error('不明な操作です。');
}
