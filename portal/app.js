'use strict';
const $=id=>document.getElementById(id);
const stage=$('main'), dialog=$('reportDialog'), search=new URLSearchParams(location.search);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demo=window.PORTAL_DEMO||null;
const legacyEvent='osaka-existing';
let eventId=demo?legacyEvent:(search.get('event') || (search.has('task')||search.has('team')?legacyEvent:''));
const api=(action,data={})=>demo?demo.call(action,data):portalCall(action,{event:eventId,...data});
const memberStore='osakaEventSessionV2';
let entry=null,entryCode='',expiryTimer;
const safeStore={
  get(k){try{return localStorage.getItem(k)||'';}catch{return '';}},
  put(k,v){try{if(v)localStorage.setItem(k,v);else localStorage.removeItem(k);}catch{}}
};
let key=demo?'demo':safeStore.get(memberStore),access=null,selectedEvent=null,model=null;
let team=search.get('team')||'', highlight=search.get('task')||'', tab='tasks';
let adminPin='',admin=null,adminEvents=[],managedEvent=null,invite='',noticeTimer,refreshId=0,view='home',pushOn=false;
let rememberedDevice=null,authVersion=0,loading=!!key&&!demo,loadError='';
function chooseEventUrl(id){const url=new URL(location.href);url.search='';url.hash='';if(id)url.searchParams.set('event',id);return url.href;}
function eventBack(){return '<button class="link event-back" data-action="logout">‹ ログアウトしてイベントを変更</button>';}
function cards(events,attribute){
  return events.map(e=>'<button class="service-card" '+attribute+'="'+esc(e.id)+'"><strong>'+esc(e.name)+'</strong><span></span><span class="arrow" aria-hidden="true">›</span></button>').join('');
}
function managementHub(){
  setTitle('管理者');
  const past=adminEvents.filter(e=>e.ended||(e.endAt&&Date.now()>=e.endAt));
  stage.innerHTML='<div class="section-head"><h1>管理者メニュー</h1>'+act('管理を終了','adminEnd')+'</div>'
    +'<section class="panel"><h2>イベントを作成</h2><form id="createEventForm" class="form"><label>イベント名<input name="name" maxlength="80" required></label><label>終了日時（日本時間）<input name="end" type="datetime-local" required></label><button class="btn">作成する</button><p class="error" role="alert"></p></form></section>'
    +'<section class="service"><h2>イベント管理</h2>'+(cards(adminEvents.filter(e=>!past.includes(e)),'data-manage-event')||'<p>開催予定のイベントはありません。</p>')+'</section>'
    +(past.length?'<details class="panel"><summary>終了したイベント（'+past.length+'件）</summary>'+cards(past,'data-manage-event')+'</details>':'');
}
function clearStaff(){
  clearTimeout(expiryTimer);entry=null;entryCode='';safeStore.put(memberStore,'');key='';access=null;model=null;selectedEvent=null;loadError='';loading=false;
  refreshId++;authVersion++;closeCamera();
}
function enterSession(result,secret){
  const event=result.events.find(e=>e.id===eventId)||result.events[0];
  if(!event){clearStaff();render();msg('このイベントは終了しました。');return;}
  if(event.id!==eventId){team='';highlight='';history.replaceState(null,'',chooseEventUrl(event.id));}
  eventId=event.id;selectedEvent=event;access=result;key=secret;safeStore.put(memberStore,secret);
  entry=null;entryCode='';loading=false;loadError='';view='home';render();
  clearTimeout(expiryTimer);
  function checkEnd(){
    if(selectedEvent!==event||!event.endAt)return;
    const left=event.endAt-Date.now();
    if(left>0){expiryTimer=setTimeout(checkEnd,Math.min(left,2147483647));return;}
    clearStaff();home();msg('このイベントは終了しました。');
  }
  checkEnd();
}
async function openPortal(secret){
  const version=++authVersion,result=await api('memberEvents',{key:secret});
  if(version!==authVersion)return;
  if(eventId&&result.events.length&&!result.events.some(e=>e.id===eventId)){
    clearStaff();home();return;
  }
  enterSession(result,secret);if(selectedEvent)await fetchState(true);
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
const dayFormat=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'long',day:'numeric',weekday:'short'});
const hourFormat=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayMs=24*60*60*1000,cutoffMs=7*60*60*1000,jstMs=9*60*60*1000;
function operationDay(at){
  return Math.floor((at+jstMs-cutoffMs)/dayMs);
}
function dayTime(at){
  const nextMorning=(at+jstMs)%dayMs<cutoffMs;
  return (nextMorning?'翌 ':'')+hourFormat.format(at);
}
const selectedDays=new Map();
const taskDay=at=>at?String(operationDay(at)):'none';
const tabDateFormat=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',weekday:'short'});
const dateLabel=day=>day==='none'?'日時未設定':tabDateFormat.format(Number(day)*dayMs);
function daySelector(scope,times,preferred){
  const days=[...new Set(times.map(taskDay))].sort((a,b)=>a==='none'?1:b==='none'?-1:Number(a)-Number(b));
  const today=operationDay(Date.now());
  const day=[preferred,selectedDays.get(scope),String(today)].find(value=>days.includes(value))
    ??days.find(value=>value!=='none'&&Number(value)>today)??days.filter(value=>value!=='none').pop()??days[0];
  const tabs=days.map(value=>'<button type="button" role="tab" data-day="'+value+'" aria-selected="'+(day===value)+'" tabindex="'+(day===value?'0':'-1')+'" id="day-tab-'+value+'" aria-controls="day-content">'+esc(dateLabel(value))+'</button>').join('');
  return {day,tabs:tabs?'<div role="tablist" aria-label="タスクの日程" class="day-tabs" data-day-scope="'+esc(scope)+'">'+tabs+'</div>':'',
    panel:day?' id="day-content" role="tabpanel" aria-labelledby="day-tab-'+day+'"':''};
}
function staffDayScope(){return JSON.stringify([eventId,team,tab]);}
function adminDayScope(){return JSON.stringify(['admin',managedEvent.id]);}
function wrapDayList(selection,content){return selection.tabs+'<div'+selection.panel+'>'+content+'</div>';}
function dailySections(items,timeOf,card,newestFirst=false){
  const groups=new Map(),unscheduled=[];
  const sorted=items.slice().sort((a,b)=>(timeOf(a)-timeOf(b))*(newestFirst?-1:1));
  for(const item of sorted){
    const at=timeOf(item);
    if(!at){unscheduled.push(item);continue;}
    const day=operationDay(at);
    if(!groups.has(day))groups.set(day,[]);
    groups.get(day).push(item);
  }
  const section=(label,rows)=>'<section class="day-group"><h3 class="day-heading">'+esc(label)+'</h3>'+rows.map(card).join('')+'</section>';
  const days=Array.from(groups,([day,rows])=>section(dayFormat.format(day*dayMs),rows));
  if(unscheduled.length)days.push(section('日時未設定',unscheduled));
  return days.join('');
}
function reportFigure(t){
  return '<figure class="report-photo" data-report-photo="'+esc(t.id)+'"><img hidden alt="'+esc(t.title)+'の完了報告写真"><figcaption>写真を読み込み中…</figcaption></figure>';
}
let photoObserver=null,photoScope='',photoCache=new Map();
function mountReportPhotos(){
  photoObserver?.disconnect();photoObserver=null;
  const asAdmin=view==='admin'&&!!managedEvent&&!!adminPin;
  const event=asAdmin?managedEvent.id:eventId;
  const scope=asAdmin?'admin:'+authVersion+':'+event:model&&!adminPin&&view==='home'?'staff:'+authVersion+':'+event+':'+model.me.id+':'+team:'';
  if(scope!==photoScope){photoScope=scope;photoCache=new Map();}
  const figures=stage.querySelectorAll('[data-report-photo]');
  if(!figures.length)return;
  const cache=photoCache,credentials=asAdmin?{pin:adminPin,event}:{key,event};
  const queue=[];let loadingCount=0;
  function failed(figure){
    const caption=figure.querySelector('figcaption'),img=figure.querySelector('img');
    img.hidden=true;caption.hidden=false;caption.textContent='写真を読み込めませんでした。 ';
    const retry=document.createElement('button');retry.type='button';retry.className='link';retry.textContent='再読み込み';
    retry.onclick=()=>{caption.textContent='写真を読み込み中…';queue.push(figure);pump();};caption.append(retry);
  }
  async function load(figure){
    const id=figure.dataset.reportPhoto;
    let request=cache.get(id);
    if(!request){
      request=api(asAdmin?'adminPhoto':'photo',{...credentials,task:id});cache.set(id,request);
      if(cache.size>20)cache.delete(cache.keys().next().value);
    }
    try{
      const src=await request;
      if(!figure.isConnected||cache!==photoCache)return;
      const img=figure.querySelector('img');
      img.onerror=()=>{cache.delete(id);failed(figure);};
      img.src=src;img.hidden=false;figure.querySelector('figcaption').hidden=true;
    }catch{
      if(cache.get(id)===request)cache.delete(id);
      if(figure.isConnected&&cache===photoCache)failed(figure);
    }
  }
  function pump(){
    while(loadingCount<2&&queue.length){
      const figure=queue.shift();if(!figure.isConnected||cache!==photoCache)continue;
      loadingCount++;load(figure).finally(()=>{loadingCount--;pump();});
    }
  }
  if('IntersectionObserver' in window){
    photoObserver=new IntersectionObserver((entries,observer)=>{
      for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);queue.push(entry.target);}
      pump();
    },{rootMargin:'300px'});
    figures.forEach(figure=>photoObserver.observe(figure));
  }else{queue.push(...figures);pump();}
}
function msg(text){$('alert').textContent=text;$('alert').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('alert').hidden=true,4500)}
function act(label,id,primary=false){return '<button type="button" class="'+(primary?'btn':'smallbtn')+'" data-action="'+id+'">'+label+'</button>'}
function errorLine(text){return '<p class="error" role="alert">'+esc(text)+'</p>'}
function home(){team='';highlight='';view='home';tab='tasks';render()}
$('brand').onclick=()=>{if(dialog.open)return;if(adminPin||admin){returnFromMeals();view=demo?'admin':'adminHub';managedEvent=null;invite='';render();}else home()};
function setTitle(text){$('identity').textContent=text;document.title='大阪サービスポータル'}
async function fetchState(show=false){
  if(!key||(!demo&&!selectedEvent)||adminPin||view==='adminLogin')return;const userKey=key,id=++refreshId;
  try{const data=await api('state',{key:userKey});if(id!==refreshId||key!==userKey||adminPin||view==='adminLogin')return;
    if(model&&JSON.stringify(model)===JSON.stringify(data)&&!show)return;
    model=data;if(!demo&&!rememberedDevice&&'indexedDB' in window)rememberedDevice=await portalDeviceStore('read',null,eventId).catch(()=>null);
    if(id!==refreshId||key!==userKey)return;
    if(!demo)pushOn=rememberedDevice?.member===model.me.id;const lost=team&&!data.teams.some(g=>g.id===team);if(lost){team='';tab='tasks';closeCamera();}
    if(!dialog.open&&tab!=='food'||show||lost)render();
  }catch(err){
    if(id!==refreshId||key!==userKey||adminPin||view==='adminLogin')return;
    if(/参加コード|イベントは終了/.test(err.message)){clearStaff();render();msg(err.message);}
    else if(err.message.includes('参加していません')){model=null;await restorePortal();}
    else if(!model){loadError=err.message;render();}
    else if(show)msg(err.message);
  }
}
const mealRelease=new URL(document.currentScript?.src||location.href,location.href).searchParams.get('v');
const mealLabels={stock:'軽食管理',proposal:'軽食提案',results:'過去実績',orders:'卓上注文設定',pop:'POP設定'};
let mealPane='',mealContext=null;
function syncMealNavigation(){
  const allowed=Boolean(adminPin&&managedEvent&&view==='admin');
  if(!allowed||mealContext!==(managedEvent?.id||'')){
    $('mealFrames').replaceChildren();mealPane='';mealContext=managedEvent?.id||'';
  }
  $('mealNav').hidden=!allowed;
  document.body.classList.toggle('meal-admin',allowed);
  stage.hidden=Boolean(allowed&&mealPane);
  $('mealWorkspace').hidden=!stage.hidden;
  for(const b of $('mealNav').querySelectorAll('button')){
    if(b.dataset.meal===mealPane)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  }
}
function returnFromMeals(){
  mealPane='';syncMealNavigation();
}
$('mealBack').onclick=returnFromMeals;
$('mealNav').onclick=e=>{
  const pane=e.target.closest('[data-meal]')?.dataset.meal;
  if(!Object.hasOwn(mealLabels,pane)||!adminPin||(view!=='admin'||!managedEvent))return;
  mealPane=pane;syncMealNavigation();
  const title=mealLabels[pane],frames=$('mealFrames');
  $('mealTitle').textContent=managedEvent.name+' ／ '+title;
  $('mealBack').textContent=managedEvent?'‹ イベント管理に戻る':'‹ 管理者メニューに戻る';
  $('mealStatus').textContent='';
  for(const other of frames.children)other.hidden=other.dataset.pane!==pane;
  const existing=frames.querySelector('[data-pane="'+pane+'"]');
  if(existing){
    if(pane==='results'||existing.dataset.menuChanged){delete existing.dataset.menuChanged;existing.dispatchEvent(new Event('portal:reopen'));}
    return;
  }
  const url=new URL('../index.html',location.href);url.searchParams.set('mealAdmin',pane);
  if(mealRelease)url.searchParams.set('v',mealRelease);
  const frame=document.createElement('iframe');frame.dataset.pane=pane;frame.title=title;
  frame.onload=async()=>{
    if(!frame.isConnected||!adminPin)return;
    try{
      const child=frame.contentWindow;
      if(child.location.href!==url.href||!child.portalMealReady)throw Error();
      await child.portalMealReady;
      if(!frame.isConnected||!adminPin||child.location.href!==url.href)return;
      await child.openPortalMealArea(adminPin,mealContext);
    }catch{
      if(!frame.isConnected)return;
      frame.remove();
      if(mealPane===pane)$('mealStatus').textContent='画面を開けませんでした。下の「'+title+'」を押して再読み込みしてください。';
    }
  };
  frame.addEventListener('portal:published',()=>{
    if(!frame.isConnected||!adminPin||!managedEvent)return;
    for(const sibling of [...frames.children])if(sibling!==frame&&['stock','orders','pop'].includes(sibling.dataset.pane)){
      sibling.dataset.menuChanged='1';
    }
  });
  frame.src=url.href;frames.append(frame);
};
function render(){renderPage();syncMealNavigation();mountReportPhotos();}
function renderPage(){
  if(view==='adminLogin'){
    setTitle('管理者');
    stage.innerHTML='<div class="login panel"><h1>管理者ログイン</h1><form id="adminForm" class="form"><label>軽食アプリの管理者PIN<input id="portalAdminPin" type="password" inputmode="numeric" name="pin" required></label><button type="button" class="link pin-toggle" data-action="togglePin" aria-controls="portalAdminPin" aria-pressed="false">PINを表示</button><button class="btn">ログイン</button><p id="formError" class="error" role="alert"></p></form><button class="link" data-action="back">戻る</button></div>';return;
  }
  if(adminPin&&view==='adminHub'){managementHub();return;}
  if(admin&&view==='admin'){adminPage();return;}
  if(!demo && (loading||(key&&loadError&&!access))){
    setTitle('');stage.innerHTML='<section class="panel login"><h1>サービスポータルログイン</h1>'+(loadError?errorLine(loadError)+act('再読み込み','retryLogin')+act('ログイン画面に戻る','resetLogin'):'<p>ログインを確認しています…</p>')+'</section>';return;
  }
  if(!demo&&!access){
    setTitle('');
    if(entry){
      stage.innerHTML='<section class="login panel"><p class="event-name">'+esc(entry.event.name)+'</p><h1>スタッフ登録</h1><form id="joinForm" class="form"><label>あなたの名前<input name="name" maxlength="50" autocomplete="name" required></label><label>担当サービス<select name="team" required>'+entry.teams.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>').join('')+'</select></label><button class="btn">登録して入る</button><p class="error" role="alert"></p></form>'+act('コード入力に戻る','resetLogin')+'</section>';return;
    }
    stage.innerHTML='<div class="login panel"><h1>サービスポータルログイン</h1><form id="loginForm" class="form"><label>イベントコード<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label><button class="btn">次へ</button><p role="alert" class="error">'+esc(loadError)+'</p></form><button class="link" data-action="adminLogin">管理者メニュー</button></div>';return;
  }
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
    const selection=daySelector(staffDayScope(),events.map(e=>e.at));
    body='<section class="panel"><h2>チームの活動履歴</h2>'+wrapDayList(selection,dailySections(events.filter(e=>taskDay(e.at)===selection.day),e=>e.at,({at,status,t})=>'<article class="event"><small>'+esc(dayTime(at))+'　'+esc(t.owner)+'</small><p>'+esc(t.title)+' · '+status+'</p>'+(status==='完了'?reportFigure(t):'')+'</article>',true)||'<p class="muted">まだ開始・完了の記録はありません。</p>')+'</section>';
  }else{
    const row=t=>{
      const done=!!t.done,started=!!t.started,mine=t.assignee===model.me.id;
      const tools=done?reportFigure(t):mine?'<button class="btn" '+(started?'data-report':'data-start')+'="'+esc(t.id)+'">'+(started?'撮影して完了報告':'タスクを実行')+'</button>':'';
      return '<article id="task-'+esc(t.id)+'" class="task '+(highlight===t.id?'focus-task':'')+'"><div class="task-head"><h4>'+esc(t.title)+'</h4><span class="status '+(done?'done':started?'active':'')+'">'+(done?'完了':started?'実行中':'未開始')+'</span></div><p class="muted fine">'+(t.due?esc(dayTime(t.due))+' 予定　担当 '+esc(t.owner):'サービス一覧の「実行テストを開く」から担当できます。')+'</p>'+(tools?'<div class="actions">'+tools+'</div>':'')+'</article>';
    };
    const target=highlight&&items.find(t=>t.id===highlight);
    const selection=daySelector(staffDayScope(),items.map(t=>t.due),target?taskDay(target.due):undefined);
    const visible=items.filter(t=>taskDay(t.due)===selection.day);
    const remaining=visible.filter(t=>!t.done).length;
    body='<div class="section-head"><h2>タスク日程</h2>'+act('更新','refresh')+'</div><p class="muted fine">朝7時切替　·　選択日の未完了 '+remaining+'件</p>' +wrapDayList(selection,dailySections(visible,t=>t.due,row)||'<p class="empty">タスクはまだありません。</p>');
  }
  stage.innerHTML='<button class="link" data-action="home">‹ サービス一覧</button><h1>'+esc(g.name)+'</h1><nav class="tabs" aria-label="サービス内メニュー">'+tabs.map(([id,label])=>'<button data-tab="'+id+'" '+(tab===id?'aria-current="page"':'')+'>'+label+'</button>').join('')+'</nav>'+body;
  if(highlight){document.getElementById('task-'+highlight)?.scrollIntoView({block:'nearest'});}
}
function accountTools(){
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const queued=model.trial&&model.tasks.find(t=>t.assignee===model.me.id&&!t.done);
  const test=model.trial?'<section class="panel"><h2>テストタスク</h2>'+act(queued?'自分のテストタスクを開く':'実行テストを開く','openTrialTask',true)+(queued?'<p>'+esc(dt(queued.due))+' 予定。通知をタップすると、このタスクを開きます。</p>':pushOn?act('2分後にテスト通知を受け取る','scheduleTrial',true):'<p>予定通知も試す場合は、このスマホの通知を有効にしてください。</p>')+'</section>':'';
  return '<div class="tools">'+act(pushOn?'通知を停止':'スマホ通知を有効にする',pushOn?'pushOff':'pushOn')+act('タスク音を試聴','previewTone')+(demo?act('管理者メニュー','adminLogin'):'')+act('ログアウト','logout')+'</div>'+test+(ios&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches?'<p class="notice">iPhoneは「ホーム画面に追加」してからアプリを開き、通知を有効にしてください。</p>':'');

}
function adminReportList(day){
  const reports=(admin.reports||[]).filter(t=>taskDay(t.done)===day),teams=new Map(admin.teams.map(t=>[t.id,t.name]));
  if(!reports.length)return '<p class="muted">この日程の完了報告はありません。</p>';
  return dailySections(reports,t=>t.done,t=>'<article class="event"><h4>'+esc(t.title)+'</h4><p>'+esc(teams.get(t.team)||'サービス')+'　担当 '+esc(t.owner)+'</p><p class="muted fine">'+(t.started?'実行 '+esc(dt(t.started))+'　':'')+'完了 '+esc(dayTime(t.done))+'</p>'+(t.hasPhoto?reportFigure(t):'<small>写真の登録なし</small>')+'</article>',true);
}
function adminSchedule(day){
  const teams=new Map(admin.teams.map(t=>[t.id,t.name]));
  return dailySections((admin.tasks||[]).filter(t=>taskDay(t.due)===day),t=>t.due,t=>{
    const status=t.done?'完了':t.started?'実行中':'未開始';
    return '<article class="event"><div class="task-head"><h4>'+(t.due?esc(dayTime(t.due))+'　':'')+esc(t.title)+'</h4><span class="status '+(t.done?'done':t.started?'active':'')+'">'+status+'</span></div><p class="muted fine">'+esc(teams.get(t.team)||'サービス')+'　'+esc(t.owner||'担当未定')+'</p></article>';
  })||'<p class="muted">タスクはまだありません。</p>';
}

function adminTaskDays(){
  const times=[...(admin.tasks||[]).map(t=>t.due),...(admin.reports||[]).map(t=>t.done)];
  const selection=daySelector(adminDayScope(),times);
  return '<div class="section-head"><h2>タスク確認</h2>'+act('更新','refreshReports')+'</div><p class="muted fine">朝7時切替（日本時間）</p>'
    +wrapDayList(selection,'<h3>タスク日程</h3>'+adminSchedule(selection.day)+'<h3>完了報告</h3>'+adminReportList(selection.day));
}

function adminPage(){
  setTitle('管理者');const members=admin.members,teams=admin.teams;
  const end=managedEvent?.endAt, closed=end&&Date.now()>=end;
  const localEnd=end?new Date(end+9*3600000).toISOString().slice(0,16):'';
  const eventInfo=managedEvent?'<section class="panel">'+(closed?'<p>このイベントは終了しました。</p>':'<h2>イベントコード</h2><code class="code">'+esc(managedEvent.code?.match(/.{1,4}/g)?.join('-')||'')+'</code>'+act('コードをコピー','copyCode'))+'<form id="endForm" class="form"><label>終了日時（日本時間）<input type="datetime-local" name="end" value="'+esc(localEnd)+'" required></label><button class="smallbtn">終了日時を保存</button><p class="error" role="alert"></p></form></section>':'';
  const opts=teams.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('');
  stage.innerHTML=(demo?'':'<button class="link" data-action="adminHub">‹ 管理者メニュー</button>')+'<div class="section-head"><h1>'+esc(managedEvent?.name||'ポータル管理')+'</h1>'+act('管理を終了','adminEnd')+'</div>'+(managedEvent?'<section class="panel" id="adminTaskDays">'+adminTaskDays()+'</section>':'')+eventInfo+(closed?'':'<div class="admin-grid"><section class="panel"><h2>タスクを登録</h2><form class="form" id="newTask"><label>サービス<select name="team">'+opts+'</select></label><label>タスク名<input name="title" maxlength="100" required></label><label>担当者<select name="assignee" required></select></label><label>予定日時（日本時間）<input type="datetime-local" name="due" required></label><button class="btn">登録する</button><p class="error"></p></form></section><section class="panel"><h2>サービスを追加</h2><form id="newTeam" class="form"><label>サービス名<input name="name" maxlength="50" required></label><button class="smallbtn">追加する</button><p class="error"></p></form></section></div>');
  if(closed)return;
  const form=$('newTask');
  const sync=()=>{form.elements.assignee.innerHTML=members.filter(m=>m.teams.includes(form.elements.team.value)).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');form.querySelector('button').disabled=!form.elements.assignee.options.length;};
  sync();form.elements.team.onchange=sync;

}
stage.addEventListener('keydown',e=>{
  const bar=e.target.closest('[data-day-scope]');
  if(!bar||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  const tabs=[...bar.querySelectorAll('[role="tab"]')],i=tabs.indexOf(e.target);
  if(i<0)return;
  e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
  tabs[next].click();
});
stage.onsubmit=async e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('button[type=submit],button:not([type])'),v=Object.fromEntries(new FormData(f));b.disabled=true;
  try{
    if(f.id==='adminForm'){
      const events=await api('adminEvents',{pin:v.pin});if(!f.isConnected)return;
      adminEvents=events;adminPin=v.pin;admin=null;invite='';view='adminHub';render();return;
    }
    if(f.id==='createEventForm'){
      const request=f.dataset.request||(f.dataset.request=crypto.randomUUID());
      const added=await api('createEvent',{name:v.name.trim(),endAt:Date.parse(v.end+':00+09:00'),pin:adminPin,request});
      if(!f.isConnected)return;
      adminEvents=[...adminEvents.filter(e=>e.id!==added.id),added];render();msg('イベントを作成しました');return;
    }
    if(f.id==='loginForm'){
      const result=await api('eventEntry',{code:v.code});if(!f.isConnected)return;
      entry=result;entryCode=v.code;render();return;
    }
    if(f.id==='joinForm'){
      const label=v.name.trim();
      if(!f.dataset.secret)f.dataset.secret=(crypto.randomUUID()+crypto.randomUUID()).replace(/-/g,'');
      const secret=f.dataset.secret;
      const result=await api('joinEvent',{code:entryCode,key:secret,name:label,team:v.team});
      if(!f.isConnected)return;
      enterSession(result,secret);await fetchState(true);return;
    }
    if(f.id==='endForm'){
      const events=await api('setEnd',{event:managedEvent.id,pin:adminPin,endAt:Date.parse(v.end+':00+09:00')});
      if(!f.isConnected)return;
      adminEvents=events;managedEvent=events.find(e=>e.id===managedEvent.id);render();msg('終了日時を保存しました');return;
    }
    let action,fields;
    if(f.id==='newTask'){action='addTask';fields={...v,due:Date.parse(v.due+':00+09:00'),request:f.dataset.req||(f.dataset.req=crypto.randomUUID())};}
    else{action='addTeam';fields=v;}
    const r=await api(action,{...fields,event:managedEvent?.id||eventId,pin:adminPin});if(!f.isConnected)return;admin=r.state;invite=r.code||'';render();msg('保存しました');
  }catch(err){const line=f.querySelector('.error');if(line)line.textContent=err.message;else msg(err.message);}finally{b.disabled=false;}
};
stage.addEventListener('input',e=>{if(e.target.form?.id==='newTask')delete e.target.form.dataset.req;if(e.target.form?.id==='joinForm')delete e.target.form.dataset.secret;if(e.target.form?.id==='createEventForm')delete e.target.form.dataset.request});
stage.onclick=async e=>{
  const b=e.target.closest('button');if(!b||b.type==='submit'&&b.form)return;
  try{
    if(b.hasAttribute('data-day')){
      const scope=b.closest('[role="tablist"]').dataset.dayScope;
      selectedDays.set(scope,b.dataset.day);highlight='';
      if(view==='admin'){$('adminTaskDays').innerHTML=adminTaskDays();mountReportPhotos();}else render();
      $('day-tab-'+b.dataset.day)?.focus({preventScroll:true});return;
    }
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
    switch(b.dataset.action){
      case 'togglePin':{
        const input=$('portalAdminPin'),show=input.type==='password';
        input.type=show?'text':'password';b.textContent=show?'PINを隠す':'PINを表示';
        b.setAttribute('aria-pressed',String(show));break;
      }
      case 'refreshReports':{
        if(!managedEvent||!adminPin)return;
        b.disabled=true;
        const state=await api('adminState',{pin:adminPin,event:managedEvent.id});if(!b.isConnected)return;
        admin.tasks=state.tasks;admin.reports=state.reports;
        $('adminTaskDays').innerHTML=adminTaskDays();mountReportPhotos();break;
      }
      case 'openTrialTask':{
        b.disabled=true;
        const {task}=await api('openTrialTask',{key});if(!b.isConnected)return;
        await fetchState(true);
        const item=model?.tasks.find(t=>t.id===task);
        if(!item)throw Error('タスクを読み込めませんでした。もう一度開いてください。');
        team=item.team;tab='tasks';highlight=item.id;render();break;
      }
      case 'copyCode':await navigator.clipboard.writeText(managedEvent.code);msg('イベントコードをコピーしました');break;
      case 'retryLogin':await restorePortal();break;
      case 'resetLogin':clearStaff();home();break;
      case 'demoEnter':if(demo){key='demo';await fetchState(true);}break;
      case 'back':case 'home':authVersion++;home();break;
      case 'adminLogin':authVersion++;refreshId++;if(demo){admin=await api('adminState');view='admin';}else{view='adminLogin';}render();break;
      case 'adminHub':authVersion++;admin=null;managedEvent=null;invite='';view='adminHub';render();break;
      case 'adminEnd':authVersion++;admin=null;adminEvents=[];managedEvent=null;adminPin='';invite='';home();break;
      case 'refresh':await fetchState(true);break;
      case 'previewTone':await wakeTaskTone();if(!playTaskTone())throw Error('音量とブラウザの音声設定を確認してください。');break;
      case 'scheduleTrial':{
        b.disabled=true;
        const t=await api('scheduleTrial',{key,deviceId:rememberedDevice?.deviceId,deviceKey:rememberedDevice?.deviceKey});
        await fetchState(true);msg(dt(t.due)+' にテスト通知を予定しました');break;
      }
      case 'pushOn':case 'pushOff':b.disabled=true;if(b.dataset.action==='pushOn')wakeTaskTone().catch(()=>{});await setPush(b.dataset.action==='pushOn');render();break;
      case 'logout':b.disabled=true;try{if(!demo)await stopAccountNotifications();}finally{clearStaff();home();}break;
    }
  }catch(err){msg(err.message)}finally{b.disabled=false;}
};
let capture=null;
function stopStream(c){if(c?.stream)c.stream.getTracks().forEach(t=>t.stop());if(c)c.stream=null;$('camera').srcObject=null;}
function closeCamera(){if(capture)stopStream(capture);capture=null;$('shot').removeAttribute('src');if(dialog.open)dialog.close();}
dialog.addEventListener('cancel',e=>{e.preventDefault();if(!capture?.sending)closeCamera()});
$('closeReport').onclick=()=>{if(!capture?.sending)closeCamera()};
function prepareDialog(t,heading){
  closeCamera();if(!t)throw Error('タスクが見つかりません。');
  $('reportTitle').textContent=heading;$('reportTask').textContent=t.title;$('cameraStatus').textContent='';
  for(const k of ['camera','shot','shutter','redo','sendReport'])$(k).hidden=true;
  $('closeReport').disabled=false;$('sendReport').disabled=false;dialog.showModal();
  return capture={task:t.id,stream:null,ticket:'',photo:'',sending:false};
}
async function beginReport(id){
  const c=prepareDialog(model.tasks.find(t=>t.id===id),'完了報告');$('cameraStatus').textContent='カメラの使用を許可してください。';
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
let taskAudio=null;
async function wakeTaskTone(){
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  taskAudio=taskAudio||new Audio();
  if(taskAudio.state!=='running')await taskAudio.resume();
}
function playTaskTone(){
  if(taskAudio?.state!=='running')return false;
  // 軽食の鈴と聞き分けやすい、短い2打と長い1打の電子音。
  for(const [offset,hz,length] of [[0,520,.08],[.14,520,.08],[.30,820,.21]]){
    const start=taskAudio.currentTime+offset,osc=taskAudio.createOscillator(),gain=taskAudio.createGain();
    osc.type='triangle';osc.frequency.value=hz;
    gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(.16,start+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,start+length);osc.connect(gain);gain.connect(taskAudio.destination);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};osc.start(start);osc.stop(start+length+.01);
  }
  return true;
}
document.addEventListener('pointerdown',()=>{if(pushOn&&taskAudio?.state!=='running')wakeTaskTone().catch(()=>{});},{passive:true});
navigator.serviceWorker?.addEventListener('message',e=>{
  if(e.data?.kind!=='taskTone'||!e.ports[0])return;
  let played=false;
  try{
    if(!document.hidden&&document.hasFocus()&&pushOn&&model?.me.id===e.data.member&&eventId===e.data.event){
      played=playTaskTone();if(!dialog.open)fetchState();
    }
  }finally{e.ports[0].postMessage(played);}
});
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
// 開いたまま朝7時になったら、自動選択中の日程を切り替える。
let shownBusinessDay=operationDay(Date.now());
function checkBusinessDay(){
  const day=operationDay(Date.now());
  if(day===shownBusinessDay||document.hidden||dialog.open)return;
  shownBusinessDay=day;
  if(view==='admin'&&managedEvent&&$('adminTaskDays')){
    $('adminTaskDays').innerHTML=adminTaskDays();mountReportPhotos();
  }else if(view==='home'&&model&&team&&tab!=='food')render();
}
function waitForDayChange(){
  const now=Date.now(),next=(operationDay(now)+1)*dayMs-jstMs+cutoffMs;
  setTimeout(()=>{checkBusinessDay();waitForDayChange();},Math.max(1,next-now));
}
waitForDayChange();
document.addEventListener('visibilitychange',checkBusinessDay);
window.addEventListener('pagehide',closeCamera);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&capture?.stream){closeCamera();}else if(!document.hidden&&key&&(demo||selectedEvent)&&!admin&&!dialog.open)fetchState()});
setInterval(()=>{if(key&&(demo||selectedEvent)&&!admin&&!dialog.open&&!document.hidden)fetchState()},30000);
if(demo){const n=document.createElement('div');n.className='demo-tag';n.textContent='操作見本 · 架空データ／端末への通知なし';document.body.prepend(n);}
render();if(demo){if(key)fetchState(true);}else if(key)restorePortal();
if(!demo&&'serviceWorker'in navigator)navigator.serviceWorker.getRegistration('./').then(async r=>{
  if(!r||new URL(r.scope).pathname!==new URL('./',location.href).pathname)return;
  registration=r;if(eventId&&await r.pushManager.getSubscription())rememberedDevice=await portalDeviceStore('read',null,eventId);pushOn=!!model&&rememberedDevice?.member===model.me.id;if(model&&!team&&!admin)render();
}).catch(()=>{});
