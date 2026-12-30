async function openOsakaApproval(id, button) {
  const admin = S.admin;
  if (!admin || S.view !== 'adminList' || button.disabled) return;
  button.disabled = true;
  button.textContent = '読み込み中…';
  try {
    const list = admin.list;
    const [popItems,saved]=await Promise.all([call('adminPopList',admin.pin,id),call('portal',{action:'mealPlan',event:id,pin:admin.pin})]);
    if (S.admin !== admin || S.view !== 'adminList' || !button.isConnected) return;
    const tournament = list.find(t => t.id === id);
    if (!tournament) throw new Error('このイベントが見つかりません。イベント一覧を開き直してください。');
    const created = new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
    // 単価は大会・日・店舗・受取便・品目に紐付け、この管理者セッション中だけ保持する。
    admin.approvalCosts ??= new Map();
    if (!admin.approvalCosts.has(id)) admin.approvalCosts.set(id, new Map());
    const report = {
      title: tournament.name + ' 軽食発注案', tournament, created,
      products: new Map(popItems.map(product => [product.name, product])),
      costs: admin.approvalCosts.get(id), sheet: admin.approvalSheets?.get(id),
    };
    report.original=tournament;
    report.revision=saved.revision;report.review=saved.review;
    report.approved=saved.approved;
    report.approvedAt=saved.approvedAt;
    report.legacyWithdrawal=saved.legacyWithdrawal;report.stockPreserved=saved.stockPreserved;
    report.draft=saved.draft||{lines:tournament.days.flatMap(day=>day.items.map(it=>{
      const name=String(it.name).replace(/(（[^）]*）)+$/,'').trim(),product=report.products.get(name);
      return {date:day.date,name,source:it.name,store:it.store||'',recv:it.recv||'',exp:String(it.exp||'').replace(' ','T'),
        stock:String(it.stock??''),cost:'',price:String(product?.price??''),img:product?.img||''};
    })),sheetText:'',rate:''};
    updateProposalPreview(report);
    admin.list = list;
    admin.approval = report;
    S.view = 'adminApproval';
    render();
    window.scrollTo(0, 0);
  } catch (e) {
    if (button.isConnected) toast(netMsg(e));
  } finally {
    button.disabled = false;
    button.textContent = '発注案を開く';
  }
}

function osakaYen(raw) {
  const value = String(raw ?? '').normalize('NFKC').trim();
  const match = value.match(/^(?:[¥￥]\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*円?$/u);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ''));
  return Number.isSafeInteger(amount) ? amount : null;
}

function osakaDayStores(day) {
  const stores = new Map();
  for (const item of day.items || []) {
    const store = String(item.store || '').trim();
    const recv = recvOf(item);
    if (!stores.has(store)) stores.set(store, new Map());
    const deliveries = stores.get(store);
    if (!deliveries.has(recv)) deliveries.set(recv, { store, recv, items: [], amounts: new Set() });
    const delivery = deliveries.get(recv);
    delivery.items.push({...item});
    delivery.amounts.add(String(item.amt ?? '').trim());
  }
  return stores;
}

function osakaPayment(delivery) {
  // 同じ受取の全品目に便の支払金額が複製されている。額が食い違うときは加算しない。
  if(delivery.items.length&&delivery.items.every(i=>osakaYen(i.unitCost)!=null&&Number.isSafeInteger(Number(i.stock)))){
    const amount=delivery.items.reduce((n,i)=>n+osakaYen(i.unitCost)*Number(i.stock),0);
    return {amount,label:amount.toLocaleString('ja-JP')+'円'};
  }
  const raw = Array.from(delivery.amounts);
  const amounts = new Set(raw.map(osakaYen));
  if (delivery.store && delivery.recv && amounts.size === 1 && !amounts.has(null)) {
    const amount = amounts.values().next().value;
    return { amount, label: amount.toLocaleString('ja-JP') + '円' };
  }
  const detail = raw.filter(Boolean).join(' ／ ');
  return { amount: null, label: detail ? '要確認（登録額 ' + detail + '）' : '要確認' };
}

function osakaTotals() {
  return { qty: 0, amount: 0, missing: 0, deliveries: 0 };
}
function osakaAddTotal(total, part) {
  for (const field of ['qty', 'amount', 'missing', 'deliveries']) total[field] += part[field];
}
function osakaTotalAmount(t) {
  if (!t.deliveries) return '要確認';
  const yen = t.amount.toLocaleString('ja-JP') + '円';
  if (!t.missing) return yen;
  if (t.missing === t.deliveries) return '要確認（' + t.missing + '便）';
  return '要確認（確認済み ' + yen + '／未確定 ' + t.missing + '便）';
}
function osakaReceiveOrder(hm) {
  if (!hm) return Infinity;
  const minutes = toMin(hm);
  return minutes < 300 ? minutes + 1440 : minutes;
}

function osakaProductRow(report, date, delivery, item, editable) {
  // POP設定の品目キーは末尾の受取時刻・店舗・期限の括弧を除いた名前。
  const productKey = String(item.name || '').replace(/(（[^）]*）)+$/, '').trim();
  const product = report.products.get(productKey);
  const itemName = baseName(item.name || '') || '要確認';
  const key = JSON.stringify([date, delivery.store, delivery.recv, item.name]);
  const raw = item.unitCost ?? report.costs.get(key) ?? '';
  const cost = osakaYen(raw);
  const costText = cost === null ? '要確認' : cost.toLocaleString('ja-JP') + '円';
  const tickets = String(item.tickets ?? product?.price ?? '').trim();
  const sale = /^\d+$/.test(tickets) ? Number(tickets).toLocaleString('ja-JP') + '枚' : '要確認';
  const img = item.image || product?.img || '';
  const imageHtml = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(img)
    ? `<img src="${esc(img)}" alt="${item.sharedPhotoRows > 1 ? esc(delivery.store) + 'の店頭写真' : esc(itemName) + 'の商品画像'}">` : '<span>画像未登録</span>';
  const editor = editable ? `<span class="cost-editor"><input type="text" inputmode="numeric" autocomplete="off" aria-label="${esc(itemName)}の仕入単価（円）" data-cost-key="${esc(key)}" value="${esc(raw)}" placeholder="要確認"><span>円</span></span>` : '';
  const shared = item.sharedPhotoRows || 1;
  const imageCell = item.skipSharedPhoto ? '' : `<td class="product-image" rowspan="${shared}"><span class="mobile-label">商品画像</span><div class="photo-box">${imageHtml}</div>${shared > 1 ? '<small>店舗共通写真</small>' : ''}</td>`;
  const breakdown = item.slots ? `<details><summary>便別</summary><dl>${item.slots.map(([slot, qty]) => `<div><dt>${esc(slot)}</dt><dd>${esc(qty)}個</dd></div>`).join('')}</dl></details>` : '';
  return `<tr class="product-row">
    <th scope="row" class="product-info"><span class="mobile-label">商品情報</span>${esc(itemName)}${item.description ? `<small class="description">${esc(item.description)}</small>` : ''}</th>
    ${imageCell}
    <td class="product-prices"><span class="mobile-label">値段</span><dl><div><dt>仕入単価</dt><dd>${editor}<span class="${editable ? 'print-cost' : ''}">${costText}</span></dd></div><div><dt>販売価格<span>（ドリチケ）</span></dt><dd>${sale}</dd></div></dl></td>
    <td class="product-qty"><span class="mobile-label">個数</span><strong>${esc(item.stock)}</strong>個${breakdown}</td></tr>`;
}

function osakaApprovalBody(report, editable = false) {
  if (report.sheet) return osakaSheetBody(report);
  const { tournament, created } = report;
  const total = osakaTotals();
  let details = '';
  const days = (tournament.days || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  for (const day of days) {
    const dayTotal = osakaTotals();
    let storesHtml = '';
    for (const [store, deliveries] of osakaDayStores(day)) {
      const storeTotal = osakaTotals();
      let rows = '';
      const ordered = Array.from(deliveries.values()).sort((a, b) => osakaReceiveOrder(a.recv) - osakaReceiveOrder(b.recv));
      for (const delivery of ordered) {
        const payment = osakaPayment(delivery);
        const qty = delivery.items.reduce((sum, item) => sum + Number(item.stock), 0);
        osakaAddTotal(storeTotal, { qty, amount: payment.amount ?? 0, missing: Number(payment.amount === null), deliveries: 1 });
        const items = delivery.items.map(item => osakaProductRow(report, day.date, delivery, item, editable)).join('');
        rows += `<section class="delivery"><h4>受取　${esc(delivery.recv || '要確認')}</h4><table><thead><tr><th scope="col">商品情報</th><th scope="col">商品画像</th><th scope="col">値段</th><th scope="col">個数</th></tr></thead><tbody>${items}</tbody></table><p class="delivery-total">便の発注金額　<span>${esc(payment.label)}</span></p></section>`;
      }
      osakaAddTotal(dayTotal, storeTotal);
      storesHtml += `<section class="supplier"><h3>${esc(store || '店舗：要確認')}</h3>${rows}<p class="subtotal">店舗計　${storeTotal.qty.toLocaleString('ja-JP')}個 ／ ${esc(osakaTotalAmount(storeTotal))}</p></section>`;
    }
    osakaAddTotal(total, dayTotal);
    details += `<section class="plan-day"><h2>${esc(day.date || '開催日：要確認')}</h2>${storesHtml || '<p>品目は未登録です。</p>'}<p class="day-total">日計　${dayTotal.qty.toLocaleString('ja-JP')}個 ／ ${esc(osakaTotalAmount(dayTotal))}</p></section>`;
  }
  return `<article class="osaka-plan"><header><p class="meta">作成 ${esc(created)}（日本時間）</p><h1>軽食発注案</h1><p class="event-name">${esc(tournament.name)}</p></header>
    ${details || '<p>開催日・品目が未登録です。</p>'}<section class="finance"><h2>発注・収支のまとめ</h2><dl class="totals"><div><dt>発注予定数</dt><dd>${total.qty.toLocaleString('ja-JP')}個</dd></div><div><dt>発注予定額</dt><dd>${esc(osakaTotalAmount(total))}</dd></div></dl>
    ${total.missing ? '<p class="notice-amount">金額が確定できない便があります。明細の「要確認」を確認してください。</p>' : ''}
    <p class="meta">店舗別TGTと目標利益は、発注計画表を読み込むと表示されます。</p></section></article>`;
}

// 発注計画表の「店舗／ドリチケ／品目／単価」から当回の合計行までを読む。
function parseOsakaApprovalPlan(text, ticketYen = null) {
  const rows = parseTable(text.replace(/^\uFEFF/, ''));
  const stores = new Map();
  const asNumber = (v, label) => {
    const raw = String(v ?? '').normalize('NFKC').trim();
    const n = osakaYen(raw.replace(/^-/, ''));
    if (n === null) throw Error(label + 'の数値を確認してください。');
    return raw.startsWith('-') ? -n : n;
  };
  let header = null, block = null, footer = null;
  const issues = [];
  const tidy = v => String(v || '').trim();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], a = tidy(r[0]), c = tidy(r[2]);
    if (a === '前回') break;
    if (a === '店舗' && c === '品目' && tidy(r[3]) === '単価') {
      if (block) throw Error('店舗の小計行がありません。');
      const total = r.findIndex(v => tidy(v) === '合計');
      const amount = r.findIndex(v => tidy(v) === '金額');
      const tgt = r.findIndex(v => tidy(v) === 'TGT');
      if (total <= 4 || amount < total || tgt < amount) throw Error('発注計画表の合計・金額・TGT列を確認してください。');
      const description = r.findIndex(v => tidy(v) === '商品説明');
      header = { slots: r.slice(4, total), total, amount, tgt, description }; continue;
    }
    if (!header) continue;
    if (tidy(r[header.amount]) === '発注金額合計') {
      const end = rows[i+1] || [];
      footer = { cost: asNumber(end[header.amount], '仕入れ合計'), profit: asNumber(end[header.tgt], '目標利益'), note: tidy(end[header.description]) }; break;
    }
    if (c) {
      if (!block) {
        if (!a) throw Error('店舗名を確認してください。');
        if (!stores.has(a)) stores.set(a, { name:a, items:new Map(), cost:0, tgt:0, qty:0, detailQty:0, detailCost:0, tickets:0, completeTickets:true });
        block = { store:stores.get(a), tickets:'', qty:0, cost:0, times:new Set() };
      }
      if (tidy(r[1])) block.tickets = asNumber(r[1], 'ドリチケ');
      const unitCost = asNumber(r[3], '仕入単価'), stock = asNumber(r[header.total], '個数');
      const lineCost = asNumber(r[header.amount], '発注金額');
      const slots = header.slots.map((t,k) => [t, tidy(r[4+k]) ? asNumber(r[4+k], '受取便の個数') : 0]).filter(([,q])=>q!==0);
      if (slots.some(([t,q])=>!t || q<0) || stock<0 || unitCost<0 || slots.reduce((sum,[,n])=>sum+n,0)!==stock || stock*unitCost!==lineCost) throw Error(c+'の数量・金額が明細と合計で一致しません。');
      const key = JSON.stringify([c,unitCost,block.tickets]);
      const item = block.store.items.get(key) || { name:c, stock:0, unitCost, tickets:block.tickets, slots:new Map() };
      if (!item.description) item.description = tidy(r[header.description]);
      item.stock += stock;
      for(const [t,q] of slots) item.slots.set(t,(item.slots.get(t)||0)+q);
      block.store.items.set(key,item); block.qty+=stock; block.cost+=lineCost;
      slots.forEach(([slot])=>block.times.add(String(slot).split(/\s+/).pop()));
      if(block.tickets==='') block.store.completeTickets=false;
      else block.store.tickets+=stock*block.tickets;
      continue;
    }
    if (block && tidy(r[header.tgt]) !== '') {
      const qty=asNumber(r[header.total],'店舗の個数'), cost=asNumber(r[header.amount],'店舗の仕入れ');
      if (qty!==block.qty || cost!==block.cost) issues.push({store:block.store.name,times:[...block.times].join('・'),qty,cost,detailQty:block.qty,detailCost:block.cost});
      block.store.detailQty+=block.qty; block.store.detailCost+=block.cost;
      block.store.qty+=qty; block.store.cost+=cost; block.store.tgt+=asNumber(r[header.tgt],'店舗のTGT');
      block=null;
    }
  }
  if (!footer || block || !stores.size) throw Error('見出し「店舗」から「発注金額合計・目標利益合計」の金額行までを貼り付けてください。');
  const groups = Array.from(stores.values());
  if(groups.reduce((s,g)=>s+g.cost,0)!==footer.cost || groups.reduce((s,g)=>s+g.tgt,0)!==footer.profit) throw Error('店舗小計と全体合計が一致しません。');
  for (const group of groups) {
    group.items=Array.from(group.items.values());
    for (const item of group.items) item.slots=Array.from(item.slots).sort(([a],[b])=>a.localeCompare(b,'ja',{numeric:true}));
  }
  return { stores:groups, cost:footer.cost, profit:footer.profit, note:footer.note, issues, ticketYen };
}

function osakaSheetRows(report, store, photos) {
  const items = store.items.map(item => ({ ...item, image: photos?.get(item.name) || item.image }));
  for (let start = 0; start < items.length;) {
    const first = items[start];
    let end = start + 1;
    while (first.image && end < items.length && items[end].image === first.image) {
      items[end].skipSharedPhoto = true;
      end++;
    }
    if (end - start > 1) first.sharedPhotoRows = end - start;
    start = end;
  }
  return items.map(item => osakaProductRow(report, '', {store:store.name, recv:''}, item, false)).join('');
}

function osakaSheetBody(report) {
  const plan=report.sheet, fmt=n=>n.toLocaleString('ja-JP');
  const dates=[...new Set(plan.stores.flatMap(store=>store.items.flatMap(item=>item.slots.map(([slot])=>String(slot).split(/\s+/)[0]))))].sort((a,b)=>a.localeCompare(b,'ja',{numeric:true}));
  const period=dates.length ? dates[0]+(dates.length>1?'〜'+dates[dates.length-1]:'')+'　／　' : '';
  const qty=plan.stores.reduce((sum,store)=>sum+store.qty,0);
  const detailQty=plan.stores.reduce((n,g)=>n+g.detailQty,0), detailCost=plan.stores.reduce((n,g)=>n+g.detailCost,0);
  const canCheck=Number.isSafeInteger(plan.ticketYen)&&plan.ticketYen>0&&plan.stores.every(g=>g.completeTickets);
  const sales=canCheck ? plan.stores.reduce((n,g)=>n+g.tickets*plan.ticketYen,0) : null;
  const diff=plan.issues.length || (canCheck && sales-detailCost!==plan.profit);
  const warning=diff ? `<div class="notice-amount"><b>要確認</b>　${plan.issues.map(i=>`${esc(i.store)} ${esc(i.times)}便の原表小計は${fmt(i.qty)}個・${fmt(i.cost)}円、商品明細は${fmt(i.detailQty)}個・${fmt(i.detailCost)}円。`).join(' ')}<br>商品明細の再計算　${fmt(detailQty)}個 ／ 仕入れ ${fmt(detailCost)}円 ／ 目標利益 ${canCheck?fmt(sales-detailCost)+'円':'要確認'}。</div>` : '';
  const rateNote=canCheck ? `ドリチケ1枚＝${fmt(plan.ticketYen)}円で、全数販売した場合。` : '';
  const photos = new Map();
  for (const line of report.draft?.lines || []) {
    if (!line.img) continue;
    if (!photos.has(line.store)) photos.set(line.store, new Map());
    photos.get(line.store).set(line.name, line.img);
  }
  const sections=plan.stores.map(store=>{
    const items=osakaSheetRows(report, store, photos.get(store.name));
    return `<section class="supplier"><h2>${esc(store.name)}</h2><table><thead><tr><th scope="col">商品情報</th><th scope="col">商品画像</th><th scope="col">値段</th><th scope="col">個数</th></tr></thead><tbody>${items}</tbody></table></section>`;
  }).join('');
  const moneyRows=plan.stores.map(store=>`<tr><th scope="row">${esc(store.name)}</th><td>${fmt(store.qty)}個</td><td>${fmt(store.cost)}円</td><td>${fmt(store.tgt)}円</td></tr>`).join('');
  return `<article class="osaka-plan"><header><h1>${esc(report.tournament.name)}　軽食発注案</h1><p class="event-name">${esc(period)}${plan.stores.length}店舗・${plan.stores.reduce((n,g)=>n+g.items.length,0)}品目</p></header>${sections}
    <section class="finance"><h2>発注・収支のまとめ</h2><p class="meta">原表の店舗別小計。${esc(rateNote)}</p><div class="finance-scroll"><table class="finance-table"><thead><tr><th>店舗</th><th>発注数</th><th>仕入れ合計</th><th>TGT（目標利益）</th></tr></thead><tbody>${moneyRows}</tbody><tfoot><tr><th>原表合計</th><td>${fmt(qty)}個</td><td>${fmt(plan.cost)}円</td><td>${fmt(plan.profit)}円</td></tr></tfoot></table></div>
    <p class="result-line">目標売上 <b>${fmt(plan.cost+plan.profit)}円</b> − 仕入れ合計 <b>${fmt(plan.cost)}円</b> ＝ 目標利益 <b>${fmt(plan.profit)}円</b></p>
    ${warning}${plan.note ? `<p class="meta">${esc(plan.note)}</p>` : ''}</section></article>`;
}

const osakaPlanCss = `
#app:has(.osaka-plan){max-width:1176px}
.osaka-plan,.plan-tools{max-width:70rem;margin:0 auto;color:#213347;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
.osaka-plan{background:white;border:1px solid #d5e0e6;border-radius:12px;padding:clamp(14px,3vw,32px)}
.osaka-plan header{border-bottom:1px solid #d5e0e6;padding-bottom:14px}.osaka-plan h1{font-size:1.7rem;margin:.15em 0;font-weight:700}.osaka-plan .event-name{margin:0;font-size:1.05rem}
.osaka-plan .meta,.osaka-plan dt{font-size:.8rem;color:#485d70}.osaka-plan .meta{margin:0}
.osaka-plan .totals{display:grid;grid-template-columns:1fr 2fr;gap:14px;background:#edf4f9;border-radius:8px;padding:14px 18px;margin:16px 0}
.osaka-plan dd{margin:0}.osaka-plan .totals dd{font-size:1.15rem;font-weight:650}
.osaka-plan h2{margin:24px 0 10px;border-bottom:2px solid #567594;padding-bottom:5px;font-size:1.2rem}
.osaka-plan h3{margin:16px 0 4px;font-size:1.08rem}.osaka-plan h4{margin:8px 0;font-size:.92rem;color:#41596d}
.osaka-plan table{width:100%;table-layout:fixed;border-collapse:collapse}.osaka-plan th,.osaka-plan td{text-align:left;vertical-align:middle;padding:10px 8px;border-bottom:1px solid #dce4e9}
.osaka-plan thead{background:#f1f5f8;font-size:.8rem;color:#475e71}.osaka-plan thead th{padding:7px 8px}.osaka-plan thead th:nth-child(1){width:27%}.osaka-plan thead th:nth-child(2){width:24%}.osaka-plan thead th:nth-child(3){width:35%}.osaka-plan thead th:last-child{width:14%;text-align:right}
.osaka-plan .product-info{font-size:1.05rem}.osaka-plan .photo-box{display:grid;place-items:center;width:100%;max-width:152px;height:84px;background:#f4f6f7;color:#5c6973;border-radius:6px;font-size:.78rem}.osaka-plan .photo-box img{display:block;width:100%;height:100%;max-height:84px;object-fit:contain}
.osaka-plan .product-prices dl{margin:0}.osaka-plan .product-prices dl>div{display:flex;align-items:baseline;justify-content:space-between;gap:5px}.osaka-plan .product-prices dt span{display:inline-block}.osaka-plan .product-prices dd{font-size:.94rem;text-align:right}.osaka-plan td.product-qty{text-align:right;font-variant-numeric:tabular-nums}.osaka-plan .product-qty strong{font-size:1.15rem}
.osaka-plan .cost-editor{display:inline-flex;align-items:baseline;gap:3px}.osaka-plan .cost-editor input{width:5.1em;max-width:100%;font-size:16px;padding:3px 5px;text-align:right;border:1px solid #8296a6;border-radius:5px}.osaka-plan .cost-editor input[aria-invalid="true"]{border-color:#a63818}.osaka-plan .print-cost,.osaka-plan .mobile-label{display:none}
.osaka-plan .subtotal,.osaka-plan .day-total,.osaka-plan .delivery-total{text-align:right;font-variant-numeric:tabular-nums;font-size:.89rem;margin:6px 0}.osaka-plan .delivery-total{color:#425566}.osaka-plan .subtotal{padding-top:5px;border-top:1px solid #dce4e9}.osaka-plan .day-total{padding:7px 9px;background:#edf3f7;font-weight:600}
.osaka-plan .notice-amount{background:#fff3dc;padding:8px 12px}.plan-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}.plan-tools button{font-size:.92rem}.plan-tools #approvalDownload{background:#c86b30;color:#19120d}.plan-guide{max-width:70rem;margin:0 auto 10px;color:#46586a;font-size:.86rem}
.osaka-plan .description,.osaka-plan .product-image small{display:block;font-size:.78rem;font-weight:400;color:#52677b;margin-top:3px}
.osaka-plan .product-image[rowspan]:not([rowspan="1"]) .photo-box{max-width:none;height:auto}.osaka-plan .product-image[rowspan]:not([rowspan="1"]) img{height:auto;max-height:180px}
.osaka-plan .product-qty details{font-size:.78rem;font-weight:400;color:#40586e}.osaka-plan summary{cursor:pointer}.osaka-plan .product-qty details dl{margin:5px 0}.osaka-plan .product-qty details dd{font-size:.82rem}
.osaka-plan .finance{margin-top:32px}.osaka-plan .finance-scroll{overflow-x:auto}.osaka-plan .finance-table{min-width:410px;font-variant-numeric:tabular-nums}.osaka-plan .finance-table td,.osaka-plan .finance-table thead th:not(:first-child){text-align:right}.osaka-plan .finance-table thead th:first-child{width:38%}.osaka-plan .finance-table thead th:not(:first-child){width:auto}.osaka-plan .finance-table tfoot{background:#e8f2fa;font-weight:650}.osaka-plan .result-line{margin:14px 0 2px;text-align:right}.sheet-import{max-width:70rem;margin:8px auto 12px}.sheet-import textarea{height:5em}
@media screen and (max-width:620px){
 .osaka-plan .totals{padding:10px;grid-template-columns:minmax(0,1fr) minmax(0,1.7fr)}
 .osaka-plan .supplier table,.osaka-plan .supplier tbody{display:block}.osaka-plan .supplier thead{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
 .osaka-plan .product-row{display:grid;grid-template-columns:minmax(0,2fr) minmax(52px,1fr);gap:9px 12px;border:1px solid #d5e0e6;border-radius:8px;margin:7px 0;padding:12px}
 .osaka-plan .product-row>*{display:block;border:0;padding:0}.osaka-plan .product-info,.osaka-plan .product-image{grid-column:1/-1}
 .osaka-plan .mobile-label{display:block;color:#506171;font-size:.73rem;font-weight:500;margin-bottom:3px}.osaka-plan .photo-box{width:100%;max-width:none;height:112px}.osaka-plan .photo-box img{max-height:112px}
 .osaka-plan .product-prices dl>div{display:block}.osaka-plan .product-prices dl>div+div{margin-top:4px}.osaka-plan .product-prices dd{text-align:left}
}
.proposal-edit details{border-bottom:1px solid #e4dbd4;padding:8px 0}.proposal-edit summary{cursor:pointer}.line-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px;padding:12px 0}.line-fields input{width:100%}.line-fields img{max-width:105px;max-height:85px;object-fit:contain}.proposal-edit input[type=checkbox]{width:auto}.proposal-edit #planStatus{color:#78401c;font-weight:650}@media print{.proposal-edit{display:none!important}
 @page{margin:12mm}html,body{background:white!important}#bar,#toast,#alerts,.plan-tools,.plan-guide,.sheet-import,.osaka-plan .cost-editor{display:none!important}
 #app{max-width:none;padding:0!important}.osaka-plan{max-width:none;border:0;padding:0;font-size:10pt}.osaka-plan .print-cost{display:inline}
 .osaka-plan h2,.osaka-plan h3,.osaka-plan h4,.osaka-plan thead{break-after:avoid}.osaka-plan tr,.osaka-plan .totals{break-inside:avoid}.osaka-plan thead{display:table-header-group}
 .osaka-plan .photo-box,.osaka-plan .photo-box img{height:56px;max-height:56px}.osaka-plan .subtotal,.osaka-plan .day-total,.osaka-plan .delivery-total{break-before:avoid}
}
`;

function updateProposalPreview(report){
  const days=new Map();
  for(const line of report.draft.lines){
    if(!days.has(line.date))days.set(line.date,[]);
    const original=report.original.days.find(d=>d.date===line.date)?.items.find(i=>i.name===line.source);
    days.get(line.date).push({...original,name:line.name,store:line.store,recv:line.recv,stock:Number(line.stock)||0,
      unitCost:line.cost,tickets:line.price,image:line.img});
  }
  report.tournament={...report.original,days:[...days].map(([date,items])=>({date,items}))};
  report.sheet=report.draft.sheetText?parseOsakaApprovalPlan(report.draft.sheetText,osakaYen(report.draft.rate)):null;
}
function proposalSlot(slot,tournament){
  const text=String(slot).normalize('NFKC'),time=text.match(/(\d{1,2}:\d{2})\s*$/);
  const date=text.match(/(?:(\d{4})[年/.-])?(\d{1,2})[月/.-](\d{1,2})(?:日|\b)/);
  if(!date)return {date:'',recv:time?time[1].padStart(5,'0'):''};
  const md=date[2].padStart(2,'0')+'-'+date[3].padStart(2,'0');
  const matches=tournament.days.filter(d=>d.date.endsWith('-'+md));
  return {date:date[1]?date[1]+'-'+md:matches.length===1?matches[0].date:'',recv:time?time[1].padStart(5,'0'):''};
}

const mealReviewCss=`
.review-box{max-width:70rem;margin:0 auto 16px;background:white;border:1px solid #e3d8cf;border-top:4px solid #c86b30;border-radius:12px;padding:clamp(14px,2.4vw,26px);color:#292521}
.review-box h2{margin:0 0 .4rem;font-size:1.25rem}.review-box p{margin:.45rem 0}.review-box .subtle{font-size:.86rem;color:#61584f}
.review-dest{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:.9rem 0}.review-dest div{background:#fcf6f1;padding:10px;border-radius:6px}.review-dest strong,.review-dest small{display:block}.review-dest small{margin-top:4px;color:#584c42}
.review-links{display:flex;gap:12px;flex-wrap:wrap}.review-link{flex:1 1 250px;border-top:1px solid #eadfd6;margin-top:8px;padding-top:10px}.review-link input{width:100%;min-width:0}.review-link .btns{margin:6px 0;display:flex;flex-wrap:wrap}.review-link label{margin:.4rem 0}.review-box button{margin:3px 3px 3px 0}.review-box .primary{background:#c86b30;border:1px solid #985026;color:#18120c;font-weight:700;padding:10px 15px;border-radius:7px}
@media(max-width:620px){.review-dest{grid-template-columns:1fr}.review-dest div{padding:7px 10px}.review-dest small{display:inline;margin-left:7px}.review-dest strong{display:inline}}@media print{.review-box{display:none}}`;
function mealDestinations(){
  return '<div class="review-dest"><div><strong>POP</strong><small>商品名・写真・ドリチケ枚数</small></div><div><strong>軽食管理</strong><small>販売日・店舗・受取便・予定数量</small></div><div><strong>卓上注文</strong><small>商品・写真・ドリチケ枚数・販売日</small></div></div>';
}
function mealReviewUrl(event,token){
  const url=new URL('index.html',location.href);url.searchParams.set('mealReview','1');url.hash=new URLSearchParams({event,token}).toString();return url.href;
}
function mealShareBox(report){
  const review=report.review,grants=review?.grants||{};
  const modes=[['code','承認コード付き（推奨）'],['link','リンクのみ']];
  const links=modes.map(([mode,label])=>{
    const g=grants[mode];
    const fields=g?'<label>共有URL<input readonly data-share-url value="'+esc(mealReviewUrl(report.original.id,g.token))+'"></label>'
      +(mode==='code'?'<label>別送する承認コード<input readonly data-share-code value="'+esc(g.code)+'"></label>':'')
      +'<div class="btns"><button class="btn-sub" data-copy="url">URLをコピー</button>'+(mode==='code'?'<button class="btn-sub" data-copy="code">コードをコピー</button>':'')+'<button class="link" data-stop>共有を停止</button></div>'
      :mode==='code'&&!review?'<p class="subtle">販売日・品目・数量・ドリチケ枚数を入力し、下書き保存すると表示されます。</p>'
      :'<button type="button" class="'+(mode==='code'?'primary':'btn-sub')+'" data-issue>この形式でリンクを作成</button>';
    return '<div class="review-link" data-mode="'+mode+'"><strong>'+label+'</strong>'+fields+'</div>';
  }).join('');
  const stage=review?.accepted?'共有先で承認済み・3画面に反映済み':Object.keys(grants).length?(report.approved?'上長の確認待ち・3画面には反映済み':'上長の承認待ち'):report.approved?'3画面に反映済み':'下書き';
  return '<section class="review-box" id="mealShare"><h2>上長に承認を依頼</h2><p>'+esc(stage)+'</p><p>下書き保存でコード付きURLを自動発行 → 上長に共有 → 承認後に3画面へ自動反映</p>'+mealDestinations()
    +'<p class="subtle">店舗への発注と卓上注文の受付開始は別途行います。内容を変更して保存すると、以前のリンクは無効になります。</p><div class="review-links">'+links+'</div><p role="status" data-share-status></p></section>';
}
async function refreshMealReview(report){
  if(S.admin?.approval!==report||!report.review||report.saving||report.readingPhoto)return;
  const old=report.review;
  try{
    const state=await call('portal',{action:'mealReviewStatus',event:report.original.id,pin:S.admin.pin});
    if(S.admin?.approval!==report||report.review!==old||report.saving||document.visibilityState==='hidden')return;
    if(state.review?.accepted&&!old.accepted&&old.grants&&Object.keys(old.grants).some(m=>old.grants[m].token===state.review.grants[m]?.token)){
      Object.assign(report,state);window.frameElement?.dispatchEvent(new Event('portal:published'));render();
    }
  }catch{/* 再表示時に最新の状態を読む。 */}
}
function mealReviewStores(report){
  return (report.sheet?.stores||[]).map(g=>({name:g.name,qty:g.qty,cost:g.cost,tgt:g.tgt,descriptions:g.items.filter(i=>i.description).map(i=>({name:i.name,text:i.description}))}));
}
function bindMealShare(report){
  const box=document.getElementById('mealShare');
  clearInterval(bindMealShare.timer);
  if(report.review&&!report.review.accepted)bindMealShare.timer=setInterval(()=>{
    if(!box.isConnected){clearInterval(bindMealShare.timer);return;}
    if(document.visibilityState==='visible')refreshMealReview(report);
  },30000);
  box.onclick=async e=>{
    const button=e.target.closest('button'),row=button?.closest('[data-mode]');if(!row||report.saving)return;
    const mode=row.dataset.mode,status=box.querySelector('[data-share-status]');
    if(button.dataset.copy){
      const input=row.querySelector('[data-share-'+button.dataset.copy+']');input.select();
      try{await navigator.clipboard.writeText(input.value);status.textContent='コピーしました。';}
      catch{status.textContent='選択したテキストをコピーしてください。';}return;
    }
    const stop=button.hasAttribute('data-stop');
    if(stop&&!window.confirm('この形式の共有リンクを停止しますか？'))return;
    report.saving=true;app.inert=true;
    status.textContent=stop?'共有を停止中…':'提案を保存してリンクを作成中…';
    try{
      const args={event:report.original.id,pin:S.admin.pin,revision:report.revision,mode};
      if(stop)report.review=await call('portal',{...args,action:'stopMealReview',token:report.review.grants[mode].token});
      else{
        if(report.issue?.mode!==mode)report.issue={mode,request:crypto.randomUUID()};
        const stores=mealReviewStores(report);
        Object.assign(report,await call('portal',{...args,action:'issueMealReview',request:report.issue.request,draft:report.draft,stores}));
        report.issue=null;
      }
      render();
    }catch(err){status.textContent=netMsg(err);}finally{report.saving=false;app.inert=false;}
  };
}
function sharedMealBody(data){
  const record={name:data.name,days:[]},r={original:record,created:new Date(data.created).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}),products:new Map(),costs:new Map(),draft:{lines:data.lines}};
  updateProposalPreview(r);
  if(data.stores?.length){
    const groups=new Map(data.stores.map(g=>[g.name,{...g,items:new Map(),detailQty:0,detailCost:0,tickets:0,completeTickets:true}]));
    const issues=[];
    for(const line of data.lines){
      const g=groups.get(line.store);if(!g||osakaYen(line.cost)===null)return osakaApprovalBody(r);
      const key=JSON.stringify([line.name,line.cost,line.price]),qty=Number(line.stock);
      const i=g.items.get(key)||{name:line.name,stock:0,unitCost:Number(line.cost),tickets:Number(line.price),description:g.descriptions.find(d=>d.name===line.name)?.text||'',slots:[]};
      i.stock+=qty;i.slots.push([[line.date,line.recv].filter(Boolean).join(' '),qty]);g.items.set(key,i);
      g.detailQty+=qty;g.detailCost+=qty*Number(line.cost);g.tickets+=qty*Number(line.price);
    }
    const stores=Array.from(groups.values());
    if(stores.every(g=>[g.qty,g.cost,g.tgt].every(Number.isSafeInteger))){
      for(const g of stores){g.items=[...g.items.values()];if(g.qty!==g.detailQty||g.cost!==g.detailCost)issues.push({store:g.name,times:'対象',qty:g.qty,cost:g.cost,detailQty:g.detailQty,detailCost:g.detailCost});}
      r.sheet={stores,issues,cost:stores.reduce((s,g)=>s+g.cost,0),profit:stores.reduce((s,g)=>s+g.tgt,0),ticketYen:osakaYen(data.rate)};
    }
  }
  return osakaApprovalBody(r,false);
}
async function openSharedMealReview(){
  const args=Object.fromEntries(new URLSearchParams(location.hash.slice(1)));let code='';
  document.title='軽食提案の確認・承認｜大阪サービスポータル';hideBar();
  const card=body=>'<style>'+osakaPlanCss+mealReviewCss+'</style><section class="review-box">'+body+'</section>';
  const api=action=>call('portal',{action,event:args.event,token:args.token,code});
  async function read(){
    app.innerHTML=card('<p role="status">提案を読み込み中…</p>');
    let data;
    try{data=await api('readSharedMeal');}
    catch(err){app.innerHTML=card('<h2>提案を開けませんでした</h2><p role="alert">'+esc(netMsg(err))+'</p><button id="reviewRetry" class="btn-sub">もう一度開く</button>');document.getElementById('reviewRetry').onclick=()=>{code='';return read();};return;}
    if(data.requiresCode){
      app.innerHTML=card('<h2>承認コードを入力</h2><p>担当者から別途届いたコードで軽食提案を開けます。</p><form id="reviewUnlock"><label>承認コード<input id="reviewCode" autocomplete="off" maxlength="24" required></label><button class="primary">提案を開く</button></form>');
      document.getElementById('reviewUnlock').onsubmit=e=>{e.preventDefault();code=document.getElementById('reviewCode').value.trim();return read();};return;
    }
    const header=card('<h2>'+esc(data.name)+' 軽食提案</h2><p role="status">'+(data.accepted?'承認済み・3画面に反映済み':data.applied?'上長の確認待ち。現在の提案は3画面に反映済みです。':'承認待ち。内容を確認して承認すると、次の3画面に自動で設定されます。')+'</p>'+mealDestinations()+'<p class="subtle">店舗への発注と卓上注文の受付開始は別途行います。</p>');
    app.innerHTML=header+sharedMealBody(data)+(data.accepted?'':card('<button class="primary" id="reviewAccept">この提案を承認する</button><p role="status" id="acceptStatus"></p>'));
    const accept=document.getElementById('reviewAccept');if(!accept)return;
    accept.onclick=async()=>{
      if(accept.disabled||!window.confirm(data.name+'のこの軽食提案を承認しますか？'))return;
      accept.disabled=true;const note=document.getElementById('acceptStatus');note.textContent='承認を記録中…';
      try{await api('acceptSharedMeal');await read();window.scrollTo(0,0);}
      catch(err){note.textContent=netMsg(err);accept.disabled=false;}
    };
  }
  return read();
}

function proposalEditor(report){
  const lineHtml=(r,i)=>{
    const field=(key,label,type='text')=>'<label>'+label+'<input type="'+type+'" data-field="'+key+'" value="'+esc(r[key]??'')+'"'+(type==='number'?' min="0" step="1"':'')+'></label>';
    return '<details data-line="'+i+'"'+(!r.name?' open':'')+'><summary>'+esc(r.name||'新しい品目')+'　'+esc(r.date)+' '+esc(r.recv)+'</summary><div class="line-fields">'
      +field('name','品目名')+field('store','店舗')+field('date','販売日','date')+field('recv','受取時刻','time')+field('exp','賞味期限','datetime-local')
      +field('stock','予定数量（個）','number')+field('price','販売価格（ドリチケ枚数）','number')+field('cost','仕入単価（円）','number')
      +'<label>商品写真<input type="file" accept="image/*" data-photo></label>'+(r.img?'<img alt="商品写真" src="'+esc(r.img)+'">':'')
      +'<button type="button" class="link" data-remove>この行を外す</button></div></details>';
  };
  return '<section class="card proposal-edit"><h2>提案明細</h2><div id="proposalLines">'+report.draft.lines.map(lineHtml).join('')+'</div><button type="button" class="btn-sub" id="proposalAdd">品目を追加</button>'
    +'<div class="btns"><button type="button" id="saveProposal" class="btn-sub">下書き保存</button><label><input type="checkbox" id="approveProposal" '+(report.approved?'checked':'')+'> '+(report.approved?'承認済み（チェックを外して取り消し）':'承認してPOP・軽食管理・卓上注文に反映')+'</label></div><p class="meta">店舗への発注は別途行ってください。</p>'
    +'<p id="planStatus" role="status">'+(report.approved?'承認済み：POP・軽食管理・卓上注文に反映しました。':report.approvedAt?'下書き（前回の承認内容を公開中）':report.stockPreserved?'下書き（公開を取り消しました。以前の在庫設定は軽食管理に残っています）':'下書き')+'</p></section>';
}
function bindProposalEditor(report){
  const editor=app.querySelector('.proposal-edit'),lines=document.getElementById('proposalLines');
  const check=document.getElementById('approveProposal'),status=document.getElementById('planStatus');
  const dirty=()=>{report.approved=false;report.issue=null;if(report.review){report.review=null;document.getElementById('mealShare').outerHTML=mealShareBox(report);bindMealShare(report);}report.request=null;check.checked=false;check.disabled=false;status.textContent='未保存の変更があります';};
  function changeLine(row,key,value){
    dirty();row[key]=value;
    if(key==='price'||key==='img')for(const other of report.draft.lines)if(other.name===row.name)other[key]=value;
    // 手で変更した明細を印刷・保存時にも正とする。
    if (key !== 'img') { report.draft.sheetText='';report.sheet=null; }
  }
  lines.oninput=e=>{
    const key=e.target.dataset.field;if(!key)return;
    const row=report.draft.lines[Number(e.target.closest('[data-line]').dataset.line)];
    changeLine(row,key,e.target.value);
    if(key==='name'||key==='date'||key==='recv')e.target.closest('details').querySelector('summary').textContent=(row.name||'新しい品目')+'　'+row.date+' '+row.recv;
    if(key==='price')for(const el of lines.querySelectorAll('[data-field="price"]')){
      const r=report.draft.lines[Number(el.closest('[data-line]').dataset.line)];if(el!==e.target&&r.name===row.name)el.value=r.price;
    }
  };
  lines.onchange=async e=>{
    if(e.target.dataset.field){updateProposalPreview(report);app.querySelector('.osaka-plan').outerHTML=osakaApprovalBody(report,false);return;}
    if(!e.target.hasAttribute('data-photo')||!e.target.files[0])return;
    const r=report.draft.lines[Number(e.target.closest('[data-line]').dataset.line)];
    report.readingPhoto=true;editor.inert=true;
    try{changeLine(r,'img',await shrinkImage(e.target.files[0]));updateProposalPreview(report);render();}catch(err){status.textContent=errMsg(err);}
    finally{report.readingPhoto=false;editor.inert=false;}
  };
  lines.onclick=e=>{
    if(!e.target.closest('[data-remove]'))return;
    dirty();report.draft.lines.splice(Number(e.target.closest('[data-line]').dataset.line),1);report.draft.sheetText='';updateProposalPreview(report);render();
  };
  document.getElementById('proposalAdd').onclick=()=>{
    dirty();const last=report.draft.lines.at(-1)||{};
    report.draft.lines.push({name:'',source:'',store:last.store||'',date:last.date||report.original.days[0]?.date||'',recv:last.recv||'',exp:'',stock:'',price:'',cost:'',img:''});
    report.draft.sheetText='';updateProposalPreview(report);render();
    app.querySelector('.proposal-edit details:last-child input')?.focus();
  };
  async function save(action){
    const publish=action==='approveMealPlan',withdraw=action==='withdrawMealPlan';
    if(report.saving||report.readingPhoto)return;
    report.saving=true;const request=report.request?.action===action?report.request:{action,id:crypto.randomUUID()};report.request=request;
    app.inert=true;status.textContent=withdraw?'承認を取り消し中…':publish?'承認内容を反映中…':'保存中…';
    try{
      const state=await call('portal',{action,pin:S.admin.pin,event:report.original.id,
        revision:report.revision,request:request.id,...(withdraw?{}:{draft:report.draft}),...(action==='saveMealPlan'?{stores:mealReviewStores(report)}:{})});
      Object.assign(report,state);report.request=null;report.review=state.review||null;report.issue=null;
      if(publish){report.legacyWithdrawal=false;report.stockPreserved=false;}
      if(publish||withdraw)window.frameElement?.dispatchEvent(new Event('portal:published'));
      updateProposalPreview(report);render();
      if(!publish&&!withdraw){
        const share=document.getElementById('mealShare');
        const message=report.review?.grants.code?'保存しました。提案用URLと承認コードをコピーできます。'
          :state.approvalIssue?'下書きを保存しました。URLの発行には次の項目を確認してください。'+state.approvalIssue
          :'保存しました。コード付きリンクの共有は停止中です。';
        document.getElementById('planStatus').textContent=message;
        share.querySelector('[data-share-status]').textContent=message;
        if(report.review?.grants.code)share.scrollIntoView({block:'start'});
      }
    }catch(err){check.checked=report.approved;status.textContent=errMsg(err);}
    finally{report.saving=false;app.inert=false;}
  }
  document.getElementById('saveProposal').onclick=()=>save('saveMealPlan');
  check.onchange=()=>{
    const withdrawing=!check.checked;
    check.checked=!!report.approved;
    const message=withdrawing
      ? 'この軽食提案の承認を取り消し、下書きに戻しますか？'+(report.legacyWithdrawal?' 承認前の控えがないため、対象品目の公開を止め、軽食管理の在庫は残します。':' POP・軽食管理・卓上注文への今回の反映を取り消します。')
      : 'この軽食提案を承認し、POP・軽食管理・卓上注文に反映しますか？';
    if(!window.confirm(message))return;
    return save(withdrawing?'withdrawMealPlan':'approveMealPlan');
  };
}
function downloadProposalHtml(report) {
  const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(report.title)}</title>
<style>*{box-sizing:border-box}body{margin:0;padding:clamp(8px,2vw,24px);background:#f6f7f9}${osakaPlanCss}</style>
</head><body>${osakaApprovalBody(report, false)}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = report.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') + '.html';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

function renderOsakaApproval() {
  hideBar();
  const report = S.admin.approval;
  app.innerHTML = `<style>${osakaPlanCss+mealReviewCss}</style><nav class="plan-tools" aria-label="承認資料の操作"><button class="btn-sub" id="approvalBack">提案メニューへ</button><button class="btn-sub" id="approvalDownload">HTMLをダウンロード</button><button class="btn-sub" id="approvalPdf">PDFをダウンロード</button><button class="btn-sub" id="approvalPrint">印刷</button></nav>${mealShareBox(report)}${proposalEditor(report)}<details class="sheet-import"><summary>発注計画表を読み込む</summary><label for="planPaste">「店舗」の見出しから「目標利益合計」の金額行までをコピーして貼り付け</label><textarea id="planPaste"></textarea><label for="ticketRate">ドリチケ1枚の換算額（円・任意）</label><input id="ticketRate" inputmode="numeric" placeholder="要確認"><button class="btn-sub" id="planRead">この大会の資料に反映</button></details>${report.sheet ? '' : '<p class="plan-guide">発注計画表を読み込むと、商品別の単価・数量と店舗別のTGTを取り込めます。</p>'}${osakaApprovalBody(report, false)}`;
  document.getElementById('planRead').onclick = () => {
    try {
      const rawRate = document.getElementById('ticketRate').value.trim();
      const rate = osakaYen(rawRate);
      if (rawRate && !(rate > 0)) throw Error('ドリチケの換算額を確認してください。');
      const plan = parseOsakaApprovalPlan(document.getElementById('planPaste').value, rate);
      const prior=report.draft.lines;
      const imported=plan.stores.flatMap(store=>store.items.flatMap(item=>item.slots.map(([slot,qty])=>{
        const when=proposalSlot(slot,report.original),same=prior.find(r=>r.name===item.name&&r.store===store.name&&r.date===when.date&&r.recv===when.recv);
        return {...when,source:same?.source||'',store:store.name,name:item.name,exp:same?.exp||'',stock:String(qty),price:String(item.tickets??''),
          cost:String(item.unitCost),img:same?.img||report.products.get(item.name)?.img||''};
      })));
      report.draft={lines:imported,sheetText:document.getElementById('planPaste').value,rate:rawRate};report.approved=false;report.request=null;report.review=null;report.issue=null;
      updateProposalPreview(report);
      render();
    } catch (error) { toast(errMsg(error)); }
  };
  bindMealShare(report);bindProposalEditor(report);
  const sheet = app.querySelector('.osaka-plan');
  const updateCost = input => {
    const value = input.value.trim();
    const cost = osakaYen(value);
    const invalid = value !== '' && cost === null;
    input.setCustomValidity(invalid ? '仕入単価は0以上の整数（円）で入力してください。' : '');
    input.setAttribute('aria-invalid', String(invalid));
    input.closest('dd').querySelector('.print-cost').textContent = cost === null ? '要確認' : cost.toLocaleString('ja-JP') + '円';
    if (value) report.costs.set(input.dataset.costKey, value);
    else report.costs.delete(input.dataset.costKey);
  };
  sheet.oninput = event => {
    if (event.target.matches('input[data-cost-key]')) updateCost(event.target);
  };
  const ready = () => {
    sheet.querySelectorAll('input[data-cost-key]').forEach(updateCost);
    const invalid = sheet.querySelector('input:invalid');
    if (invalid) invalid.reportValidity();
    return !invalid;
  };
  document.getElementById('approvalBack').onclick = () => { delete S.admin.approval; S.view = 'adminList'; render(); };
  document.getElementById('approvalPrint').onclick = () => { if(ready()){updateProposalPreview(report);render();window.print();} };
  document.getElementById('approvalDownload').onclick = () => {
    if (!ready()) return;
    try {
      updateProposalPreview(report);
      downloadProposalHtml(report);
    } catch (error) {
      toast('HTMLを保存できませんでした。' + errMsg(error));
    }
  };
  const download = document.getElementById('approvalPdf');
  download.onclick = async () => {
    if (download.disabled || !ready()) return;
    download.disabled = true;
    download.textContent = 'PDFを作成中…';
    try {
      updateProposalPreview(report);
      const article = document.createElement('template');
      article.innerHTML = osakaApprovalBody(report, false);
      const { downloadProposalPdf } = await import('./meal-proposal-pdf.js?v=1');
      await downloadProposalPdf(report.title, article.content.firstElementChild);
    } catch (error) {
      toast('PDFを保存できませんでした。' + errMsg(error));
    } finally {
      download.disabled = false;
      download.textContent = 'PDFをダウンロード';
    }
  };
}

Object.assign(window, { openOsakaApproval, renderOsakaApproval, openSharedMealReview });
