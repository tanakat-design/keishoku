// node portal/test-meal-results.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'meal-tools.js'),'utf8');
const tournament={id:'event-a',active:false,days:[{date:'2027-02-10'},{date:'2027-02-11'},{date:'2027-02-12'}]};
const row=(date,name,consumed,expired)=>({date,name,consumed,expired,stock:12,soldOut:''});
let rows=[row('2027-02-11','茶',6,0),row('2027-02-10','茶',4,2),row('2027-02-10','おにぎり',8,1)];
const nodes=new Map(),frame=new EventTarget(),pending=[];
function element(id){
  if(!nodes.has(id))nodes.set(id,{innerHTML:'',isConnected:true,querySelector:element,focus(){}});
  return nodes.get(id);
}
function esc(text){return String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
const ctx=vm.createContext({window:{frameElement:frame},document:{getElementById:element,head:{appendChild(){}},createElement:()=>({})},
  app:element('app'),S:{},portalMealPane:'results',hideBar(){},esc,netMsg:e=>e.message,
  render(){ctx.renderPortalMealLanding();},
  async call(fn,request){
    if(fn==='adminList')return [tournament];
    assert.equal(fn,'portal');assert.equal(request.action,'mealResults');assert.equal(request.event,tournament.id);
    return rows;
  }});
vm.runInContext(source,ctx);
const draw=()=>element('mealResults').innerHTML;
const tick=()=>new Promise(done=>setImmediate(done));
async function main(){
  await ctx.window.openPortalMealArea('fixture',tournament.id);await tick();
  const daily=draw().split('<h2>日別の明細</h2>')[0];
  assert.match(daily,/消費 18個 ／ 期限切れ 3個/);
  assert.match(daily,/2027-02-10[\s\S]*?width:100%[\s\S]*?12個[\s\S]*?width:25%[\s\S]*?3個/);
  assert.match(daily,/2027-02-11[\s\S]*?width:50%[\s\S]*?6個[\s\S]*?width:0%[\s\S]*?0個/);
  assert.match(daily,/2027-02-12[\s\S]*?日次締め未登録/);
  const chart=element('.meal-chart');
  chart.onclick({target:{closest:()=>({dataset:{chartGroup:'name'},getAttribute:()=>'false'})}});
  assert.match(chart.innerHTML,/品目別の実績/);
  assert.match(chart.innerHTML,/茶<\/strong>[\s\S]*?10個[\s\S]*?2個[\s\S]*?おにぎり/);
  // 画面に戻ると現在の締め記録から再生成し、以前の数量は加算しない。
  rows=[row('2027-02-11','<茶>',0,null)];
  frame.dispatchEvent(new Event('portal:reopen'));await tick();
  assert.match(draw(),/記録済みの品目合計　消費 0個 ／ 期限切れ 要確認/);
  assert.match(draw(),/品目別の実績/);assert.match(draw(),/&lt;茶&gt;/);
  assert.doesNotMatch(draw(),/18個|NaN|Infinity|<茶>/);
  rows=[];frame.dispatchEvent(new Event('portal:reopen'));await tick();
  assert.match(draw(),/まだ登録されていません/);assert.doesNotMatch(draw(),/class="meal-chart"/);
  // 古い応答が後から到着しても、新しく選択した画面を上書きしない。
  ctx.call=async(fn)=>fn==='adminList'?[tournament]:new Promise(resolve=>pending.push(resolve));
  frame.dispatchEvent(new Event('portal:reopen'));await tick();
  frame.dispatchEvent(new Event('portal:reopen'));await tick();
  assert.equal(pending.length,2);
  pending[1]([row('2027-02-11','最新',7,1)]);await tick();
  pending[0]([row('2027-02-10','以前',50,1)]);await tick();
  assert.match(draw(),/最新/);assert.doesNotMatch(draw(),/以前/);
  console.log('PASS: 日別・品目別の自動集計、表示切替、再表示時の更新、未登録・未入力・ゼロ、応答の順序');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
