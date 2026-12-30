// 既存の大阪軽食アプリの管理機能をポータルの管理者画面から開く。
let selectedMeal='',preferredMeal='',requestSerial=0;
let chartGroup='date';
const byId=id=>document.getElementById(id);
const chosenTournament=()=>S.admin.list.find(t=>t.id===selectedMeal);

async function openPortalMealArea(pin,preferred){
  preferredMeal=preferred||'';
  S.admin={pin,list:[]};
  S.today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  if(['stock','results','orders','pop'].includes(portalMealPane))window.frameElement?.addEventListener('portal:reopen',refreshMealArea);
  await loadMealTournaments(true);
}
function refreshMealArea(){
  const editing=portalMealPane==='stock'&&S.view==='adminEdit'&&S.form;
  if(editing){
    readForm();
    const values=f=>JSON.stringify(fromForm(f),(key,v)=>key==='stock'?String(v):v);
    if(values(S.form)!==values(toForm(chosenTournament()))){
      if(!byId('refreshApprovedStock')){
        app.insertAdjacentHTML('afterbegin','<div class="card" role="status">承認済みの在庫が更新されました。<button class="btn-sub" id="refreshApprovedStock">編集内容を破棄して最新の在庫を開く</button></div>');
        byId('refreshApprovedStock').onclick=()=>loadMealTournaments(false,true);
      }
      return;
    }
  }
  return loadMealTournaments(false,!!editing);
}
async function loadMealTournaments(initial,reopenStock=false){
  const serial=++requestSerial;
  hideBar();
  app.innerHTML='<p class="empty" role="status">イベントを読み込み中…</p>';
  try{
    const tournament=await call('portal',{action:'mealContext',pin:S.admin.pin,event:preferredMeal});
    const list=[tournament];
    if(serial!==requestSerial)return;
    S.admin.list=list;
    selectedMeal=preferredMeal;
    S.view='adminList';render();
    if(reopenStock)editT(0);
    if(portalMealPane==='proposal')await openOsakaApproval(selectedMeal,byId('showProposal'));
    if(portalMealPane==='orders')await ordT(0);
    if(portalMealPane==='pop')await popT(0);
  }catch(error){
    if(serial!==requestSerial)return;
    app.innerHTML='<div class="card"><p role="alert">'+esc(netMsg(error))+'</p><button class="btn-sub" id="retryMeal">再読み込み</button></div>';
    byId('retryMeal').onclick=()=>loadMealTournaments(initial,reopenStock);
  }
}
function inventoryControls(t){
  const days=t.days.map(d=>'<li>'+esc(d.date)+'　'+d.items.length+'品目</li>').join('');
  return '<div class="card"><h2>'+esc(t.name)+'</h2>'+(days?'<ul>'+days+'</ul>':'<p>開催日の登録はありません。</p>')
    +'<div class="btns"><button class="btn-sub" id="editStock">在庫・受取便を編集</button></div></div>';
}
function renderPortalMealLanding(){
  const serial=++requestSerial,t=chosenTournament(),list=S.admin.list;
  hideBar();
  if(!t){app.innerHTML='<p>管理者メニューでイベントを選択してください。</p>';return;}
  const retry='<button class="btn-sub" id="reloadMeal">最新の情報に更新</button>';
  const reopen=(label,id)=>'<div class="card"><button class="btn" id="'+id+'">'+label+'</button></div>';
  const contents=portalMealPane==='stock'?inventoryControls(t):portalMealPane==='proposal'?reopen('発注案を開く','showProposal'):
    portalMealPane==='orders'?reopen('卓上注文設定を開く','showOrders'):portalMealPane==='pop'?reopen('POP設定を開く','showPop'):
    '<div class="card" id="mealResults" aria-live="polite">実績を読み込み中…</div>';
  app.innerHTML=contents+retry;
  byId('reloadMeal').onclick=()=>loadMealTournaments(false);
  if(portalMealPane==='stock'){
    byId('editStock').onclick=()=>editT(0);
  }else if(portalMealPane==='orders'){byId('showOrders').onclick=()=>ordT(0);
  }else if(portalMealPane==='pop'){byId('showPop').onclick=()=>popT(0);
  }else if(t&&portalMealPane==='proposal'){
    byId('showProposal').onclick=e=>openOsakaApproval(t.id,e.currentTarget);
  }else if(t)loadMealResults(t.id,serial);
}
function resultNumber(value){return value==null?'要確認':value.toLocaleString('ja-JP');}
const graphMetrics=[['consumed','消費数'],['expired','期限切れ数']];
function sumResultCounts(rows,key){
  if(!rows.length||rows.some(r=>!Number.isSafeInteger(r[key])||r[key]<0))return null;
  return rows.reduce((total,r)=>total+r[key],0);
}
function groupResults(rows,key){
  const groups=new Map();
  for(const row of rows){
    const name=row[key]||'';
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(row);
  }
  return groups;
}
function resultGraph(rows,dates,scheduledDates){
  const byDate=chartGroup==='date';
  const groups=byDate?new Map(dates):groupResults(rows,'name');
  if(byDate)for(const date of scheduledDates)if(date&&!groups.has(date))groups.set(date,[]);
  const series=Array.from(groups,([label,items])=>({
    label,recorded:items.length>0,consumed:sumResultCounts(items,'consumed'),expired:sumResultCounts(items,'expired')
  }));
  series.sort((a,b)=>{
    if(!byDate&&a.consumed!==b.consumed)return (b.consumed??-1)-(a.consumed??-1);
    return Number(!a.label)-Number(!b.label)||a.label.localeCompare(b.label,'ja',{numeric:true});
  });
  const peak=series.reduce((max,g)=>Math.max(max,g.consumed??0,g.expired??0),0);
  const bars=series.map(g=>{
    const label=g.label||(byDate?'日付未設定':'品目未設定');
    const values=graphMetrics.map(([key,name])=>{
      const n=g[key];
      const value=n===null?'要確認':resultNumber(n)+'個';
      const width=n&&peak?100*n/peak:0;
      return '<div class="meal-bar-line"><dt class="meal-sr">'+name+'</dt><dd><span class="meal-track" aria-hidden="true"><i class="meal-fill '+key+'" style="width:'+width+'%"></i></span><span class="meal-bar-number">'+value+'</span></dd></div>';
    }).join('');
    return '<li><strong>'+esc(label)+'</strong>'+(g.recorded?'<dl>'+values+'</dl>':'<span class="meal-no-close">日次締め未登録</span>')+'</li>';
  }).join('');
  const metricKey=graphMetrics.map(([key,name])=>'<span><i class="meal-swatch '+key+'" aria-hidden="true"></i>'+name+'</span>').join('');
  const choices=[['date','日別'],['name','品目別']].map(([key,label])=>'<button type="button" data-chart-group="'+key+'" aria-pressed="'+(chartGroup===key)+'">'+label+'</button>').join('');
  return '<div class="meal-chart-head"><h3>消費数と期限切れ数</h3><div class="meal-chart-choices" role="group" aria-label="グラフの集計単位">'+choices+'</div></div>'
    +'<div class="meal-legend">'+metricKey+'</div><ul class="meal-bars" aria-label="'+(byDate?'日別':'品目別')+'の実績">'+bars+'</ul>';
}
function resultTable(rows,dates,scheduledDates){
  if(!rows.length)return '<p>このイベントの日次締めはまだ登録されていません。</p>';
  const total=key=>{const n=sumResultCounts(rows,key);return n==null?'要確認':resultNumber(n)+'個';};
  const sections=[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,entries])=>
    '<section><h3>'+esc(date||'日付未設定')+'</h3><div class="result-scroll"><table><thead><tr><th scope="col">品目</th><th scope="col">在庫数</th><th scope="col">消費数</th><th scope="col">期限切れ数</th><th scope="col">在庫切れ時刻</th></tr></thead><tbody>'
    +entries.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td>'+resultNumber(r.stock)+'</td><td>'+resultNumber(r.consumed)+'</td><td>'+resultNumber(r.expired)+'</td><td>'+esc(r.soldOut||'—')+'</td></tr>').join('')+'</tbody></table></div></section>').join('');
  return '<h2>日次締め実績</h2><p>記録済みの品目合計　消費 '+total('consumed')+' ／ 期限切れ '+total('expired')+'</p>'
    +'<section class="meal-chart">'+resultGraph(rows,dates,scheduledDates)+'</section><h2>日別の明細</h2>'+sections;
}
async function loadMealResults(id,serial){
  const box=byId('mealResults');
  try{
    const rows=await call('portal',{action:'mealResults',pin:S.admin.pin,event:id});
    if(serial!==requestSerial||!box.isConnected)return;
    const dates=groupResults(rows,'date'),scheduledDates=(chosenTournament()?.days||[]).map(d=>d.date);
    box.innerHTML=resultTable(rows,dates,scheduledDates);
    const chart=box.querySelector('.meal-chart');
    if(chart)chart.onclick=e=>{
      const choice=e.target.closest('button[data-chart-group]');
      if(!choice||choice.getAttribute('aria-pressed')==='true')return;
      chartGroup=choice.dataset.chartGroup;
      chart.innerHTML=resultGraph(rows,dates,scheduledDates);
      chart.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    };
  }catch(error){
    if(serial!==requestSerial||!box.isConnected)return;
    box.innerHTML='<p role="alert">'+esc(netMsg(error))+'</p><button class="btn-sub">再読み込み</button>';
    box.querySelector('button').onclick=()=>render();
  }
}
const style=document.createElement('style');
style.textContent='.wrap{max-width:1140px}.result-scroll{overflow-x:auto}.result-scroll table{font-size:.9rem;width:100%;border-collapse:collapse}.result-scroll td,.result-scroll th{padding:.55rem;text-align:right;border-bottom:1px solid #e4dbd4;white-space:nowrap}.result-scroll th:first-child{text-align:left;white-space:normal;min-width:6em}.result-scroll thead{background:#faeee6}';
style.textContent+=`
.meal-chart{margin:1.3rem 0 1.8rem;padding:clamp(10px,2.2vw,22px);border:1px solid #e4dbd4;border-radius:12px;background:#fff}
.meal-chart-head,.meal-legend,.meal-legend>span{display:flex;align-items:center;gap:8px}
.meal-chart-head{justify-content:space-between;flex-wrap:wrap}.meal-chart-head h3{margin:0;font-size:1rem}
.meal-chart-choices{display:inline-flex;gap:2px;padding:2px;border:1px solid #ddd0c6;border-radius:8px}
.meal-chart-choices button{font:inherit;font-size:.85rem;padding:7px 12px;border:0;border-radius:5px;background:transparent;color:#554b43;cursor:pointer}
.meal-chart-choices button[aria-pressed=true]{background:#faeee6;color:#80411b;font-weight:700}.meal-chart-choices button:focus-visible{outline:2px solid #87451e}
.meal-legend{gap:16px;margin:12px 0;color:#584f48;font-size:.82rem}.meal-swatch{width:16px;height:9px;border-radius:2px}
.meal-fill.consumed,.meal-swatch.consumed{background:#c86b30}.meal-fill.expired,.meal-swatch.expired{background:repeating-linear-gradient(135deg,#475c69 0 3px,#83929b 3px 5px)}
.meal-bars{margin:0;padding:0;list-style:none}.meal-bars li{display:grid;grid-template-columns:minmax(7rem,24%) minmax(0,1fr);align-items:center;gap:12px;padding:10px 0;border-top:1px solid #eee7e2}
.meal-bars strong{font-size:.9rem;overflow-wrap:anywhere}.meal-bars dl,.meal-bars dd{margin:0}.meal-bars dl{display:grid;gap:4px}
.meal-bar-line dd{display:grid;grid-template-columns:minmax(0,1fr) minmax(4.5em,auto);gap:8px;align-items:center}
.meal-track{display:block;height:9px;background:#f4f1ee;border-radius:2px;overflow:hidden}.meal-fill{display:block;height:100%}
.meal-bar-number{text-align:right;font-size:.82rem;font-variant-numeric:tabular-nums}.meal-no-close{color:#635951;font-size:.83rem}
.meal-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:520px){.meal-bars li{grid-template-columns:minmax(0,1fr);gap:5px}.meal-chart{padding:12px 8px}.meal-bar-line dd{gap:6px}}
`;
document.head.appendChild(style);
function renderPortalOrderItems(container,id){
  const rows=S.admin.list.find(t=>t.id===id)?.publishedItems;
  if(!rows)return;
  const heading=container.querySelector('.header');
  heading?.insertAdjacentHTML('afterend','<details class="card"><summary>承認済みの軽食（'+rows.length+'品目）</summary><ul>'+rows.map(r=>'<li>'+esc(r.name)+'　'+esc(r.price)+'枚 ／ 予定 '+esc(r.qty)+'個</li>').join('')+'</ul></details>');
}
Object.assign(window,{openPortalMealArea,renderPortalMealLanding,renderPortalOrderItems});
