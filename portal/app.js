'use strict';
const $=id=>document.getElementById(id);
const stage=$('main'), dialog=$('reportDialog'), search=new URLSearchParams(location.search);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demo=window.PORTAL_DEMO||null;
const legacyEvent='osaka-existing';
const eventId=demo?legacyEvent:(search.get('event') || (search.has('task')||search.has('team')?legacyEvent:''));
const api=(action,data={})=>demo?demo.call(action,data):portalCall(action,{event:eventId,...data});
const memberStore='osakaPortalSession';
const safeStore={
  get(k){try{return sessionStorage.getItem(k)||'';}catch{return '';}},
  put(k,v){try{if(v)sessionStorage.setItem(k,v);else sessionStorage.removeItem(k);}catch{}}
};
let key=demo?'demo':safeStore.get(memberStore),access=null,selectedEvent=null,model=null;
let team=search.get('team')||'', highlight=search.get('task')||'', tab='tasks';
let adminPin='',admin=null,adminEvents=[],managedEvent=null,invite='',noticeTimer,refreshId=0,view='home',pushOn=false;
let rememberedDevice=null,authVersion=0,loading=!!key&&!demo,loadError='';
function chooseEventUrl(id){const url=new URL(location.href);url.search='';url.hash='';if(id)url.searchParams.set('event',id);return url.href;}
function eventBack(){return '<a class="link event-back" href="'+esc(chooseEventUrl(''))+'">‹ イベント一覧</a>';}
function cards(events,attribute){
  return events.map(e=>'<button class="service-card" '+attribute+'="'+esc(e.id)+'"><strong>'+esc(e.name)+'</strong><span></span><span class="arrow" aria-hidden="true">›</span></button>').join('');
}
function eventChooser(){
  setTitle(access.name);
  stage.innerHTML='<div class="section-head"><h1>イベントを選択</h1>'+act('ログアウト','logout')+'</div>'
    +(eventId&&!selectedEvent?'<p class="notice">指定のイベントには参加できません。参加するイベントを選んでください。</p>':'')
    +'<section class="service" aria-label="参加イベント">'+(cards(access.events,'data-event')||'<p>参加できるイベントがありません。管理者に確認してください。</p>')+'</section>';
}
function managementHub(){
  setTitle('管理者');
  stage.innerHTML='<div class="section-head"><h1>管理者メニュー</h1>'+act('管理を終了','adminEnd')+'</div>'
    +'<section class="panel"><h2>イベントを作成</h2><form id="createEventForm" class="form"><label>イベント名<input name="name" maxlength="80" required></label><button class="btn">作成する</button><p class="error" role="alert"></p></form></section>'
    +'<section class="service"><h2>イベント管理</h2><p class="muted">イベントを選ぶと、メンバー・サービス・タスクを管理できます。</p>'
    +(cards(adminEvents,'data-manage-event')||'<p>登録されているイベントはありません。</p>')+'</section>';
}
function clearStaff(){
  safeStore.put(memberStore,'');key='';access=null;model=null;selectedEvent=null;loadError='';loading=false;
  refreshId++;authVersion++;closeCamera();
}
async function openPortal(code){
  const version=++authVersion;
  const result=await api('memberEvents',{key:code});
  if(version!==authVersion)return;
  access=result;key=code;safeStore.put(memberStore,code);selectedEvent=result.events.find(e=>e.id===eventId)||null;
  loading=false;loadError='';view='home';render();
  if(selectedEvent)await fetchState(true);
}
async function restorePortal(){
  const version=authVersion;
  loading=true;loadError='';render();
  try{await openPortal(key);}
  catch(err){
    if(authVersion!==version+1)return;
    if(err.message.includes('参加コード'))clearStaff();
    loading=false;loadError=err.message;render();
  }
}
const dt=n=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(n));
function msg(text){$('alert').textContent=text;$('alert').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('alert').hidden=true,4500)}
function act(label,id,primary=false){return '<button type="button" class="'+(primary?'btn':'smallbtn')+'" data-action="'+id+'">'+label+'</button>'}
function errorLine(text){return '<p class="error" role="alert">'+esc(text)+'</p>'}
function home(){team='';highlight='';view='home';tab='tasks';render()}
$('brand').onclick=()=>{if(dialog.open)return;if(adminPin||admin){view=demo?'admin':'adminHub';managedEvent=null;invite='';render();}else home()};
function setTitle(text){$('identity').textContent=text;document.title='大阪サービスポータル'}
async function fetchState(show=false){
  if(!key||(!demo&&!selectedEvent)||adminPin||view==='adminLogin')return;const userKey=key,id=++refreshId;
  try{const data=await api('state',{key:userKey});if(id!==refreshId||key!==userKey||adminPin||view==='adminLogin')return;
    if(model&&JSON.stringify(model)===JSON.stringify(data)&&!show)return;
    model=data;if(!demo)pushOn=rememberedDevice?.member===model.me.id;const lost=team&&!data.teams.some(g=>g.id===team);if(lost){team='';tab='tasks';closeCamera();}
    if(!dialog.open&&tab!=='food'||show||lost)render();
  }catch(err){
    if(id!==refreshId||key!==userKey||adminPin||view==='adminLogin')return;
    if(err.message.includes('参加コード')){clearStaff();render();msg(err.message);}
    else if(err.message.includes('参加していません')){model=null;await restorePortal();}
    else if(!model){loadError=err.message;render();}
    else if(show)msg(err.message);
  }
}
function render(){
  if(view==='adminLogin'){
    setTitle('管理者');
    stage.innerHTML='<div class="login panel"><h1>管理者ログイン</h1><form id="adminForm" class="form"><label>軽食アプリの管理者PIN<input type="password" inputmode="numeric" name="pin" required></label><button class="btn">ログイン</button><p id="formError" class="error" role="alert"></p></form><button class="link" data-action="back">戻る</button></div>';return;
  }
  if(adminPin&&view==='adminHub'){managementHub();return;}
  if(admin&&view==='admin'){adminPage();return;}
  if(!demo && (loading||(key&&loadError&&!access))){
    setTitle('');stage.innerHTML='<section class="panel login"><h1>サービスポータルログイン</h1>'+(loadError?errorLine(loadError)+act('再読み込み','retryLogin')+act('ログイン画面に戻る','resetLogin'):'<p>ログインを確認しています…</p>')+'</section>';return;
  }
  if(!demo&&!access){
    setTitle('');stage.innerHTML='<div class="login panel"><h1>サービスポータルログイン</h1><p class="muted">管理者から受け取った参加コードを入力してください。</p><form id="loginForm" class="form"><label>参加コード<input name="code" autocomplete="off" autocapitalize="none" spellcheck="false" required></label><button class="btn">ログイン</button><p id="loginError" role="alert" class="error">'+esc(loadError)+'</p></form><button class="link" data-action="adminLogin">管理者メニュー</button></div>';return;
  }
  if(!demo&&!selectedEvent){eventChooser();return;}
  if(!model){
    setTitle('');stage.innerHTML=demo?'<section class="login panel"><h1>大阪サービスポータル</h1>'+act('操作見本を開く','demoEnter',true)+'</section>':'<section class="panel login">'+eventBack()+(loadError?errorLine(loadError)+act('再読み込み','refresh'):'<p>サービスを読み込み中…</p>')+'</section>';return;
  }
  setTitle(model.me.name);
  if(!team){
    stage.innerHTML=(demo?'':eventBack()+'<p class="event-name">'+esc(selectedEvent.name)+'</p>')+'<div class="section-head"><div><h1>サービスを選択</h1><p class="muted">所属しているチームのタスクと業務アプリを開けます。</p></div></div><section class="service">'+(model.teams.map(g=>{
      const count=model.tasks.filter(t=>t.team===g.id&&t.assignee===model.me.id&&!t.done).length;
      return '<button class="service-card" data-team="'+esc(g.id)+'"><span class="service-icon" aria-hidden="true">'+esc(g.name.slice(0,1))+'</span><span><strong>'+esc(g.name)+'</strong><small>自分の未完了 '+count+'件'+(g.food?'　·　軽食管理アプリ':'')+'</small></span><span class="arrow" aria-hidden="true">›</span></button>';
    }).join('')||'<p>所属サービスがありません。管理者に確認してください。</p>')+'</section>'+accountTools();return;
  }
  const g=model.teams.find(v=>v.id===team);if(!g){home();return}
  if(tab==='food'&&!g.food)tab='tasks';
  const items=model.tasks.filter(t=>t.team===team).sort((a,b)=>a.due-b.due);
  const tabs=[['tasks','タスク'],['history','活動履歴']];if(g.food)tabs.push(['food','軽食管理']);
  let body='';
  if(tab==='food'){
    body='<iframe src="'+(demo?'https://tanakat-design.github.io/keishoku/':'../index.html')+'" title="大阪軽食在庫管理アプリ"></iframe>';
  }else if(tab==='history'){
    const events=items.flatMap(t=>[[t.started,'開始'],[t.done,'完了']].filter(([at])=>at).map(([at,status])=>({at,status,t}))).sort((a,b)=>b.at-a.at);
    body='<section class="panel"><h2>チームの活動履歴</h2>'+(events.map(({at,status,t})=>'<div class="event"><small>'+esc(dt(at))+'　'+esc(t.owner)+'</small><p>'+esc(t.title)+' · '+status+'</p>'+(status==='完了'?'<button class="link" data-photo="'+esc(t.id)+'">報告写真を見る</button>':'')+'</div>').join('')||'<p class="muted">まだ開始・完了の記録はありません。</p>')+'</section>';
  }else{
    const row=t=>{
      const done=!!t.done,started=!!t.started,mine=t.assignee===model.me.id;
      const tools=done?'<button class="smallbtn" data-photo="'+esc(t.id)+'">報告写真を見る</button>':mine?'<button class="btn" '+(started?'data-report':'data-start')+'="'+esc(t.id)+'">'+(started?'撮影して完了報告':'タスクを開始')+'</button>':'';
      return '<article id="task-'+esc(t.id)+'" class="task '+(highlight===t.id?'focus-task':'')+'"><div class="task-head"><h3>'+esc(t.title)+'</h3><span class="status '+(done?'done':started?'active':'')+'">'+(done?'完了':started?'実行中':'未開始')+'</span></div><p class="muted fine">'+esc(dt(t.due))+' 予定　担当 '+esc(t.owner)+'</p>'+(tools?'<div class="actions">'+tools+'</div>':'')+'</article>';
    };
    const active=items.filter(t=>!t.done),done=items.filter(t=>t.done).sort((a,b)=>b.done-a.done);
    body='<div class="section-head"><h2>未完了 '+active.length+'件</h2>'+act('更新','refresh')+'</div>'+(active.map(row).join('')||'<p class="empty">未完了のタスクはありません。</p>')+(done.length?'<h2>完了 '+done.length+'件</h2>'+done.map(row).join(''):'');
  }
  stage.innerHTML='<button class="link" data-action="home">‹ サービス一覧</button><h1>'+esc(g.name)+'</h1><nav class="tabs" aria-label="サービス内メニュー">'+tabs.map(([id,label])=>'<button data-tab="'+id+'" '+(tab===id?'aria-current="page"':'')+'>'+label+'</button>').join('')+'</nav>'+body;
  if(highlight){document.getElementById('task-'+highlight)?.scrollIntoView({block:'nearest'});}
}
function accountTools(){
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  return '<div class="tools">'+act(pushOn?'通知を停止':'スマホ通知を有効にする',pushOn?'pushOff':'pushOn')+(demo?act('管理者メニュー','adminLogin'):'')+act('ログアウト','logout')+'</div>'+(ios&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches?'<p class="notice">iPhoneは「ホーム画面に追加」してからアプリを開き、通知を有効にしてください。</p>':'');
}
function adminPage(){
  setTitle('管理者');const members=admin.members,teams=admin.teams;
  const accounts=admin.availableAccounts||[];
  const addAccount=accounts.length?'<label id="existingAccountRow">参加コード<select name="accountId"><option value="">新しく発行する</option>'+accounts.map(person=>'<option value="'+esc(person.id)+'">'+esc(person.name)+'（'+esc(person.origin)+'）のコードを使う</option>').join('')+'</select></label>':'';
  const opts=teams.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('');
  stage.innerHTML=(demo?'':'<button class="link" data-action="adminHub">‹ 管理者メニュー</button>')+'<div class="section-head"><h1>'+esc(managedEvent?.name||'ポータル管理')+'</h1>'+act('管理を終了','adminEnd')+'</div><div class="admin-grid"><section class="panel"><h2>タスクを登録</h2><form class="form" id="newTask"><label>サービス<select name="team">'+opts+'</select></label><label>タスク名<input name="title" maxlength="100" required></label><label>担当者<select name="assignee" required></select></label><label>予定日時（日本時間）<input type="datetime-local" name="due" required></label><button class="btn">登録する</button><p class="error"></p></form></section><section class="panel"><h2>チームメンバー</h2><form id="newMember" class="form"><label>メンバー<select name="id"><option value="">新規登録</option>'+members.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('')+'</select></label>'+addAccount+'<label>名前<input name="name" required maxlength="50"></label><fieldset><legend>所属サービス</legend>'+teams.map(g=>'<label class="check"><input type="checkbox" name="team" value="'+esc(g.id)+'">'+esc(g.name)+'</label>').join('')+'</fieldset><label class="check" id="reissueRow" hidden><input type="checkbox" name="reissue">参加コードを再発行（参加する全イベントに適用）</label><button class="btn">メンバーを保存</button><p class="error"></p></form>'+(invite?'<div class="notice">本人用の参加コード（今回のみ表示）<code class="code">'+esc(invite)+'</code></div>':'')+'</section><section class="panel"><h2>サービスを追加</h2><form id="newTeam" class="form"><label>サービス名<input name="name" maxlength="50" required></label><button class="smallbtn">追加する</button><p class="error"></p></form></section></div>';
  const form=$('newTask'),mf=$('newMember');
  const sync=()=>{form.elements.assignee.innerHTML=members.filter(m=>m.teams.includes(form.elements.team.value)).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');form.querySelector('button').disabled=!form.elements.assignee.options.length;};
  sync();form.elements.team.onchange=sync;
  if(mf.elements.accountId)mf.elements.accountId.onchange=()=>{const person=accounts.find(p=>p.id===mf.elements.accountId.value);mf.elements.name.value=person?.name||'';};
  mf.elements.id.onchange=()=>{const m=members.find(x=>x.id===mf.elements.id.value);if(mf.elements.accountId){mf.elements.accountId.value='';mf.elements.accountId.disabled=!!m;$('existingAccountRow').hidden=!!m;}mf.elements.name.value=m?.name||'';for(const c of mf.querySelectorAll('[name=team]'))c.checked=!!m?.teams.includes(c.value);mf.elements.reissue.checked=false;$('reissueRow').hidden=!m;};
}
stage.onsubmit=async e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('button[type=submit],button:not([type])'),v=Object.fromEntries(new FormData(f));b.disabled=true;
  try{
    if(f.id==='adminForm'){
      const events=await api('adminEvents',{pin:v.pin});if(!f.isConnected)return;
      adminEvents=events;adminPin=v.pin;admin=null;invite='';view='adminHub';render();return;
    }
    if(f.id==='createEventForm'){
      const request=f.dataset.request||(f.dataset.request=crypto.randomUUID());
      const added=await api('createEvent',{name:v.name.trim(),pin:adminPin,request});
      if(!f.isConnected)return;
      adminEvents=[...adminEvents.filter(e=>e.id!==added.id),added];render();msg('イベントを作成しました');return;
    }
    if(f.id==='loginForm'){await openPortal(v.code.trim());return;}
    let action,fields;
    if(f.id==='newTask'){action='addTask';fields={...v,due:Date.parse(v.due+':00+09:00'),request:f.dataset.req||(f.dataset.req=crypto.randomUUID())};}
    else if(f.id==='newMember'){action='member';fields={...v,teams:new FormData(f).getAll('team'),reissue:v.reissue==='on'};}
    else{action='addTeam';fields=v;}
    const r=await api(action,{...fields,event:managedEvent?.id||eventId,pin:adminPin});if(!f.isConnected)return;admin=r.state;invite=r.code||'';render();msg('保存しました');
  }catch(err){const line=f.querySelector('.error');if(line)line.textContent=err.message;else msg(err.message);}finally{b.disabled=false;}
};
stage.addEventListener('input',e=>{if(e.target.form?.id==='newTask')delete e.target.form.dataset.req;if(e.target.form?.id==='createEventForm'&&e.target.name==='name')delete e.target.form.dataset.request});
stage.onclick=async e=>{
  const b=e.target.closest('button');if(!b||b.type==='submit'&&b.form)return;
  try{
    if(b.dataset.manageEvent&&adminPin){
      const chosen=adminEvents.find(e=>e.id===b.dataset.manageEvent);if(!chosen)return;
      const version=++authVersion;b.disabled=true;
      const state=await api('adminState',{pin:adminPin,event:chosen.id});
      if(version!==authVersion||!adminPin||view!=='adminHub')return;
      managedEvent=chosen;admin=state;invite='';view='admin';render();return;
    }
    if(b.dataset.event&&access?.events.some(e=>e.id===b.dataset.event)){location.assign(chooseEventUrl(b.dataset.event));return;}
    if(b.dataset.team){team=b.dataset.team;tab='tasks';highlight='';render();return}
    if(b.dataset.tab){tab=b.dataset.tab;highlight='';render();return}
    if(b.dataset.start){b.disabled=true;await api('start',{key,task:b.dataset.start});await fetchState(true);return}
    if(b.dataset.report){await beginReport(b.dataset.report);return}
    if(b.dataset.photo){await viewPhoto(b.dataset.photo);return}
    switch(b.dataset.action){
      case 'retryLogin':await restorePortal();break;
      case 'resetLogin':clearStaff();home();break;
      case 'demoEnter':if(demo){key='demo';await fetchState(true);}break;
      case 'back':case 'home':authVersion++;home();break;
      case 'adminLogin':authVersion++;refreshId++;if(demo){admin=await api('adminState');view='admin';}else{view='adminLogin';}render();break;
      case 'adminHub':authVersion++;admin=null;managedEvent=null;invite='';view='adminHub';render();break;
      case 'adminEnd':authVersion++;admin=null;adminEvents=[];managedEvent=null;adminPin='';invite='';home();break;
      case 'refresh':await fetchState(true);break;
      case 'pushOn':case 'pushOff':b.disabled=true;await setPush(b.dataset.action==='pushOn');render();break;
      case 'logout':b.disabled=true;try{if(!demo)await stopAccountNotifications();}finally{clearStaff();home();}break;
    }
  }catch(err){msg(err.message)}finally{b.disabled=false;}
};
let capture=null;
function stopStream(c){if(c?.stream)c.stream.getTracks().forEach(t=>t.stop());if(c)c.stream=null;$('camera').srcObject=null;}
function closeCamera(){if(capture)stopStream(capture);capture=null;$('shot').removeAttribute('src');if(dialog.open)dialog.close();}
dialog.addEventListener('cancel',e=>{e.preventDefault();if(!capture?.sending)closeCamera()});
$('closeReport').onclick=()=>{if(!capture?.sending)closeCamera()};
function prepareDialog(id,heading){
  closeCamera();const t=model.tasks.find(t=>t.id===id);if(!t)throw Error('タスクが見つかりません。');
  $('reportTitle').textContent=heading;$('reportTask').textContent=t.title;$('cameraStatus').textContent='';
  for(const k of ['camera','shot','shutter','redo','sendReport'])$(k).hidden=true;
  $('closeReport').disabled=false;$('sendReport').disabled=false;dialog.showModal();
  return capture={task:id,stream:null,ticket:'',photo:'',sending:false};
}
async function beginReport(id){
  const c=prepareDialog(id,'完了報告');$('cameraStatus').textContent='カメラの使用を許可してください。';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('HTTPSで開き、カメラの使用を許可してください。');
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
    if(c!==capture){stream.getTracks().forEach(t=>t.stop());return}
    c.stream=stream;$('camera').srcObject=stream;$('camera').hidden=false;await $('camera').play();
    if(c!==capture)return;
    const auth=await api('camera',{key,task:id});if(c!==capture)return;
    c.ticket=auth.ticket;c.expires=auth.expires;$('shutter').hidden=false;$('cameraStatus').textContent='完了した作業を画面に収めてください。';
  }catch(err){if(c===capture){stopStream(c);$('camera').hidden=true;$('redo').hidden=false;$('cameraStatus').textContent=err.name==='NotAllowedError'?'カメラの利用が許可されていません。ブラウザの設定を確認してください。':err.message;}}
}
$('shutter').onclick=()=>{
  const c=capture,v=$('camera');if(!c?.stream||!c.ticket||!v.videoWidth||!v.videoHeight)return;
  if(Date.now()>=c.expires){beginReport(c.task);return}
  const canvas=document.createElement('canvas');const factor=Math.min(1,1080/Math.max(v.videoWidth,v.videoHeight));
  canvas.width=Math.max(1,Math.round(v.videoWidth*factor));canvas.height=Math.max(1,Math.round(v.videoHeight*factor));
  canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);c.photo=canvas.toDataURL('image/jpeg',.72);
  stopStream(c);$('camera').hidden=$('shutter').hidden=true;$('shot').src=c.photo;$('shot').hidden=$('redo').hidden=$('sendReport').hidden=false;
  $('cameraStatus').textContent='この写真をチームの完了報告に添付します。';
};
$('redo').onclick=()=>{if(capture&&!capture.sending)beginReport(capture.task)};
$('sendReport').onclick=async()=>{
  const c=capture;if(!c?.photo||c.sending)return;
  if(Date.now()>=c.expires){$('cameraStatus').textContent='撮影の有効時間を過ぎました。撮り直してください。';$('sendReport').hidden=true;return;}
  c.sending=true;for(const id of ['sendReport','redo','closeReport'])$(id).disabled=true;
  try{await api('finish',{key,task:c.task,ticket:c.ticket,photo:c.photo});closeCamera();await fetchState(true);msg('完了報告を保存しました');}
  catch(err){$('cameraStatus').textContent=err.message;}
  finally{c.sending=false;for(const id of ['sendReport','redo','closeReport'])$(id).disabled=false;}
};
async function viewPhoto(id){
  const c=prepareDialog(id,'完了報告の写真');$('cameraStatus').textContent='読み込み中…';
  try{const photo=await api('photo',{key,task:id});if(c!==capture)return;$('shot').src=photo;$('shot').hidden=false;$('cameraStatus').textContent='';}
  catch(err){if(c===capture)$('cameraStatus').textContent=err.message;}
}
let registration=null;
async function stopAccountNotifications(){
  if(!access||!('serviceWorker' in navigator)||!('PushManager' in window))return;
  const reg=await navigator.serviceWorker.getRegistration('./');
  if(!reg||new URL(reg.scope).pathname!==new URL('./',location.href).pathname)return;
  const sub=await reg.pushManager.getSubscription();if(!sub)return;
  const ids=new Set(access.events.map(e=>e.memberId));
  for(const d of await portalDeviceStore('list')){
    if(!ids.has(d.member))continue;
    const event=d.event||legacyEvent;
    try{await api('unsubscribe',{event,key,endpoint:sub.endpoint,deviceKey:d.deviceKey});}
    catch{ /* 通信が切れていても、この端末の通知資格情報を解除する。 */ }
    await portalDeviceStore('clear',null,event);
  }
  if(!(await portalDeviceStore('list')).length)await sub.unsubscribe();
}
async function setPush(enable){
  if(demo){if(enable)msg('プレビューでは実際の通知を送りません。');return}
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)){if(!enable)return;throw Error('対応ブラウザで開いてください。iPhoneはホーム画面から起動してください。');}
  if(enable&&await Notification.requestPermission()!=='granted')throw Error('通知の許可が必要です。');
  registration=registration||await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;
  let sub=await registration.pushManager.getSubscription();const old=await portalDeviceStore('read',null,eventId);
  if(!enable){
    try{if(sub&&old&&key&&old.member===model?.me.id)await api('unsubscribe',{key,endpoint:sub.endpoint,deviceKey:old.deviceKey});}
    finally{
      if(old?.member===model?.me.id){
        await portalDeviceStore('clear',null,eventId);rememberedDevice=null;
        if(sub&&!(await portalDeviceStore('list')).length)await sub.unsubscribe();
      }
      pushOn=false;
    }return;
  }
  if(!sub){
    const r=await fetch(PORTAL_ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({fn:'getPushKey',args:[]})});
    const j=await r.json();if(!j.ok)throw Error('通知の設定を取得できません。');
    const s=j.result.replace(/-/g,'+').replace(/_/g,'/');const bytes=Uint8Array.from(atob(s+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
    sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
  }
  const deviceKey=old?.member===model.me.id?old.deviceKey:crypto.randomUUID()+crypto.randomUUID();
  const d=await api('subscribe',{key,endpoint:sub.endpoint,deviceKey});rememberedDevice={deviceId:d.id,deviceKey,member:model.me.id,event:eventId};await portalDeviceStore('write',rememberedDevice,eventId);pushOn=true;msg('この端末の通知を有効にしました');
}
window.addEventListener('pagehide',closeCamera);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&capture?.stream){closeCamera();}else if(!document.hidden&&key&&(demo||selectedEvent)&&!admin&&!dialog.open)fetchState()});
setInterval(()=>{if(key&&(demo||selectedEvent)&&!admin&&!dialog.open&&!document.hidden)fetchState()},30000);
if(demo){const n=document.createElement('div');n.className='demo-tag';n.textContent='操作見本 · 架空データ／端末への通知なし';document.body.prepend(n);}
render();if(demo){if(key)fetchState(true);}else if(key)restorePortal();
if(!demo&&'serviceWorker'in navigator)navigator.serviceWorker.getRegistration('./').then(async r=>{
  if(!r||new URL(r.scope).pathname!==new URL('./',location.href).pathname)return;
  registration=r;if(eventId&&await r.pushManager.getSubscription())rememberedDevice=await portalDeviceStore('read',null,eventId);pushOn=!!model&&rememberedDevice?.member===model.me.id;if(model&&!team&&!admin)render();
}).catch(()=>{});
