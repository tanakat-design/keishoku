// 既存の大阪軽食アプリの管理機能をポータルの管理者画面から開く。
let selectedMeal='',preferredMeal='',requestSerial=0;
const byId=id=>document.getElementById(id);
const chosenTournament=()=>S.admin.list.find(t=>t.id===selectedMeal);

async function openPortalMealArea(pin,preferred){
  preferredMeal=preferred||'';
  S.admin={pin,list:[]};
  S.today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  await loadMealTournaments(true);
}
async function loadMealTournaments(initial){
  const serial=++requestSerial;
  hideBar();
  app.innerHTML='<p class="empty" role="status">イベントを読み込み中…</p>';
  try{
    const list=await call('adminList',S.admin.pin);
    if(serial!==requestSerial)return;
    S.admin.list=list;
    const wanted=initial?preferredMeal:selectedMeal;
    selectedMeal=list.some(t=>t.id===wanted)?wanted:!wanted&&list.length===1?list[0].id:'';
    S.view='adminList';render();
    if(selectedMeal&&portalMealPane==='proposal')openOsakaApproval(selectedMeal,byId('showProposal'));
  }catch(error){
    if(serial!==requestSerial)return;
    app.innerHTML='<div class="card"><p role="alert">'+esc(netMsg(error))+'</p><button class="btn-sub" id="retryMeal">再読み込み</button></div>';
    byId('retryMeal').onclick=()=>loadMealTournaments(initial);
  }
}
function inventoryControls(t){
  const days=t.days.map(d=>'<li>'+esc(d.date)+'　'+d.items.length+'品目</li>').join('');
  return '<div class="card"><h2>'+esc(t.name)+'</h2>'+(days?'<ul>'+days+'</ul>':'<p>開催日の登録はありません。</p>')
    +'<div class="btns"><button class="btn-sub" id="editStock">在庫・受取便を編集</button><button class="btn-sub" id="editPop">POP設定</button><button class="btn-sub" id="editOrders">注文設定</button></div></div>';
}
function renderPortalMealLanding(){
  const serial=++requestSerial,t=chosenTournament(),list=S.admin.list;
  hideBar();
  const options=list.map(v=>'<option value="'+esc(v.id)+'"'+(v.id===selectedMeal?' selected':'')+'>'+esc(v.name)+(v.active?'':'（非表示）')+'</option>').join('');
  const missing=preferredMeal&&!list.some(v=>v.id===preferredMeal)&&!selectedMeal;
  const empty=missing?'選択中のポータルイベントに対応する軽食データがありません。':'軽食イベントを選択してください。';
  app.innerHTML='<div class="card"><label for="mealSelect">軽食イベント</label><select id="mealSelect"><option value="">選択してください</option>'+options+'</select>'
    +(!list.length?'<p>軽食イベントは未登録です。</p>':!t?'<p>'+empty+'</p>':'')
    +'<div class="btns"><button class="link" id="reloadMeal">最新の情報に更新</button>'
    +(portalMealPane==='stock'?'<button class="link" id="newMeal">軽食イベントを作成</button>':'')+'</div></div>'
    +(t?(portalMealPane==='stock'?inventoryControls(t):portalMealPane==='proposal'?'<div class="card"><h2>'+esc(t.name)+'</h2><button class="btn" id="showProposal">発注案を開く</button></div>':'<div class="card" id="mealResults" aria-live="polite">実績を読み込み中…</div>'):'');
  byId('mealSelect').onchange=e=>{
    selectedMeal=e.target.value;render();
    if(selectedMeal&&portalMealPane==='proposal')openOsakaApproval(selectedMeal,byId('showProposal'));
  };
  byId('reloadMeal').onclick=()=>loadMealTournaments(false);
  if(portalMealPane==='stock'){
    byId('newMeal').onclick=()=>editT(-1);
    if(t){
      const i=list.indexOf(t);
      byId('editStock').onclick=()=>editT(i);
      byId('editPop').onclick=()=>popT(i);
      byId('editOrders').onclick=()=>ordT(i);
    }
  }else if(t&&portalMealPane==='proposal'){
    byId('showProposal').onclick=e=>openOsakaApproval(t.id,e.currentTarget);
  }else if(t)loadMealResults(t.id,serial);
}
function resultNumber(value){return value==null?'要確認':value.toLocaleString('ja-JP');}
function resultTable(rows){
  if(!rows.length)return '<p>このイベントの日次締めはまだ登録されていません。</p>';
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.date))groups.set(row.date,[]);
    groups.get(row.date).push(row);
  }
  const total=key=>rows.every(r=>r[key]!=null)?resultNumber(rows.reduce((sum,r)=>sum+r[key],0))+'個':'要確認';
  const sections=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([date,entries])=>
    '<section><h3>'+esc(date||'日付未設定')+'</h3><div class="result-scroll"><table><thead><tr><th scope="col">品目</th><th scope="col">在庫数</th><th scope="col">消費数</th><th scope="col">期限切れ数</th><th scope="col">在庫切れ時刻</th></tr></thead><tbody>'
    +entries.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td>'+resultNumber(r.stock)+'</td><td>'+resultNumber(r.consumed)+'</td><td>'+resultNumber(r.expired)+'</td><td>'+esc(r.soldOut||'—')+'</td></tr>').join('')+'</tbody></table></div></section>').join('');
  return '<h2>日次締め実績</h2><p>記録済みの品目合計　消費 '+total('consumed')+' ／ 期限切れ '+total('expired')+'</p>'+sections;
}
async function loadMealResults(id,serial){
  const box=byId('mealResults');
  try{
    const rows=await call('portal',{action:'mealResults',pin:S.admin.pin,event:id});
    if(serial===requestSerial&&box.isConnected)box.innerHTML=resultTable(rows);
  }catch(error){
    if(serial!==requestSerial||!box.isConnected)return;
    box.innerHTML='<p role="alert">'+esc(netMsg(error))+'</p><button class="btn-sub">再読み込み</button>';
    box.querySelector('button').onclick=()=>render();
  }
}
const style=document.createElement('style');
style.textContent='.wrap{max-width:1140px}.result-scroll{overflow-x:auto}.result-scroll table{font-size:.9rem;width:100%;border-collapse:collapse}.result-scroll td,.result-scroll th{padding:.55rem;text-align:right;border-bottom:1px solid #e4dbd4;white-space:nowrap}.result-scroll th:first-child{text-align:left;white-space:normal;min-width:6em}.result-scroll thead{background:#faeee6}';
document.head.appendChild(style);
Object.assign(window,{openPortalMealArea,renderPortalMealLanding});
