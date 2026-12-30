// node portal/test-navigation.js  オフラインで日程と管理者メニューの入口を確認する。
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const elements=new Map();
function element(){
  return {hidden:false,isConnected:true,children:[],dataset:{},innerHTML:'',classList:{toggle(){}},
    querySelectorAll(){return [];},querySelector(){return null;},handlers:{},addEventListener(type,fn){this.handlers[type]=fn;},setAttribute(){},removeAttribute(){},
    append(child){this.children.push(child);},replaceChildren(){this.children.forEach(c=>c.isConnected=false);this.children=[];},
    focus(){},scrollIntoView(){},getAttribute(){return null;}};
}
const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
const releaseTag='test-release';
const document={currentScript:{src:'https://fixture.invalid/portal/app.js?v='+releaseTag},getElementById:get,createElement:element,body:element(),addEventListener(){}};
const ctx=vm.createContext({document,window:{addEventListener(){}},navigator:{},setTimeout(){},setInterval(){},
  URL,URLSearchParams,location:new URL('https://fixture.invalid/portal/'),console,Intl,Date,
  localStorage:{getItem(){return '';}}});
const run=script=>vm.runInContext(script,ctx);
run(read('app.js'));
const before=Date.parse('2027-01-01T06:59:59.999+09:00'),after=before+1;
ctx.before=before;ctx.after=after;
assert.equal(run('operationDay(after)-operationDay(before)'),1);
assert.equal(run('dayTime(before)'),'翌 06:59');assert.equal(run('dayTime(after)'),'07:00');
assert.equal(run("taskDay(0)"),'none');
run("selectedDays.set('x',taskDay(before))");
assert.equal(run("daySelector('x',[before,after]).day"),run("taskDay(before)"));
assert.equal(run("daySelector('x',[before,after],taskDay(after)).day"),run("taskDay(after)"));
run('selectedDays.clear()');
assert.ok(get('mealNav').hidden);
ctx.testTasks=[
  {id:'n',title:'深夜の確認',due:before,team:'g',assignee:'u',done:before,owner:'確認用',hasPhoto:true},
  {id:'m',title:'朝番の確認',due:after,team:'g',assignee:'u',owner:'確認用'}
];
run("eventId='event';selectedEvent={name:'テスト'};access={};model={me:{id:'u',name:'確認用'},teams:[{id:'g',name:'サービス'}],tasks:testTasks};team='g';highlight='m';render()");
assert.match(get('main').innerHTML,/朝番の確認/);assert.doesNotMatch(get('main').innerHTML,/深夜の確認/);
run("highlight='';selectedDays.set(staffDayScope(),taskDay(before));render()");
assert.match(get('main').innerHTML,/深夜の確認/);assert.doesNotMatch(get('main').innerHTML,/朝番の確認/);
assert.match(get('main').innerHTML,/data-report-photo="n"/);
run("adminPin='fixture';view='admin';managedEvent={id:'event'};admin={teams:model.teams,tasks:testTasks,reports:[testTasks[0]],members:[]};selectedDays.set(adminDayScope(),taskDay(before))");
assert.match(run("adminTaskDays()"),/深夜の確認/);assert.match(run("adminTaskDays()"),/data-report-photo="n"/);
run("selectedDays.set(adminDayScope(),taskDay(after))");
assert.match(run("adminTaskDays()"),/朝番の確認/);assert.doesNotMatch(run("adminTaskDays()"),/data-report-photo/);
run("syncMealNavigation()");
assert.equal(get('mealNav').hidden,false);
const nav=read('index.html').match(/<nav id="mealNav"[\s\S]*?<\/nav>/)[0];
assert.deepEqual([...nav.matchAll(/data-meal="(\w+)"[\s\S]*?<span>([^<]+)<\/span>/g)].map(m=>m.slice(1)),[
  ['stock','軽食管理'],['proposal','軽食提案'],['results','過去実績'],['orders','卓上注文設定'],['pop','POP設定']]);
run("view='adminHub';managedEvent=null;syncMealNavigation()");assert.equal(get('mealNav').hidden,true);
run("view='admin';managedEvent={id:'event'};syncMealNavigation()");
async function main(){
  const pinInput=get('portalAdminPin'),btn=element();
  pinInput.type='password';pinInput.value='temporary';btn.hasAttribute=()=>false;btn.dataset.action='togglePin';
  const click=()=>get('main').onclick({target:{closest:()=>btn}});
  await click();assert.equal(pinInput.type,'text');await click();assert.equal(pinInput.type,'password');assert.equal(pinInput.value,'temporary');
  for(const pane of ['stock','proposal','results','orders','pop']){
    get('mealNav').onclick({target:{closest:()=>({dataset:{meal:pane}})}});
    const frame=get('mealFrames').children.at(-1),url=new URL(frame.src);
    assert.equal(url.searchParams.get('mealAdmin'),pane);assert.equal(url.searchParams.get('v'),releaseTag);
    assert.equal(url.searchParams.size,2);
    let opened=false;
    frame.contentWindow={location:url,portalMealReady:Promise.resolve(),openPortalMealArea(pin,id){assert.equal(pin,'fixture');assert.equal(id,'event');opened=true;}};
    await frame.onload();assert.ok(opened);assert.ok(get('main').hidden);
  }
  const proposalSource=read('meal-proposal.js');
  const uiElements=new Map(),take=id=>{if(!uiElements.has(id))uiElements.set(id,{});return uiElements.get(id);};
  const calls=[],prompts=[],events=[];
  const sandbox=vm.createContext({app:{querySelector:take},document:{getElementById:take},S:{admin:{pin:'fixture'}},
    esc:String,crypto:require('node:crypto'),Event,window:{confirm:msg=>{prompts.push(msg);return sandbox.accept;},frameElement:{dispatchEvent:e=>events.push(e.type)}},
    render(){},errMsg:e=>e.message,call:async(_,a)=>{calls.push(a);if(sandbox.offline)throw Error('通信エラー');
      return {revision:a.revision+1,approved:a.action==='approveMealPlan',approvedAt:0};}});
  vm.runInContext(proposalSource,sandbox);vm.runInContext('updateProposalPreview=()=>{}',sandbox);
  const report={original:{id:'event'},approved:true,revision:1,draft:{lines:[]},legacyWithdrawal:false};sandbox.report=report;
  assert.match(vm.runInContext('proposalEditor(report)',sandbox),/checked[^>]*>[^<]*チェックを外して取り消し/);
  assert.doesNotMatch(vm.runInContext('proposalEditor(report)',sandbox),/checked disabled/);
  vm.runInContext('bindProposalEditor(report)',sandbox);
  const check=take('approveProposal');check.checked=false;await check.onchange();
  assert.ok(check.checked);assert.equal(calls.length,0);
  sandbox.accept=true;sandbox.offline=true;check.checked=false;await check.onchange();assert.ok(check.checked);
  sandbox.offline=false;check.checked=false;await check.onchange();assert.equal(calls[0].request,calls[1].request);
  assert.equal(calls[1].action,'withdrawMealPlan');assert.equal(calls[1].draft,undefined);assert.equal(report.approved,false);
  check.checked=true;await check.onchange();assert.equal(calls[2].action,'approveMealPlan');assert.equal(report.approved,true);
  assert.deepEqual(events,['portal:published','portal:published']);
  const share=take('mealShare'),notice={};let scrolled=false;
  share.querySelector=()=>notice;share.scrollIntoView=()=>{scrolled=true;};
  const example={grants:{code:{token:require('node:crypto').randomUUID(),code:'fixture'}},accepted:0};
  sandbox.call=async(_,a)=>{assert.equal(a.action,'saveMealPlan');assert.ok(Array.isArray(a.stores));
    return {revision:a.revision+1,approved:false,review:example};};
  await take('saveProposal').onclick();
  assert.ok(scrolled);assert.equal(report.review,example);assert.match(notice.textContent,/提案用URLと承認コード/);
  const mounted=get('mealFrames').children;
  mounted.find(frame=>frame.dataset.pane==='proposal').handlers['portal:published']();
  assert.deepEqual(mounted.filter(frame=>frame.dataset.menuChanged).map(frame=>frame.dataset.pane),['stock','orders','pop']);
  run("adminPin='';view='home';syncMealNavigation()");
  assert.equal(get('mealNav').hidden,true);assert.equal(get('mealFrames').children.length,0);
  console.log('PASS: 年越しの6:59:59／7:00、日程タブ、通知からの選択、管理者の写真と5画面への遷移');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
