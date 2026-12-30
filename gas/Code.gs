/**
 * 軽食 在庫管理アプリ（Google Apps Script / スプレッドシート連携）
 *
 * シート構成
 *   イベント         : イベントID / イベント名 / スタッフPIN / 有効 / 更新日時
 *   在庫設定     : イベントID / イベント名 / 開催日 / 表示順 / 品目 / 在庫数 / 店舗 / 受取時間 / 賞味期限 / 受取方法 / 住所 / 電話 / 支払方法 / 支払金額   ← 開催日ごとに設定
 *   在庫切れログ : 記録日時 / イベントID / イベント名 / 開催日 / 品目 / 入力者 / 状態 / 取消日時 / 取消者 / リクエストID / 在庫切れ時刻 / 備考
 *   日次残数     : イベントID / イベント名 / 開催日 / 品目 / 在庫数 / 期限切れ数 / 消費数 / 在庫切れ時刻 / 入力者 / 記録日時
 */

const SPREADSHEET_ID = '1lBZbAOruZRdXtgd28UfQmsqQb0FgwO_kZZBTRCTA1p8';
const TZ = 'Asia/Tokyo';
const SH = { TOURN: 'イベント', STOCK: '在庫設定', LOG: '在庫切れログ', CLOSE: '日次残数', POP: 'POP設定', TABLE: '卓', ORDER: '注文', NOTIFY: '通知待ち', RECV: '受取記録', DRINK: 'ドリンク', DOUT: 'ドリンク品切れ', PUSH: 'プッシュ購読' };
const HEAD = {
  [SH.TOURN]: ['イベントID', 'イベント名', 'スタッフPIN', '有効', '更新日時', '注文受付', '受付時間', '注文トークン'],
  [SH.STOCK]: ['イベントID', 'イベント名', '開催日', '表示順', '品目', '在庫数', '店舗', '受取時間', '賞味期限', '受取方法', '住所', '電話', '支払方法', '支払金額'],
  [SH.LOG]: ['記録日時', 'イベントID', 'イベント名', '開催日', '品目', '入力者', '状態', '取消日時', '取消者', 'リクエストID', '在庫切れ時刻', '備考'],
  [SH.CLOSE]: ['イベントID', 'イベント名', '開催日', '品目', '在庫数', '期限切れ数', '消費数', '在庫切れ時刻', '入力者', '記録日時'],
  [SH.POP]: ['品目', '価格', '写真', '更新日時'], // デジタルPOP用。品目名（受取時間などの（ ）を外した名前）ごとに1行。イベントをまたいで使い回す
  [SH.TABLE]: ['イベントID', '卓番号', '席数', 'トークン', '有効', '更新日時', 'フロア'], // 卓上注文のQR。トークンを作り直すと過去のQRが一斉に失効する。フロアはスタッフ画面の担当ボタンのまとまり
  [SH.ORDER]: ['注文ID', '明細番号', 'イベントID', 'イベント名', '開催日', '卓', '席', '品目', '個数', 'ドリチケ', '状態', '取消理由', '照会キー', 'リクエストID', '受付日時', '担当者', '担当端末', '担当日時', '完了日時', '操作履歴'],
  [SH.NOTIFY]: ['通知ID', '種別', '本文', '状態', '作成日時', '送信日時', '試行回数', 'エラー'], // 外部通知はロックの外で、ここを経由して送る
  // 受取済みのチェック。店舗×受取時間ごとに1行だけ持つ（押し直すと上書き、取消すと行が消える）
  [SH.RECV]: ['イベントID', 'イベント名', '開催日', '店舗', '受取時間', '状態', '受取日時', '担当者', '記録日時'],
  // 卓上注文で頼めるドリンク。イベントごとにほとんど変わらないので全イベント共通で1つだけ持つ
  [SH.DRINK]: ['品目', 'ドリチケ', '表示順', '有効', '更新日時'],
  // 品切れにしたドリンク。イベント×開催日×品目ごとに1行だけ持ち、戻すと行が消える（受取記録と同じ作り）
  [SH.DOUT]: ['イベントID', '開催日', '品目', '記録日時', '入力者'],
  // 端末への通知（Webプッシュ）の登録。端末（エンドポイント）ごとに1行で、やめると行が消える
  [SH.PUSH]: ['イベントID', 'エンドポイント', 'p256dh', 'auth', '担当者', '登録日時', '失敗回数'],
};
// 文字列として保持する列（日付・PIN・時刻の自動変換を防ぐ）
const TEXT_COLS = {
  // 支払金額は「38,000円」「７，４８０円」のように書かれるので数値にせず文字のまま持つ
  [SH.TOURN]: [1, 3, 7, 8], [SH.STOCK]: [1, 3, 8, 9, 12, 13, 14], [SH.LOG]: [2, 4, 10, 12], [SH.CLOSE]: [1, 3, 8], [SH.POP]: [1, 3],
  [SH.TABLE]: [1, 2, 4], [SH.ORDER]: [1, 3, 5, 6, 7, 13, 14], [SH.NOTIFY]: [1], [SH.RECV]: [1, 3, 5],
  [SH.DRINK]: [1], [SH.DOUT]: [1, 2, 3], [SH.PUSH]: [1, 2, 3, 4],
};
const TIME_COLS = {
  [SH.TOURN]: [5], [SH.LOG]: [1, 8, 11], [SH.CLOSE]: [10], [SH.POP]: [4],
  [SH.TABLE]: [6], [SH.ORDER]: [15, 18, 19], [SH.NOTIFY]: [5, 6], [SH.RECV]: [7, 9],
  [SH.DRINK]: [5], [SH.DOUT]: [4], [SH.PUSH]: [6],
};
/* 注文の設定（必要なら変える） */
const ORD = {
  CLOSED_MIN: 10,        // 終わった明細を通知のために返す時間（分）
  MAX_QTY: 5,        // 1注文の合計個数
  MAX_KINDS: 5,      // 1注文の品目の種類
  SEAT_SEC: 60,      // 同じ卓×席の間隔（秒）
  TABLE_MAX: 5,      // 1つの卓からの注文数
  TABLE_SEC: 600,    // その集計期間（秒）
  OPEN_MAX: 50,      // 未完了の明細がこれを超えたら新規受付を止める（数えるのは行＝明細）
  LIST_MAX: 120,     // スタッフ画面に返す未完了明細の上限。OPEN_MAX より十分大きくして、
                     //   上限の直前に5品目の注文が入っても古い明細が隠れないようにする
};

/* ---------- Web アプリ ---------- */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('軽食 在庫管理')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/** 外部に置いた画面（GitHub Pages など）からの API 呼び出し。本文は {"fn": 関数名, "args": [...]} の JSON */
const API = {
  getTournaments: getTournaments, staffLogin: staffLogin, getDayState: getDayState,
  markSoldOut: markSoldOut, cancelSoldOut: cancelSoldOut, submitClose: submitClose, markReceived: markReceived,
  adminList: adminList, adminSave: adminSave, adminSetActive: adminSetActive,
  getPopState: getPopState, getPopImages: getPopImages, adminPopList: adminPopList, adminPopSave: adminPopSave,
  getOrderMenu: getOrderMenu, placeOrder: placeOrder, getOrder: getOrder, setOrder: setOrder,
  adminTables: adminTables, adminSaveTable: adminSaveTable, adminOrderOpen: adminOrderOpen,
  adminOrderToken: adminOrderToken, adminSetTables: adminSetTables, adminPreviewTables: adminPreviewTables,
  adminDrinks: adminDrinks, adminSaveDrinks: adminSaveDrinks, markDrinkOut: markDrinkOut,
  adminDeleteCount: adminDeleteCount, adminDeleteTournament: adminDeleteTournament,
  getPushKey: getPushKey, savePush: savePush, deletePush: deletePush,
};
Object.defineProperty(API, 'portal', { get: () => portalApi_ }); // 大阪版のみ
function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const fn = API[req.fn];
    if (!fn) throw new Error('不明な操作です');
    out = { ok: true, result: fn.apply(null, req.args || []) };
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- スプレッドシートのメニュー ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('軽食アプリ')
    .addItem('初期設定', 'setup')
    .addItem('管理者PINを表示', 'showAdminPin')
    .addItem('管理者PINを再発行', 'resetAdminPin')
    .addItem('通知のトリガーを設定', 'setupTriggers')
    .addItem('通知をテスト送信', 'testNotify')
    .addItem('端末への通知をテスト送信', 'testPush')
    .addItem('設定メモを作る・更新', 'setupInfo')
    .addToUi();
}

function setup() {
  const book = book_();
  book.setSpreadsheetTimeZone(TZ);
  Object.keys(HEAD).forEach(function (name) {
    const sh = book.getSheetByName(name) || book.insertSheet(name);
    const h = HEAD[name];
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground('#f1f3f4');
    sh.setFrozenRows(1);
    (TEXT_COLS[name] || []).forEach(function (c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
    (TIME_COLS[name] || []).forEach(function (c) { sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat('yyyy/mm/dd hh:mm:ss'); });
  });
  closeColors_(book.getSheetByName(SH.CLOSE));
  tournaments_().forEach(function (t) { tournSheet_(t.id, t.name); }); // 既存のイベントにも集計シートを用意
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('ADMIN_PIN')) p.setProperty('ADMIN_PIN', newPin_());
  showAdminPin();
}

/**
 * 日次残数シートの期限切れ数（F列）を自動で色分けする（条件付き書式）。
 * 薄い赤：在庫数−消費数（＝期限切れ数）が在庫数の半分以上 / 薄い青：期限切れ数が0 / 薄い緑：それ以外
 * （上のルールが優先される）
 */
function closeColors_(sh) {
  if (!sh || !sh.setConditionalFormatRules) return;
  const range = sh.getRange('F2:F');
  const red = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(ISNUMBER($E2),ISNUMBER($G2),$E2>0,$E2-$G2>=$E2/2)')
    .setBackground('#f4cccc').setRanges([range]).build();
  const blue = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(ISNUMBER($F2),$F2=0)')
    .setBackground('#cfe2f3').setRanges([range]).build();
  const green = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=ISNUMBER($F2)')
    .setBackground('#d9ead3').setRanges([range]).build();
  sh.setConditionalFormatRules([red, blue, green]);
}

function showAdminPin() {
  const msg = '管理者PIN: ' + PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* エディタから実行した場合 */ }
  Logger.log(msg);
}

function resetAdminPin() {
  PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', newPin_());
  showAdminPin();
}

/* ---------- スタッフ用 API ---------- */

function getTournaments() {
  return {
    today: bizDate_(),   // 0〜4時台は前日を既定にする（注文の記録日と合わせる）
    list: tournaments_().filter(function (t) { return t.active; }).map(function (t) { return { id: t.id, name: t.name }; }),
  };
}

function staffLogin(tid, pin) {
  const t = staff_(tid, pin);
  return { name: t.name, days: Object.keys(config_(t.id)).sort(), today: bizDate_() };
}

function getDayState(tid, pin, date) {
  const t = staff_(tid, pin);
  const st = state_(t, date);
  st.orders = openOrders_(tid, date);   // 未完了の注文だけ。完了履歴は返さない（取得が重くならないように）
  st.orderOpen = t.orderOpen;
  st.orderOpenNow = !!(t.orderOpen && inHours_(t.orderHours));  // 受付中でも受付時間外なら false
  st.orderHours = t.orderHours;
  // 卓の一覧も返す。スタッフ画面が「何階の担当か」のボタンを作るのに使う。
  // 注文が1件も入っていない時点でも選べるようにするため、注文から推測せずここで渡す
  const tbs = tables_(str_(tid)).filter(function (x) { return x.active; });
  st.tables = tbs.map(function (x) { return x.table; });
  // フロア（「B2」「6F」など）を決めてある卓だけ返す。決めていなければ画面が百の位でまとめる。
  // 卓番号の百の位が階と一致しない会場（B2に100〜400番台が全部ある）があるため
  st.tableFloors = {};
  tbs.forEach(function (x) { if (x.floor) st.tableFloors[x.table] = x.floor; });
  st.drinks = drinkList_(str_(tid), date);   // 品切れボタンを出すため、スタッフ画面にも渡す
  st.closed = closedOrders_(tid, date);      // 直前に終わった明細。端末への通知が「配膳完了」を出すのに使う
  st.alerts = dayAlerts_(st, date);          // 30分前の知らせ（賞味期限・受取）。端末への通知が使う
  return st;
}

/**
 * 直前（ORD.CLOSED_MIN 分以内）に完了・取消になった明細。
 * 完了すると openOrders_ から消えるので、消えただけでは完了か取消か分からない。
 * 通知で「配膳完了」と出すために、終わったものを短い間だけ返す。
 */
function closedOrders_(tid, date) {
  const lim = Date.now() - ORD.CLOSED_MIN * 60000;
  const out = [];
  orderRows_().forEach(function (r) {
    if (str_(r[2]) !== tid || ds_(r[4]) !== date) return;
    const s = str_(r[10]);
    if (s !== '完了' && s !== '取消') return;
    const at = r[18] instanceof Date ? r[18].getTime() : 0;
    if (!at || at < lim) return;
    const o = rowToOrder_(r);
    o.state = s;
    out.push(o);
  });
  return out.slice(-ORD.LIST_MAX);
}

/**
 * 在庫切れを記録する。clientAt は端末でボタンを押した時刻（オフライン再送時も押した時刻で記録するため）。
 * outAt（HH:MM）を指定すると、後から記録する場合の実際の在庫切れ時刻として扱う（5時より前は翌日）。note は備考。
 */
function markSoldOut(tid, pin, date, names, staff, reqId, clientAt, outAt, note) {
  const t = staff_(tid, pin);
  return withLock_(function () {
    const log = rows_(SH.LOG);
    if (reqId && log.some(function (r) { return str_(r[9]) === reqId; })) return state_(t, date); // 二重送信
    const valid = (config_(t.id)[date] || []).map(function (i) { return i.name; });
    const active = new Set(log.filter(function (r) {
      return str_(r[1]) === t.id && ds_(r[3]) === date && str_(r[6]) === '有効';
    }).map(function (r) { return str_(r[4]); }));
    const at = when_(clientAt);
    let outTime = at;
    const hm = str_(outAt);
    if (hm) {
      const m = hm.match(/^(\d{1,2}):(\d{2})$/);
      if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('在庫切れ時刻が正しくありません');
      outTime = new Date(date + 'T' + ('0' + m[1]).slice(-2) + ':' + m[2] + ':00+09:00');
      if (+m[1] < 5) outTime = new Date(outTime.getTime() + 864e5); // 深夜（0〜4時台）は開催日の翌日
      if (outTime.getTime() > Math.max(at.getTime(), Date.now()) + 5 * 60000) throw new Error('在庫切れ時刻が記録時刻より後になっています');
    }
    const add = [];
    (names || []).forEach(function (n) {
      n = String(n);
      if (valid.indexOf(n) < 0) throw new Error('「' + n + '」はこの日の品目にありません');
      if (active.has(n)) return; // 他のスタッフが記録済み
      active.add(n);
      add.push([at, t.id, t.name, date, n, str_(staff), '有効', '', '', reqId || '', outTime, str_(note).slice(0, 200)]);
    });
    append_(SH.LOG, add);
    // すでに期限切れ数を送ってある品目にも時刻を入れる。会場では閉店後にまとめて入力することがあり、
    // 「期限切れ数を先に送る → あとから在庫切れを押す」の順だと日次残数が空のままになるため
    syncCloseTime_(t.id, date, add.map(function (r) { return r[4]; }), hm_(outTime));
    return state_(t, date);
  });
}

/** 日次残数の在庫切れ時刻（H列）を後から書き換える。hm が空なら消す */
function syncCloseTime_(tid, date, names, hm) {
  if (!names || !names.length) return;
  const set = {};
  names.forEach(function (n) { set[str_(n)] = 1; });
  const sh = sheet_(SH.CLOSE);
  const rows = rows_(SH.CLOSE);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (str_(r[0]) !== tid || ds_(r[2]) !== date || !set[str_(r[3])]) continue;
    if (rhm_(r[7]) === hm) continue; // 同じなら書かない（無駄な書き込みを減らす）
    sh.getRange(i + 2, 8).setValue(hm);
  }
}

function cancelSoldOut(tid, pin, date, name, staff) {
  const t = staff_(tid, pin);
  return withLock_(function () {
    const sh = sheet_(SH.LOG);
    const log = rows_(SH.LOG);
    let hit = false;
    for (let i = log.length - 1; i >= 0; i--) {
      const r = log[i];
      if (str_(r[1]) === t.id && ds_(r[3]) === date && str_(r[4]) === name && str_(r[6]) === '有効') {
        sh.getRange(i + 2, 7, 1, 3).setValues([['取消', new Date(), str_(staff)]]);
        hit = true;
      }
    }
    // 取り消したら日次残数の時刻も消す。残すと、在庫切れでないのに時刻だけ残って集計が狂う
    if (hit) syncCloseTime_(t.id, date, [name], '');
    return state_(t, date);
  });
}

/** 期限切れ数を記録する。送信された品目のみ記録し、同じ品目の既存データは上書き */
function submitClose(tid, pin, date, entries, staff, clientAt) {
  const t = staff_(tid, pin);
  return withLock_(function () {
    const items = config_(t.id)[date] || [];
    if (!items.length) throw new Error('この日の品目が設定されていません');
    const outTime = {};
    state_(t, date).items.forEach(function (i) { outTime[i.name] = i.soldOut ? i.soldOut.time : ''; });
    const byName = {};
    (entries || []).forEach(function (e) { byName[String(e.item)] = e.remain; });
    const at = when_(clientAt);
    const add = [];
    items.forEach(function (it) {
      if (!Object.prototype.hasOwnProperty.call(byName, it.name)) return;
      const v = byName[it.name];
      const n = Number(v);
      if (v === '' || v == null || !Number.isInteger(n) || n < 0) throw new Error('「' + it.name + '」の期限切れ数が正しくありません');
      add.push([t.id, t.name, date, it.name, it.stock, n, it.stock - n, outTime[it.name], str_(staff), at]);
    });
    if (!add.length) throw new Error('期限切れ数を1つ以上入力してください');
    const sent = new Set(add.map(function (r) { return r[3]; }));
    replace_(SH.CLOSE, function (r) { return str_(r[0]) === t.id && ds_(r[2]) === date && sent.has(str_(r[3])); }, add);
    return state_(t, date);
  });
}

/**
 * 受取を「受取済み」にする。on が false なら取消。
 * 店舗×受取時間ごとに1行だけ持つので、押し直すと担当者と時刻が上書きされ、取消すと行が消える。
 * clientAt は端末でボタンを押した時刻（オフラインで溜めてから送っても、押した時刻で残す）。
 * 在庫は動かさない。現物を受け取ったかどうかの記録だけで、在庫切れや期限切れとは別に持つ。
 */
function markReceived(tid, pin, date, store, recv, staff, on, clientAt) {
  const t = staff_(tid, pin);
  return withLock_(function () {
    const st = str_(store), rc = str_(recv);
    const items = config_(t.id)[date] || [];
    // 設定にある受取だけ。打ち間違いや古い画面からの送信で、ありもしない受取の記録が増えないようにする
    const ok = items.some(function (i) { return str_(i.store) === st && str_(i.recv) === rc; });
    if (!ok) throw new Error('この日の受取にありません。画面を更新してください');
    ensureSheet_(SH.RECV);
    const add = on === false ? [] : [[t.id, t.name, date, st, rc, '受取済み', when_(clientAt), str_(staff), new Date()]];
    replace_(SH.RECV, function (r) {
      return str_(r[0]) === t.id && ds_(r[2]) === date && str_(r[3]) === st && rhm_(r[4]) === rc;
    }, add);
    return state_(t, date);
  });
}

/* ---------- 管理者用 API ---------- */

function adminList(pin) {
  admin_(pin);
  return tournaments_().map(adminInventoryView_);
}
function adminInventoryView_(t){
  const version=typeof portalMealMeta_==='function'?{stockVersion:portalMealMeta_(t.id).stockVersion||''}:{};
  const c = config_(t.id);
  return {
    id: t.id, name: t.name, staffPin: t.staffPin, active: t.active,
    ...version,
    days: Object.keys(c).sort().map(function (d) {
      // 支払いも返す。返さないと、管理画面で開いて保存し直したときに支払方法・支払金額が空で上書きされる
      return { date: d, items: c[d].map(function (i) { return { name: i.name, stock: i.stock, store: i.store, recv: i.recv, exp: i.exp, method: i.method, addr: i.addr, tel: i.tel, pay: i.pay, amt: i.amt }; }) };
    }),
  };
}

function adminSave(pin, f) {
  admin_(pin);
  return withLock_(function () {
    const name = str_(f.name);
    const sp = str_(f.staffPin);
    if (!name) throw new Error('イベント名を入力してください');
    if (!/^\d{4,8}$/.test(sp)) throw new Error('スタッフPINは数字4〜8桁で入力してください');
    const days = f.days || [];
    if (!days.length) throw new Error('開催日を1日以上登録してください');
    const id = str_(f.id) || ('T' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss'));
    let linkedMenu=null;
    if(typeof portalFinishStock_==='function' && f.id){
      const meta=portalMealMeta_(id);
      portalFinishStock_(id,meta);
      if(f.stockVersion!==undefined && f.stockVersion!==(meta.stockVersion||''))throw Error('軽食提案が承認され、在庫が更新されました。最新の在庫を開き直してください。');
      if(meta.stockVersion)linkedMenu=portalMealMenu_(id);
    }
    const seen = new Set();
    const stockRows = [];
    days.forEach(function (d) {
      const date = str_(d.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('開催日を入力してください');
      if (seen.has(date)) throw new Error(date + ' が重複しています');
      seen.add(date);
      const items = (d.items || []).filter(function (i) { return str_(i.name) || str_(i.stock); });
      if (!items.length) throw new Error(date + ' の品目を1つ以上登録してください');
      const names = new Set();
      items.forEach(function (i, k) {
        const base=str_(i.name);
        const candidates=(linkedMenu?.lines||[]).filter(r=>r.date===date&&(r.stockName===base||r.name===base||r.name===popBase_(base))&&r.store===str_(i.store)&&r.recv===hm2_(i.recv));
        const expiry=str_(i.exp).replace('T',' ');
        const linked=candidates.find(r=>r.stockName===base)||candidates.find(r=>r.exp===expiry)||(candidates.length===1?candidates[0]:null);
        const n = linked?.stockName||base;
        const s = Number(i.stock);
        if (!n) throw new Error(date + ' に品目名が空の行があります');
        if (names.has(n)) throw new Error(date + ' の「' + n + '」が重複しています');
        names.add(n);
        if (str_(i.stock) === '' || !Number.isInteger(s) || s < 0) throw new Error(date + ' の「' + n + '」の在庫数が正しくありません');
        const recv = str_(i.recv);
        if (recv && !hm2_(recv)) throw new Error(date + ' の「' + n + '」の受取時間が正しくありません');
        const exp = str_(i.exp).replace('T', ' ');
        if (exp && !validDT_(exp)) throw new Error(date + ' の「' + n + '」の賞味期限が正しくありません');
        stockRows.push([id, name, date, k + 1, n, s, str_(i.store), recv, exp, str_(i.method), str_(i.addr), str_(i.tel), str_(i.pay), str_(i.amt)]);
      });
    });
    // 注文受付・受付時間・注文トークンはイベント編集では触らない。列数を HEAD に合わせないと replace_ が書き戻しに失敗し、イベント一覧が消える
    const prev = rows_(SH.TOURN).filter(function (r) { return str_(r[0]) === id; })[0] || [];
    replace_(SH.TOURN, function (r) { return str_(r[0]) === id; }, [[id, name, sp, f.active ? '有効' : '無効', new Date(), str_(prev[5]), str_(prev[6]), str_(prev[7])]]);
    replace_(SH.STOCK, function (r) { return str_(r[0]) === id; }, stockRows);
    try { tournSheet_(id, name); } catch (e) { console.warn('イベントシートを作成できませんでした: ' + e); } // 失敗しても保存は有効
    return adminList(pin);
  });
}

/** イベントの表示・非表示（スタッフのログイン画面に出すか）だけを切り替える */
function adminSetActive(pin, id, active) {
  admin_(pin);
  return withLock_(function () {
    const v = rows_(SH.TOURN);
    for (let i = 0; i < v.length; i++) {
      if (str_(v[i][0]) === str_(id)) {
        sheet_(SH.TOURN).getRange(i + 2, 4, 1, 2).setValues([[active ? '有効' : '無効', new Date()]]);
        return adminList(pin);
      }
    }
    throw new Error('イベントが見つかりません');
  });
}

/* ---------- デジタルPOP（お客様向けの在庫表示） ---------- */

/**
 * POP画面用。PIN不要（品目名・価格・在庫の有無だけを返す）。表示中のイベントのみ。
 * 営業日は5時切り替え（0〜4時台は前日の開催日として扱う）。date を渡すとその日を返す（確認用）。
 */
function getPopState(tid, date) {
  const list = tournaments_().filter(function (t) { return t.active; });
  if (!tid) return { tournaments: list.map(function (t) { return { id: t.id, name: t.name }; }) };
  const t = list.filter(function (x) { return x.id === tid; })[0];
  if (!t) throw new Error('イベントが見つかりません（非表示のイベントは表示できません）');
  const now = new Date();
  const d = date || Utilities.formatDate(new Date(now.getTime() - 5 * 3600000), TZ, 'yyyy-MM-dd');
  const st = state_(t, d);
  const master = popMaster_(false);
  let salesItems=st.items,approved=false;
  if(typeof portalMealMenu_==='function'){const menu=portalMealMenu_(tid);salesItems=portalSaleItems_(menu,d,st.items);portalMenuMaster_(menu,master);approved=Array.isArray(menu?.lines);} // 大阪版のみ
  const items = salesItems.map(function (it) {
    return { base: it.base||popBase_(it.name), store: it.store, recv: it.recv, exp: it.exp, sold: !!it.soldOut };
  });
  const info = Object.create(null);
  items.forEach(function (it) { if (master[it.base] && !info[it.base]) info[it.base] = { price: master[it.base].price, v: master[it.base].v, img: master[it.base].has }; });
  if(approved)for(const it of salesItems){const m=info[it.base];if(m)m.planQty=(m.planQty||0)+it.stock;} // 大阪版のみ
  return { name: t.name, date: d, now: Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm'), items: items, info: info };
}

/** POP画面用：品目名の写真（data URL）を返す */
function getPopImages(names, tid) {
  const m = popMaster_(true), out = Object.create(null);
  if(tid&&typeof portalMealMenu_==='function'&&tournaments_().some(t=>t.id===tid&&t.active))portalMenuMaster_(portalMealMenu_(tid),m); // 大阪版のみ
  (names || []).slice(0, 100).forEach(function (n) { n = str_(n); if (m[n] && m[n].img) out[n] = m[n].img; });
  return out;
}

/** 管理画面用：イベントに含まれる品目名ごとの価格・写真 */
function adminPopList(pin, tid) {
  admin_(pin);
  const names = [];
  rows_(SH.STOCK).forEach(function (r) {
    if (str_(r[0]) !== tid) return;
    const b = popBase_(r[4]);
    if (b && names.indexOf(b) < 0) names.push(b);
  });
  const m = popMaster_(true);
  const list = names.map(function (n) { return { name: n, price: m[n] ? m[n].price : '', img: m[n] ? m[n].img : '' }; });
  if(typeof portalMealMenu_==='function')return portalEventPopList_(portalMealMenu_(tid),list); // 大阪版のみ
  return list;
}

/** 管理画面用：価格・写真を保存。img は undefined/null で変更なし、'' で削除、data URL で登録 */
function adminPopSave(pin, name, price, img, tid) {
  admin_(pin);
  name = tid?str_(name):popBase_(name);
  if (!name) throw new Error('品目名がありません');
  price = str_(price).replace(/[^\d]/g, '');
  if (img != null && img !== '' && !/^data:image\/(jpeg|png|webp);base64,/.test(img)) throw new Error('写真の形式が正しくありません');
  if (img && img.length > 49000) throw new Error('写真のサイズが大きすぎます');
  if(tid&&typeof portalEventPopSave_==='function')return portalEventPopSave_(pin,tid,name,price,img); // 大阪版のみ
  return withLock_(function () {
    const sh = sheet_(SH.POP);
    const v = rows_(SH.POP);
    let i = v.findIndex(function (r) { return str_(r[0]) === name; });
    const cur = i >= 0 ? v[i] : [name, '', '', ''];
    const row = [name, price === '' ? '' : Number(price), img == null ? str_(cur[2]) : img, new Date()];
    if (i < 0) { ensureRows_(sh, v.length + 2); i = v.length; }
    sh.getRange(i + 2, 1, 1, 4).setValues([row]);
    return { name: name, price: row[1], img: row[2] };
  });
}

/** 品目名から受取時間・店舗などの末尾の（ ）を外す */
/* ---------- 卓上注文 ----------
 * プレイヤーは PIN を持たないので placeOrder と getOrder は PIN 不要。そのぶん次で守る。
 *   ・卓ごとのトークン（QRのURLに入れる。作り直せば過去のQRが一斉に失効する）
 *   ・卓・席が「卓」シートに実在すること
 *   ・イベントが有効かつ「注文受付」が受付中、受付時間内であること
 *   ・個数・種類・回数の制限
 *   ・品目が本当に販売中かをサーバーで判定し直すこと（端末から来た値は信じない）
 * 注文は在庫を減らさない。依頼として記録するだけで、在庫切れの記録とは分ける。
 */

function bizDate_() { return Utilities.formatDate(new Date(new Date().getTime() - 5 * 3600000), TZ, 'yyyy-MM-dd'); }
function addDay_(d, n) { const x = new Date(d + 'T00:00:00+09:00'); x.setUTCDate(x.getUTCDate() + n); return Utilities.formatDate(x, TZ, 'yyyy-MM-dd'); }
/** 受取時刻の実際の日時。0〜4時台は開催日の翌日として扱う（画面側と同じ規則） */
/** 'H:MM' も 'HH:MM' も受ける。桁を揃えないと文字列比較が狂う（9:00 が 23:00 より後になる） */
function hm2_(v) { const m = str_(v).match(/^(\d{1,2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? String(+m[1]).padStart(2, '0') + ':' + m[2] : ''; }
/** 実在する日時か。書式だけ合っていて 2026-02-31 25:70 のような値は、文字列比較の販売判定を狂わせる */
function validDT_(v) {
  const m = str_(v).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || +m[4] > 23 || +m[5] > 59) return false;
  return d <= new Date(y, mo, 0).getDate();
}
function recvAt_(date, hm) { const t = hm2_(hm); if (!t) return ''; return (Number(t.slice(0, 2)) < 5 ? addDay_(date, 1) : date) + ' ' + t; }
function rnd_(n, chars) {
  const cs = chars || 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += cs.charAt(Math.floor(Math.random() * cs.length));
  return s;
}

/** いま注文できる品目（POPのまとめ名）。POPの「販売中」と同じ判定をサーバーでやり直す */
function onSale_(t, date) {
  const st = state_(t, date);
  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  const map = Object.create(null);   // 品目名はプレイヤーから来る。{} だと constructor が「販売中」になる
  let orderItems=st.items;
  if(typeof portalMealMenu_==='function')orderItems=portalSaleItems_(portalMealMenu_(t.id),date,orderItems); // 大阪版のみ
  orderItems.forEach(function (it) {
    if (it.soldOut) return;
    const r = recvAt_(date, it.recv);
    if (r && r > now) return;              // まだ受け取っていない
    if (it.exp && !(now < it.exp)) return; // 賞味期限を過ぎた
    map[it.base||popBase_(it.name)] = true;
  });
  // ドリンクは在庫も賞味期限も持たない。その日に品切れにされていなければ頼める
  drinkList_(t.id, date).forEach(function (d) { if (!d.soldOut) map[d.name] = true; });
  return map;
}

/* ---------- ドリンク（全イベント共通の一覧＋その日だけの品切れ） ---------- */

/** ドリンクの一覧。表示順の小さいものから。シートが無くても空として読む */
function drinks_() {
  return rowsSoft_(SH.DRINK).map(function (r) {
    return { name: str_(r[0]), price: num_(r[1]), order: Number(r[2]) || 0, active: str_(r[3]) !== '無効' };
  }).filter(function (x) { return x.name; }).sort(function (a, b) { return a.order - b.order; });
}

/** その日に品切れにされたドリンク。{品目: true} */
function drinkOut_(tid, date) {
  const m = Object.create(null);   // 品目名はプレイヤーから来るので継承プロパティを拾わせない
  rowsSoft_(SH.DOUT).forEach(function (r) {
    if (str_(r[0]) === str_(tid) && ds_(r[1]) === str_(date)) m[str_(r[2])] = true;
  });
  return m;
}

/** 注文画面・スタッフ画面に出すドリンク。品切れも soldOut を立てて返す（消さずに灰色で出すため） */
function drinkList_(tid, date) {
  const out = drinkOut_(tid, date);
  return drinks_().filter(function (x) { return x.active; }).map(function (x) {
    return { name: x.name, price: x.price, soldOut: !!out[x.name] };
  });
}

/** ドリンクをその日だけ品切れにする（on が false なら戻す）。スタッフPINで押せる */
function markDrinkOut(tid, pin, date, name, on, staff) {
  const t = staff_(tid, pin);
  const nm = str_(name);
  return withLock_(function () {
    // 一覧にあるドリンクだけ。古い画面からの送信で、ありもしない品目の行が増えないようにする
    if (!drinks_().some(function (d) { return d.active && d.name === nm; })) {
      throw new Error('そのドリンクは一覧にありません。画面を更新してください');
    }
    ensureSheet_(SH.DOUT);
    const add = on === false ? [] : [[t.id, date, nm, new Date(), str_(staff)]];
    replace_(SH.DOUT, function (r) {
      return str_(r[0]) === t.id && ds_(r[1]) === date && str_(r[2]) === nm;
    }, add);
    return drinkList_(t.id, date);
  });
}

/**
 * ドリンクの一覧をまとめて設定する。1行1品目で、行末の数字がドリチケ枚数になる。
 *   コーラ 1
 *   ハイボール 2
 *   #ホットコーヒー        ← 頭に # を付けた行は無効（消さずに残して隠す）
 * 書いた行がそのまま一覧になり、書かなかった品目は消える。その日の品切れの記録は残る
 * （同じ名前で入れ直すと品切れのまま出るので、必要なら戻してもらう）。
 */
function adminSaveDrinks(pin, spec) {
  admin_(pin);
  const rows = [], seen = Object.create(null);
  const now = new Date();
  str_(spec).split(/[\r\n]+/).forEach(function (line) {
    let t = str_(line).replace(/　/g, ' ').trim();
    if (!t) return;
    let active = '有効';
    if (/^[#＃]/.test(t)) { active = '無効'; t = t.replace(/^[#＃]\s*/, ''); }
    let price = '';
    const m = t.match(/^(.*\S)[\s,、]+(\d{1,2})$/);
    if (m) { t = m[1].trim(); price = Number(m[2]); }
    if (!t) return;
    if (t.length > 60) throw new Error('品目名が長すぎます：' + t);
    if (seen[t]) return;
    seen[t] = 1;
    rows.push([t, price, rows.length + 1, active, now]);
    if (rows.length > 60) throw new Error('ドリンクは60までにしてください');
  });
  return withLock_(function () {
    ensureSheet_(SH.DRINK);
    replace_(SH.DRINK, function () { return true; }, rows);
    return drinks_();
  });
}

/** ドリンクの一覧（管理画面用。無効のものも返す） */
function adminDrinks(pin) { admin_(pin); return drinks_(); }

function tables_(tid) {
  return rows_(SH.TABLE).filter(function (r) { return str_(r[0]) === tid; }).map(function (r) {
    return { table: str_(r[1]), seats: Number(r[2]) || 0, token: str_(r[3]), active: str_(r[4]) !== '無効', floor: str_(r[6]) };
  });
}

/** 受付時間（「11:00-23:00」形式。空なら時刻では絞らない）。終わりが始まりより小さいときは日をまたぐ */
/** 24時を超える書き方（28:00＝翌日の4時）も読む。深夜までの会場ではこの書き方が普通 */
function hmLate_(v) {
  const m = str_(v).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 47 || Number(m[2]) > 59) return null;
  return { hm: String(h % 24).padStart(2, '0') + ':' + m[2], over: h >= 24 };
}
/** 受付時間の書き方が読めるか。読めない書き方は受付を閉じるので、管理画面で知らせるために使う */
function inHoursValid_(hours) {
  const s = str_(hours).replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  if (!s) return true;
  const m = s.match(/^(\d{1,2}:\d{2})\s*[-~〜]\s*(\d{1,2}:\d{2})$/);
  return !!(m && hmLate_(m[1]) && hmLate_(m[2]));
}
function inHours_(hours) {
  const s = str_(hours).replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  if (!s) return true;                                   // 空欄は時刻で絞らない
  const m = s.match(/^(\d{1,2}:\d{2})\s*[-~〜]\s*(\d{1,2}:\d{2})$/);
  const a = m && hmLate_(m[1]), b = m && hmLate_(m[2]);
  if (!a || !b) return false;                            // 書式が違うときは開けない（書き損じで開きっぱなしにしない）
  // 日をまたぐか：片方だけが24時超え（10:00-28:00）なら必ずまたぐ。そうでなければ時刻の前後で決める
  const wrap = a.over === b.over ? a.hm > b.hm : b.over;
  const now = Utilities.formatDate(new Date(), TZ, 'HH:mm');
  return wrap ? (now >= a.hm || now <= b.hm) : (now >= a.hm && now <= b.hm);
}

function checkOrderOpen_(t) {
  if (!t.orderOpen) throw new Error('ただいま注文を受け付けていません');
  if (!inHours_(t.orderHours)) throw new Error('注文の受付時間外です（' + t.orderHours + '）');
}

/** 端末から来た品目を検証してそろえる。同じ品目は合算する */
function normItems_(items) {
  if (!items || !items.length) throw new Error('品目が選ばれていません');
  const map = Object.create(null), order = [];
  items.forEach(function (x) {
    const n = str_(x && x.name);
    const q = Number(x && x.qty);
    if (!n) throw new Error('品目名がありません');
    if (n.length > 60) throw new Error('品目名が長すぎます');
    if (!(q >= 1 && q <= ORD.MAX_QTY && q === Math.floor(q))) throw new Error('個数は1〜' + ORD.MAX_QTY + 'の整数で指定してください');
    if (!map[n]) { map[n] = 0; order.push(n); }
    map[n] += q;
  });
  if (order.length > ORD.MAX_KINDS) throw new Error('一度に選べるのは' + ORD.MAX_KINDS + '種類までです');
  let total = 0;
  const out = order.map(function (n) { total += map[n]; return { name: n, qty: map[n] }; });
  if (total > ORD.MAX_QTY) throw new Error('一度に注文できるのは合計' + ORD.MAX_QTY + '個までです');
  if (!out.length) throw new Error('品目が選ばれていません');
  return out;
}

function orderRows_() { return rows_(SH.ORDER); }
function rowToOrder_(r) {
  return { id: str_(r[0]), no: Number(r[1]) || 0, tid: str_(r[2]), date: ds_(r[4]), table: str_(r[5]), seat: str_(r[6]),
    name: str_(r[7]), qty: Number(r[8]) || 0, ticket: str_(r[9]), state: str_(r[10]), reason: str_(r[11]),
    at: r[14] instanceof Date ? hm_(r[14]) : '', by: str_(r[15]), takenAt: r[17] instanceof Date ? hm_(r[17]) : '' };
}
/** リクエストIDはイベントの中でだけ探す（他のイベントの注文を引き当てて照会キーを渡さないため） */
function findOrderByReq_(tid, reqId) {
  const hit = orderRows_().filter(function (r) { return str_(r[2]) === tid && str_(r[13]) === reqId; });
  if (!hit.length) return null;
  return { id: str_(hit[0][0]), key: str_(hit[0][12]), lines: hit.map(rowToOrder_) };
}
/** 未完了（受付・配達中）の注文。新しい順に ORD.LIST_MAX 件まで */
function openOrders_(tid, date) {
  const out = [];
  orderRows_().forEach(function (r) {
    if (str_(r[2]) !== tid || ds_(r[4]) !== date) return;
    const s = str_(r[10]);
    if (s !== '受付' && s !== '配達中') return;
    out.push(rowToOrder_(r));
  });
  return out.slice(-ORD.LIST_MAX);
}

function limitCheck_(tid, date, table, seat) {
  const now = Date.now();
  const tableIds = {};   // 卓の制限は「注文の数」で数える。明細の数で数えると5品目の1回で上限に達してしまう
  let seatLast = 0, open = 0;
  orderRows_().forEach(function (r) {
    if (str_(r[2]) !== tid || ds_(r[4]) !== date) return;
    const s = str_(r[10]);
    if (s === '受付' || s === '配達中') open++;
    if (!(r[14] instanceof Date)) return;
    const ms = r[14].getTime();
    if (str_(r[5]) === table) {
      if (now - ms <= ORD.TABLE_SEC * 1000) tableIds[str_(r[0])] = 1;
      if (str_(r[6]) === seat && ms > seatLast) seatLast = ms;
    }
  });
  if (open >= ORD.OPEN_MAX) throw new Error('注文が混み合っています。少し待ってからお願いします');
  if (seatLast && now - seatLast < ORD.SEAT_SEC * 1000) throw new Error('続けての注文は' + ORD.SEAT_SEC + '秒あけてください');
  if (Object.keys(tableIds).length >= ORD.TABLE_MAX) throw new Error('この卓からの注文が続いています。少し待ってからお願いします');
}
/** 注文IDは重ならないものを選ぶ（同じ秒に乱数が重なると、別の注文が同じIDになる） */
function newOrderId_() {
  const used = {};
  orderRows_().forEach(function (r) { used[str_(r[0])] = 1; });
  for (let i = 0; i < 20; i++) {
    const id = 'O' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + rnd_(5);
    if (!used[id]) return id;
  }
  throw new Error('注文を記録できませんでした。もう一度お願いします');
}

/** イベントの注文トークンを確かめる。QRはイベントに1枚で、卓と席はプレイヤーが選ぶ */
function orderTourn_(tid, token) {
  const t = tournaments_().filter(function (x) { return x.id === str_(tid) && x.active; })[0];
  if (!t) throw new Error('このイベントは注文を受け付けていません');
  if (!t.orderToken || t.orderToken !== str_(token)) throw new Error('このQRは使えません。スタッフにお知らせください');
  return t;
}

/** 注文画面用。QRの正しさを確かめ、卓の一覧（席数つき）と受付状況も返す。PIN不要 */
function getOrderMenu(tid, token) {
  const t = orderTourn_(tid, token);
  const st = getPopState(str_(tid), '');
  st.tables = tables_(str_(tid)).filter(function (x) { return x.active; }).map(function (x) { return { table: x.table, seats: x.seats }; });
  st.open = !!(t.orderOpen && inHours_(t.orderHours));
  st.hours = t.orderHours;
  // ドリンクは在庫設定に入れない（在庫も賞味期限も持たない）。全イベント共通の一覧から別枠で返す
  st.drinks = drinkList_(str_(tid), bizDate_());
  return st;
}

/** 注文を受け付ける。PIN不要 */
function placeOrder(tid, token, table, seat, items, reqId) {
  tid = str_(tid); table = str_(table); token = str_(token); seat = str_(seat); reqId = str_(reqId);
  if (!reqId || reqId.length > 40) throw new Error('リクエストIDがありません');
  if (table.length > 8 || seat.length > 8) throw new Error('卓・席の指定が正しくありません');

  // QRの確認を先にやる。これより前に再送の判定を置くと、リクエストIDを言い当てるだけで
  // トークン無しに他人の注文（照会キーを含む）を引き出せてしまう
  // トークンを先に確かめる。これより前に再送の判定を置くと、リクエストIDを言い当てるだけで
  // トークン無しに他人の注文（照会キーを含む）を引き出せてしまう
  orderTourn_(tid, token);
  const dup0 = findOrderByReq_(tid, reqId);
  if (dup0) return dup0;   // 保存できたのに応答が消えた場合の再送。受付終了後でも成功を返す

  const check = function () {
    const t = orderTourn_(tid, token);
    const tb = tables_(tid).filter(function (x) { return x.table === table && x.active; })[0];
    if (!tb) throw new Error('その卓は登録されていません。スタッフにお知らせください');
    const sn = Number(seat);
    if (!(sn >= 1 && sn <= tb.seats && sn === Math.floor(sn))) throw new Error('席番号が正しくありません');
    checkOrderOpen_(t);
    return { t: t, seat: String(sn) };   // 席は正規化して持つ（"01" と "1" で間隔制限をすり抜けさせない）
  };
  check();
  const list = normItems_(items);

  const made = withLock_(function () {
    // ロックを待っている間に、受付停止・トークン再発行・在庫切れ・期限到来が起きていることがある。
    // 保存の直前にもう一度ぜんぶ確かめる
    const again = findOrderByReq_(tid, reqId);
    if (again) return again;   // 受付終了後の再送でも、保存済みなら成功を返す
    const c = check();
    const date = bizDate_();
    const sale = onSale_(c.t, date);
    list.forEach(function (x) { if (!sale[x.name]) throw new Error('「' + x.name + '」はただいま注文できません'); });
    limitCheck_(tid, date, table, c.seat);
    const price = popPrices_();
    if(typeof portalMealMenu_==='function')portalMenuMaster_(portalMealMenu_(tid),price); // 大阪版のみ
    // ドリンクはPOP設定に無いので、一覧の枚数を足す。同じ名前がPOP設定にもあればそちらを優先する
    drinks_().forEach(function (d) { if (!price[d.name]) price[d.name] = { price: d.price }; });
    const now = new Date();
    const id = newOrderId_();
    const key = rnd_(12);
    const rows = list.map(function (x, i) {
      return [id, i + 1, tid, c.t.name, date, table, c.seat, x.name, x.qty,
        price[x.name] ? str_(price[x.name].price) : '', '受付', '', key, reqId, now, '', '', '', '', ''];
    });
    append_(SH.ORDER, rows);
    const label = list.map(function (x) { return x.name + (x.qty > 1 ? '×' + x.qty : ''); }).join('、');
    notifyPush_('注文', table + '番テーブルの' + c.seat + '番シートのプレイヤーに ' + label + ' を持っていってください。');
    return { id: id, key: key, lines: rows.map(rowToOrder_) };
  });
  // 端末への通知はここで送る。「通知待ち」を通すと最大1分遅れるためである。
  // 再送のとき（dup0）はここを通らないので、2重には鳴らない
  webPush_(tid);
  return made;
}

/** プレイヤーが自分の注文の状態を見る。照会キーが合うものだけ返す。PIN不要 */
function getOrder(id, key) {
  id = str_(id); key = str_(key);
  if (!id || !key) throw new Error('注文が指定されていません');
  const hit = orderRows_().filter(function (r) { return str_(r[0]) === id && str_(r[12]) === key; });
  if (!hit.length) throw new Error('注文が見つかりません');
  return { id: id, lines: hit.map(rowToOrder_) };
}

/** スタッフが状態を変える。配達中 / 完了 / 取消。no を 0 にするとその注文の全明細 */
function setOrder(tid, pin, id, no, state, staff, device, reason) {
  const t = staff_(tid, pin);
  id = str_(id); state = str_(state); staff = str_(staff); device = str_(device); reason = str_(reason);
  if (['配達中', '完了', '取消'].indexOf(state) < 0) throw new Error('状態が正しくありません');
  if (!staff) throw new Error('名前がありません');
  const n = Number(no) || 0;
  const res = withLock_(function () {
    const sh = sheet_(SH.ORDER);
    const all = orderRows_();
    const now = new Date();
    let held = null, done = 0, already = 0, odate = '';
    all.forEach(function (r, i) {
      if (str_(r[0]) !== id || str_(r[2]) !== tid) return;
      if (!odate) odate = ds_(r[4]);   // その注文の開催日。営業日とは限らない（前日の分を後から触ることがある）
      if (n && Number(r[1]) !== n) return;
      const cur = str_(r[10]);
      if (cur === '完了' || cur === '取消') return;                 // 終わった明細は動かさない
      if (state === '配達中' && cur === '配達中') {
        if (str_(r[16]) !== device) { held = str_(r[15]); return; } // 先に押した人が担当
        already++; return;                                          // 同じ端末からの再送。担当日時も通知もそのまま
      }
      const line = Utilities.formatDate(now, TZ, 'HH:mm') + ' ' + state + ' ' + staff;
      const hist = str_(r[19]) ? str_(r[19]) + ' / ' + line : line;
      const row = r.slice();
      row[10] = state;
      if (state === '取消') row[11] = reason;
      if (state === '配達中') { row[15] = staff; row[16] = device; row[17] = now; }
      if (state === '完了' || state === '取消') { row[18] = now; if (!str_(row[15])) { row[15] = staff; row[16] = device; } }
      row[19] = hist;
      sh.getRange(i + 2, 1, 1, HEAD[SH.ORDER].length).setValues([row]);
      done++;
    });
    if (!done && held) throw new Error(held + 'が配達中です');
    if (!done && already) return { id: id, orders: openOrders_(tid, odate || bizDate_()) }; // 再送。何も変えずに成功を返す
    if (!done) throw new Error('変更できる注文がありません');
    if (state === '配達中') notifyPush_('担当', staff + 'が届けに行きます。');
    return { id: id, orders: openOrders_(tid, odate || bizDate_()), pushed: done > 0 && (state === '配達中' || state === '完了') };
  });
  // 「届けに行く」「完了」を押したら、ほかの端末にも知らせる。
  // 二重に走るのを防ぎ、配り終わったことを全員が分かるようにするため。
  // ロックの外で送る。失敗しても操作は成立させる
  if (res.pushed) webPush_(tid);
  return res;
}

/* ---------- 卓の管理（管理画面） ---------- */

function adminTables(pin, tid) {
  admin_(pin);
  const t = tournaments_().filter(function (x) { return x.id === str_(tid); })[0];
  if (!t) throw new Error('イベントが見つかりません');
  // openNow は「いま実際に受け付けているか」。受付中でも受付時間外なら false。
  // 時間の書き方を間違えると全部の注文が静かに弾かれるので、管理画面で見えるようにする
  return { tables: tables_(str_(tid)), orderOpen: t.orderOpen, orderHours: t.orderHours, orderToken: t.orderToken,
    openNow: !!(t.orderOpen && inHours_(t.orderHours)), hoursOk: !str_(t.orderHours) || inHoursValid_(t.orderHours),
    drinks: drinks_() };   // ドリンクは全イベント共通。同じ画面で直せるようにここで返す
}

/** イベントの注文トークンを発行・再発行する。作り直すと、刷ってあるQRが一斉に使えなくなる */
function adminOrderToken(pin, tid) {
  admin_(pin);
  tid = str_(tid);
  return withLock_(function () {
    const sh = sheet_(SH.TOURN), all = rows_(SH.TOURN);
    let idx = -1;
    all.forEach(function (r, i) { if (str_(r[0]) === tid) idx = i; });
    if (idx < 0) throw new Error('イベントが見つかりません');
    const row = all[idx].slice();
    row[7] = rnd_(16); row[4] = new Date();
    sh.getRange(idx + 2, 1, 1, HEAD[SH.TOURN].length).setValues([row]);
    return { orderToken: row[7] };
  });
}

/**
 * 卓番号の書き方を解釈する。会場によって 101 始まりや 001 のようなゼロ付きがあるため、
 * 連番だけでなく自由に書けるようにする。
 *   「101-110」      → 101, 102, … 110
 *   「001-012」      → 001, 002, … 012（先頭が0なら桁をそろえる）
 *   「1,2,3」「A B」 → そのまま
 *   混ぜてもよい：「101-110, 201-205, VIP」
 * 区切りは カンマ・読点・空白・改行。
 */
/**
 * 卓番号を解釈して [{table, floor}] を返す。
 * 行の頭に「B2:」のように書くとフロア名になり、次のフロア名が出るまでの卓がそのフロアになる。
 *   B2: 100-102, 201-212
 *   6F: 600-620
 * フロア名を書かない行はフロアなし（スタッフ画面は百の位でまとめる従来どおりの動き）。
 * 卓番号そのものに「:」は使えないが、8文字以内という制限があるので実害はない。
 */
function parseTableRows_(spec) {
  const out = [], seen = {};
  let floor = '';
  const add = function (name) {
    name = str_(name);
    if (!name) return;
    if (name.length > 8) throw new Error('卓番号は8文字以内にしてください：' + name);
    if (seen[name]) return;
    seen[name] = 1; out.push({ table: name, floor: floor });
    if (out.length > 60) throw new Error('卓は60までにしてください');
  };
  str_(spec).replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .split(/[\r\n]+/).forEach(function (line) {
      const lm = line.match(/^\s*([^:\s,、][^:]{0,7})\s*:\s*([\s\S]*)$/);
      if (lm) { floor = lm[1].replace(/\s+$/, ''); line = lm[2]; }
      line.split(/[,、\s]+/).forEach(function (tk) {
        tk = str_(tk);
        if (!tk) return;
        const m = tk.match(/^(\d+)\s*[-−〜～]\s*(\d+)$/);
        if (!m) { add(tk); return; }
        const a = Number(m[1]), b = Number(m[2]);
        const w = /^0/.test(m[1]) ? m[1].length : 0;   // 先頭が0なら桁をそろえる
        if (!(b >= a)) throw new Error('範囲の指定が逆です：' + tk);
        if (b - a > 59) throw new Error('範囲が広すぎます：' + tk);
        for (let i = a; i <= b; i++) add(w ? String(i).padStart(w, '0') : String(i));
      });
    });
  if (!out.length) throw new Error('卓番号を入力してください');
  return out;
}

/** 卓番号だけを並べて返す（フロアを見ないところ用） */
function parseTableSpec_(spec) { return parseTableRows_(spec).map(function (x) { return x.table; }); }

/** 卓番号を解釈だけして返す（画面で確認するため）。[{table, floor}] を返す */
function adminPreviewTables(pin, spec) { admin_(pin); return parseTableRows_(spec); }

/**
 * 卓の一覧をまとめて設定する。spec に書いた卓がそのイベントの卓になる。
 * すでにある卓は席数をそのまま残す（個別に変えた席数が消えないように）。spec に無い卓は削除する。
 */
function adminSetTables(pin, tid, spec, seats) {
  admin_(pin);
  tid = str_(tid);
  const list = parseTableRows_(spec);
  const s = Number(seats);
  if (!(s >= 1 && s <= 20 && s === Math.floor(s))) throw new Error('席数は1〜20の整数で入力してください');
  return withLock_(function () {
    const old = {};
    rows_(SH.TABLE).forEach(function (r) { if (str_(r[0]) === tid) old[str_(r[1])] = r; });
    const now = new Date();
    const rows = list.map(function (x) {
      const n = x.table, o = old[n];
      return [tid, n, o ? (Number(o[2]) || s) : s, o ? str_(o[3]) : '', o ? str_(o[4]) || '有効' : '有効', now, x.floor];
    });
    replace_(SH.TABLE, function (r) { return str_(r[0]) === tid; }, rows);
    return tables_(tid);
  });
}

/** 卓を追加・変更する。token を 'new' にするとトークンを作り直す（過去のQRが失効する） */
function adminSaveTable(pin, tid, table, seats, active, token) {
  admin_(pin);
  tid = str_(tid); table = str_(table);
  if (!table || table.length > 8) throw new Error('卓番号を8文字以内で入力してください');
  const n = Number(seats);
  if (!(n >= 1 && n <= 20 && n === Math.floor(n))) throw new Error('席数は1〜20の整数で入力してください');
  return withLock_(function () {
    const sh = sheet_(SH.TABLE);
    const all = rows_(SH.TABLE);
    let idx = -1;
    all.forEach(function (r, i) { if (str_(r[0]) === tid && str_(r[1]) === table) idx = i; });
    const old = idx >= 0 ? str_(all[idx][3]) : '';
    const tk = (str_(token) === 'new' || !old) ? rnd_(16) : old;
    // フロアは一括設定で決めるので、ここでは今の値をそのまま残す（空で上書きしない）
    const row = [tid, table, n, tk, str_(active) === '無効' ? '無効' : '有効', new Date(), idx >= 0 ? str_(all[idx][6]) : ''];
    if (idx >= 0) sh.getRange(idx + 2, 1, 1, HEAD[SH.TABLE].length).setValues([row]);
    else append_(SH.TABLE, [row]);
    return tables_(tid);
  });
}

/** 注文受付の開閉と受付時間。緊急停止はこれ */
function adminOrderOpen(pin, tid, open, hours) {
  admin_(pin);
  tid = str_(tid);
  return withLock_(function () {
    const sh = sheet_(SH.TOURN);
    const all = rows_(SH.TOURN);
    let idx = -1;
    all.forEach(function (r, i) { if (str_(r[0]) === tid) idx = i; });
    if (idx < 0) throw new Error('イベントが見つかりません');
    const row = all[idx].slice();
    row[5] = open ? '受付中' : '停止';
    if (hours !== undefined && hours !== null) {
      const h = str_(hours);
      // 書式が違うものを保存すると、画面は「受付中」と出すのに注文は全部弾かれる
      if (h && !inHoursValid_(h)) throw new Error('受付時間は 11:00-23:00 の形で入力してください（深夜までなら 10:00-28:00）');
      row[6] = h;
    }
    if (!str_(row[7])) row[7] = rnd_(16);   // まだ無ければ、受付を開くときに注文トークンを作る
    row[4] = new Date();
    sh.getRange(idx + 2, 1, 1, HEAD[SH.TOURN].length).setValues([row]);
    // openNow / hoursOk も返す。返さないと画面側が undefined を入れてしまい、
    // 受付を開始した直後に「受付時間外。注文は届きません」と出る（実際は受け付けている）
    const h2 = str_(row[6]);
    return { orderOpen: !!open, orderHours: h2, orderToken: str_(row[7]),
      openNow: !!(open && inHours_(h2)), hoursOk: !h2 || inHoursValid_(h2) };
  });
}

/* ---------- 外部通知 ----------
 * ロックの中で外部に通信すると全部の書き込みが詰まるので、「通知待ち」シートに積むだけにして、
 * 1分おきの時間主導トリガー sendPending() が送る。失敗は試行回数を増やして次回に回す。
 * 送り先はスクリプトプロパティで切り替える（トークンはコードに書かない）。
 *   NOTIFY_KIND = discord | slack | line | mail | （空＝送らない）
 *   DISCORD_WEBHOOK / SLACK_WEBHOOK / LINE_TOKEN + LINE_TO / NOTIFY_MAIL
 */

function notifyPush_(kind, text) {
  try {
    append_(SH.NOTIFY, [['N' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + rnd_(3, '0123456789'), kind, text, '未送信', new Date(), '', 0, '']]);
    return true;
  } catch (e) { return false; }   // 通知の失敗で注文を失わない
}

/** 「送信中」のまま取り残された通知か。外部通信の途中で実行が打ち切られると、誰も拾い直さない */
function stale_(r, now) {
  if (str_(r[3]) !== '送信中') return false;
  const at = r[5] instanceof Date ? r[5].getTime() : (r[4] instanceof Date ? r[4].getTime() : 0);
  return !at || now - at > 5 * 60000;
}

/** 1分おきのトリガーから呼ぶ。未送信をまとめて送る */
function sendPending() {
  const p = PropertiesService.getScriptProperties();
  const base = str_(p.getProperty('NOTIFY_KIND'));
  const sh = sheet_(SH.NOTIFY);
  // 1. ロックを取って送る分を「送信中」にする。こうしないと、1分おきのトリガーが重なったとき
  //    同じ通知を2回送る。また、注文の書き込みと行がぶつからない
  const now = Date.now();
  const jobs = withLock_(function () {
    const all = rows_(SH.NOTIFY), out = [];
    all.forEach(function (r, i) {
      if (out.length >= 20) return;
      if (str_(r[3]) !== '未送信' && !stale_(r, now)) return;
      // 種別ごとに送り先を変えられる。例：NOTIFY_KIND=discord、NOTIFY_KIND_期限=line
      // （LINEの無料枠は月200通なので、数の多い注文通知には足りない。期限通知だけなら収まる）
      const kind = str_(p.getProperty('NOTIFY_KIND_' + str_(r[1]))) || base;
      if (!kind) return;
      const tries = Number(r[6]) || 0;
      if (tries >= 5) { sh.getRange(i + 2, 4).setValue('失敗'); return; }
      sh.getRange(i + 2, 4, 1, 3).setValues([['送信中', r[4], new Date()]]);   // 6列目に着手時刻を残す
      out.push({ i: i, kind: kind, text: str_(r[2]), tries: tries, row: r.slice() });
    });
    return out;
  });
  // 2. 送信そのものはロックの外でやる。外部通信で詰まっても注文の受付が止まらない
  jobs.forEach(function (j) {
    try { sendOne_(j.kind, p, j.text); j.okFlag = true; }
    catch (e) { j.okFlag = false; j.err = String(e && e.message ? e.message : e).slice(0, 200); }
  });
  // 3. 結果を書き戻す
  withLock_(function () {
    jobs.forEach(function (j) {
      const row = j.row;
      row[3] = j.okFlag ? '送信済' : '未送信';
      row[5] = j.okFlag ? new Date() : '';
      row[6] = j.tries + 1;
      row[7] = j.okFlag ? '' : j.err;
      sh.getRange(j.i + 2, 1, 1, HEAD[SH.NOTIFY].length).setValues([row]);
    });
  });
}

function sendOne_(kind, p, text) {
  if (kind === 'discord') {
    const url = str_(p.getProperty('DISCORD_WEBHOOK'));
    if (!url) throw new Error('DISCORD_WEBHOOK が未設定です');
    post_(url, { content: text });
  } else if (kind === 'slack') {
    const url = str_(p.getProperty('SLACK_WEBHOOK'));
    if (!url) throw new Error('SLACK_WEBHOOK が未設定です');
    post_(url, { text: text });
  } else if (kind === 'line') {
    const token = str_(p.getProperty('LINE_TOKEN')), to = str_(p.getProperty('LINE_TO'));
    if (!token || !to) throw new Error('LINE_TOKEN / LINE_TO が未設定です');
    const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text }] }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300) throw new Error('LINE ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 120));
  } else if (kind === 'mail') {
    const to = str_(p.getProperty('NOTIFY_MAIL'));
    if (!to) throw new Error('NOTIFY_MAIL が未設定です');
    MailApp.sendEmail(to, '軽食アプリ', text);
  } else {
    throw new Error('NOTIFY_KIND が不明です：' + kind);
  }
}

function post_(url, obj) {
  const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(obj), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error(res.getResponseCode() + ' ' + res.getContentText().slice(0, 120));
}

/** 賞味期限の予告をスタッフの外部通知にも流す。15分おきのトリガーから呼ぶ */
function notifyExpiry() { withLock_(notifyExpiry_); }   // 注文の書き込みと「通知待ち」の行がぶつからないように
function notifyExpiry_() {
  const warn = 20, sent = PropertiesService.getScriptProperties();
  const noted = JSON.parse(sent.getProperty('EXP_NOTED') || '{}');
  const now = new Date(), nowS = Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm');
  const lim = Utilities.formatDate(new Date(now.getTime() + warn * 60000), TZ, 'yyyy-MM-dd HH:mm');
  let changed = false;
  tournaments_().filter(function (t) { return t.active; }).forEach(function (t) {
    const date = bizDate_();
    const st = state_(t, date);
    const byKey = {};
    st.items.forEach(function (it) {
      if (!it.exp || it.soldOut || it.remain != null) return;
      if (!(it.exp > nowS && it.exp <= lim)) return;
      const k = t.id + '|' + date + '|' + it.store + '|' + it.recv + '|' + it.exp;
      (byKey[k] = byKey[k] || []).push(popBase_(it.name));
    });
    Object.keys(byKey).forEach(function (k) {
      if (noted[k]) return;
      const ns = byKey[k];
      const label = ns.length === 1 ? ns[0] : ns.slice(0, 2).join('・') + ' ほか' + (ns.length - 2) + '品目';
      // 積めなかったときに「通知済み」にすると、二度と通知されない
      if (!notifyPush_('期限', label + ' が期限切れになります。')) return;
      noted[k] = now.getTime(); changed = true;
    });
  });
  if (changed) {
    const keep = {}, old = now.getTime() - 2 * 864e5;
    Object.keys(noted).forEach(function (k) { if (noted[k] > old) keep[k] = noted[k]; });
    sent.setProperty('EXP_NOTED', JSON.stringify(keep));
  }
}

/**
 * 送り先が正しいか、注文を入れずに確かめる。メニューから押す。
 * 「通知待ち」シートには積まず、その場で送って結果をそのまま見せる。
 * 設定の間違い（WebhookのURLの貼り間違い、プロパティ名の打ち間違い）がすぐ分かる
 */
function testNotify() {
  const p = PropertiesService.getScriptProperties();
  const kind = str_(p.getProperty('NOTIFY_KIND_注文')) || str_(p.getProperty('NOTIFY_KIND'));
  let msg;
  if (!kind) {
    msg = 'NOTIFY_KIND が未設定です。\nプロジェクトの設定 → スクリプト プロパティ に\n  NOTIFY_KIND = discord\n  DISCORD_WEBHOOK = WebhookのURL\nを入れてから、もう一度押してください。';
  } else {
    try {
      sendOne_(kind, p, '軽食アプリのテスト送信です。これが届けば通知の設定は正しい。');
      msg = kind + ' に送りました。\n届いているか確かめてください。';
    } catch (e) {
      msg = kind + ' に送れませんでした。\n\n' + String(e && e.message ? e.message : e);
    }
  }
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

/** メニューから1回押せば、通知のトリガーを作る */
function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (tg) {
    if (['sendPending', 'notifyExpiry', 'pushAlerts'].indexOf(tg.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(tg);
  });
  ScriptApp.newTrigger('sendPending').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('notifyExpiry').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('pushAlerts').timeBased().everyMinutes(5).create();
  try { SpreadsheetApp.getUi().alert('通知のトリガーを作りました（送信1分おき／期限の確認15分おき／端末への30分前の知らせ5分おき）'); } catch (e) {}
}

function popBase_(name) { return str_(name).replace(/(（[^）]*）)+$/, '').trim(); }

/** ドリチケ枚数だけを読む。popMaster_ は写真の列も読むので、注文のロックの中では使わない */
function popPrices_() {
  const m = Object.create(null);   // 品目名はプレイヤーから来るので継承プロパティを拾わせない
  try {
    const sh = sheet_(SH.POP), last = sh.getLastRow();
    if (last < 2) return m;
    sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) {
      const n = str_(r[0]);
      if (n) m[n] = { price: num_(r[1]) };
    });
  } catch (e) { /* 初期設定前はPOP設定なしとして扱う */ }
  return m;
}

function popMaster_(withImg) {
  const m = Object.create(null);
  let rows = [];
  try { rows = rows_(SH.POP); } catch (e) { return m; } // 初期設定前はPOP設定なしとして扱う
  rows.forEach(function (r) {
    const n = str_(r[0]);
    if (!n) return;
    m[n] = { price: num_(r[1]), v: r[3] instanceof Date ? r[3].getTime() : 0, img: withImg ? str_(r[2]) : '' };
    if (!withImg) m[n].has = !!str_(r[2]);
  });
  return m;
}

/* ---------- イベントごとの集計シート ---------- */

const TOURN_LAYOUT = '集計v4'; // レイアウトを変えたら値を変える（既存シートを作り直す）
const TOURN_DAYS_MAX = 31;     // 日ごとの表に出す開催日の上限。これを超えると表どうしがぶつかる

/**
 * イベントごとのシート「残数_イベント名」を用意する（なければ作成、イベント名が変わればシート名も変更）。
 * 中身は数式で「日次残数」「在庫設定」から引くため、期限切れ数が送信されるたびに自動で更新される。
 *   A〜G：そのイベントの日次残数の一覧（開催日 / 受取時間 / 品目（まとめ） / 品目 / 在庫数 / 期限切れ数 / 在庫切れ時刻）
 *   I〜N：品目ごとの集計（受取時間などの末尾の（ ）を外した品目名でまとめる）
 *   P〜V：品目×受取時間ごとの集計
 *   X〜：日ごとの期限切れ数（行＝品目、列＝開催日。濃いほど多い）
 *   BF〜：日ごとの在庫切れ時刻（行＝品目、列＝開催日。「—」は切れなかった日、空欄はその日に無い品目）
 *   I〜V は全日をまぜた合計なので、日ごとの傾向は X〜／BF〜 を横に読む
 *   集計の列：記録回数 / 期限切れ回数（期限切れ数が1以上の回数）/ 期限切れ数合計 / 平均期限切れ数（記録1回あたり）/ 期限切れ率（期限切れ数÷在庫数）
 *   期限切れ率が50%を超える行は薄い赤。
 * シートは E1 のイベントIDで識別し、F1 のレイアウト番号が古ければ作り直す。
 */
function tournSheet_(id, name) {
  const book = book_();
  if (!book.getSheets) return;
  const fixed = Object.keys(HEAD);
  let sh = book.getSheets().filter(function (x) {
    return fixed.indexOf(x.getName()) < 0 && str_(x.getRange('E1').getValue()) === id;
  })[0];
  const want = tournSheetName_(book, name, sh);
  if (!sh) sh = book.insertSheet(want);
  else if (sh.getName() !== want) sh.setName(want);
  if (str_(sh.getRange('F1').getValue()) !== TOURN_LAYOUT) buildTournSheet_(sh, id, name);
  if (str_(sh.getRange('B1').getValue()) !== name) sh.getRange('B1').setValue(name);
  return sh;
}

function buildTournSheet_(sh, id, name) {
  sh.clear();
  if (sh.setConditionalFormatRules) sh.setConditionalFormatRules([]);
  const c = "'" + SH.CLOSE + "'!", st = "'" + SH.STOCK + "'!";
  sh.getRange('A1:F1').setValues([['イベント', name, '', 'イベントID', id, TOURN_LAYOUT]]);
  sh.getRange('A1').setFontWeight('bold');
  sh.getRange('D1:F1').setFontColor('#9aa0a6');
  const stat = ['記録回数', '期限切れ回数', '期限切れ数合計', '平均期限切れ数', '期限切れ率'];
  sh.getRange('A3:G3').setValues([['開催日', '受取時間', '品目（まとめ）', '品目', '在庫数', '期限切れ数', '在庫切れ時刻']]);
  sh.getRange('I2').setValue('品目ごと');
  sh.getRange('I3:N3').setValues([['品目（まとめ）'].concat(stat)]);
  sh.getRange('P2').setValue('品目×受取時間ごと');
  sh.getRange('P3:V3').setValues([['品目（まとめ）', '受取時間'].concat(stat)]);
  ['A3:G3', 'I3:N3', 'P3:V3'].forEach(function (a) { sh.getRange(a).setFontWeight('bold').setBackground('#f1f3f4'); });
  sh.getRange('I2:P2').setFontWeight('bold');
  // 一覧：日次残数からこのイベントの行を抽出し、受取時間は在庫設定から引く
  sh.getRange('A4').setFormula('=IFERROR(LET(' +
    'd, FILTER({' + c + 'C2:C, ' + c + 'D2:D, ' + c + 'E2:E, ' + c + 'F2:F, ' + c + 'H2:H}, ' + c + 'A2:A = $E$1), ' +
    'dt, INDEX(d, , 1), it, INDEX(d, , 2), ' +
    'rv, MAP(dt, it, LAMBDA(x, y, IFERROR(TO_TEXT(INDEX(FILTER(' + st + 'H2:H, ' + st + 'A2:A = $E$1, ' + st + 'C2:C = x, ' + st + 'E2:E = y), 1)), ""))), ' +
    'SORT(HSTACK(dt, rv, REGEXREPLACE(it, "(（[^）]*）)+$", ""), it, INDEX(d, , 3), INDEX(d, , 4), INDEX(d, , 5)), 1, TRUE, 2, TRUE, 4, TRUE)), "")');
  // 品目ごと（期限切れ回数の多い順）
  sh.getRange('I4').setFormula('=IFERROR(LET(n, UNIQUE(FILTER(C4:C, C4:C <> "")), ' +
    'SORT(HSTACK(n, ' +
    'MAP(n, LAMBDA(x, COUNTIF(C4:C, x))), ' +
    'MAP(n, LAMBDA(x, COUNTIFS(C4:C, x, F4:F, ">0"))), ' +
    'MAP(n, LAMBDA(x, SUMIF(C4:C, x, F4:F))), ' +
    'MAP(n, LAMBDA(x, AVERAGEIF(C4:C, x, F4:F))), ' +
    'MAP(n, LAMBDA(x, IFERROR(SUMIF(C4:C, x, F4:F) / SUMIF(C4:C, x, E4:E), 0)))), 3, FALSE, 4, FALSE)), "")');
  // 品目×受取時間ごと（品目名・受取時間の順）
  sh.getRange('P4').setFormula('=IFERROR(LET(k, UNIQUE(FILTER({C4:C, B4:B}, C4:C <> "")), n, INDEX(k, , 1), t, INDEX(k, , 2), ' +
    'SORT(HSTACK(n, t, ' +
    'MAP(n, t, LAMBDA(x, y, COUNTIFS(C4:C, x, B4:B, y))), ' +
    'MAP(n, t, LAMBDA(x, y, COUNTIFS(C4:C, x, B4:B, y, F4:F, ">0"))), ' +
    'MAP(n, t, LAMBDA(x, y, SUMIFS(F4:F, C4:C, x, B4:B, y))), ' +
    'MAP(n, t, LAMBDA(x, y, AVERAGEIFS(F4:F, C4:C, x, B4:B, y))), ' +
    'MAP(n, t, LAMBDA(x, y, IFERROR(SUMIFS(F4:F, C4:C, x, B4:B, y) / SUMIFS(E4:E, C4:C, x, B4:B, y), 0)))), 1, TRUE, 2, TRUE)), "")');
  ['E4:F', 'J4:L', 'R4:T'].forEach(function (a) { sh.getRange(a).setNumberFormat('0'); });
  sh.getRange('M4:M').setNumberFormat('0.0');
  sh.getRange('N4:N').setNumberFormat('0%');
  sh.getRange('U4:U').setNumberFormat('0.0');
  sh.getRange('V4:V').setNumberFormat('0%');
  // 日ごとの表（X〜／BF〜）。行＝品目、列＝開催日。横に読むと日ごとの傾向が分かる。
  // 全日をまぜた I〜N・P〜V の合計だけでは「2日目だけいつも余る」「初日は早く切れる」が見えないため。
  // 開催日は TOURN_DAYS_MAX 日で打ち切る。打ち切らないと右の表にぶつかって #REF! になる。
  const days = 'LET(dd, SORT(UNIQUE(FILTER($A$4:$A, $A$4:$A <> ""))), ' +
    'd, TRANSPOSE(IF(ROWS(dd) > ' + TOURN_DAYS_MAX + ', TAKE(dd, ' + TOURN_DAYS_MAX + '), dd)), ';
  const names = 'n, SORT(UNIQUE(FILTER($C$4:$C, $C$4:$C <> ""))), ';
  const matrix = function (cell) {
    return 'VSTACK(HSTACK("品目（まとめ）", d), HSTACK(n, MAKEARRAY(ROWS(n), COLUMNS(d), LAMBDA(i, j, ' +
      'LET(x, INDEX(n, i, 1), y, INDEX(d, 1, j), ' +
      'IF(COUNTIFS($C$4:$C, x, $A$4:$A, y) = 0, "", ' + cell + '))))))';
  };
  sh.getRange('X2').setValue('日ごと：期限切れ数');
  sh.getRange('X3').setFormula('=IFERROR(' + days + names +
    matrix('SUMIFS($F$4:$F, $C$4:$C, x, $A$4:$A, y)') + '), "")');
  sh.getRange('BF2').setValue('日ごと：在庫切れ時刻');
  sh.getRange('BF3').setFormula('=IFERROR(' + days + names +
    // 記録はあるが切れていない日は「—」。空欄（その日は品目が無い）と区別する
    matrix('IFERROR(IF(TEXTJOIN(" ", TRUE, UNIQUE(FILTER($G$4:$G, $C$4:$C = x, $A$4:$A = y, $G$4:$G <> ""))) = "", "—", ' +
      'TEXTJOIN(" ", TRUE, UNIQUE(FILTER($G$4:$G, $C$4:$C = x, $A$4:$A = y, $G$4:$G <> "")))), "—")') + '), "")');
  ['X2', 'BF2'].forEach(function (a) { sh.getRange(a).setFontWeight('bold'); });
  sh.getRange(3, 24, 1, TOURN_DAYS_MAX + 1).setFontWeight('bold').setBackground('#f1f3f4');
  sh.getRange(3, 58, 1, TOURN_DAYS_MAX + 1).setFontWeight('bold').setBackground('#f1f3f4');
  sh.getRange(4, 25, sh.getMaxRows() - 3, TOURN_DAYS_MAX).setNumberFormat('0');
  sh.setFrozenRows(3);
  if (sh.setColumnWidth) {
    [[2, 70], [3, 160], [4, 200], [8, 24], [9, 160], [15, 24], [16, 160], [17, 70], [24, 200], [58, 200]].forEach(function (w) { sh.setColumnWidth(w[0], w[1]); });
    sh.setColumnWidths(25, TOURN_DAYS_MAX, 86);
    sh.setColumnWidths(59, TOURN_DAYS_MAX, 86);
  }
  if (sh.setConditionalFormatRules) {
    const rule = function (a, f, col) { return SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(f).setBackground(col).setRanges([sh.getRange(a)]).build(); };
    sh.setConditionalFormatRules([
      rule('F4:F', '=AND(ISNUMBER($E4),ISNUMBER($F4),$E4>0,$F4>=$E4/2)', '#f4cccc'), // 期限切れ数が在庫数の半分以上
      rule('F4:F', '=AND(ISNUMBER($F4),$F4=0)', '#cfe2f3'),                         // 期限切れ0
      rule('F4:F', '=ISNUMBER($F4)', '#d9ead3'),                                     // それ以外
      rule('I4:N', '=AND(ISNUMBER($N4),$N4>0.5)', '#f4cccc'),                        // 期限切れ率50%超
      rule('P4:V', '=AND(ISNUMBER($V4),$V4>0.5)', '#f4cccc'),
      // 開催日が変わる行に帯を敷く。一覧は日付順に並んでいるが切れ目が見えないため
      rule('A4:G', '=AND($A4<>"",$A4<>$A3)', '#e8eaed'),
      // 日ごとの期限切れ数は濃淡で出す。数字を読まなくても「いつも余る品目」が縦の帯で分かる
      SpreadsheetApp.newConditionalFormatRule()
        .setGradientMinpointWithValue('#ffffff', SpreadsheetApp.InterpolationType.NUMBER, '0')
        .setGradientMaxpoint('#e06666')
        .setRanges([sh.getRange(4, 25, sh.getMaxRows() - 3, TOURN_DAYS_MAX)]).build(),
    ]);
  }
}

/** シート名に使えない文字を除き、他のシートと重ならない名前にする */
function tournSheetName_(book, name, self) {
  const base = ('残数_' + String(name).replace(/[\[\]\*\?\/\\:']/g, ' ').trim()).slice(0, 90);
  let n = base, k = 2;
  while (true) {
    const other = book.getSheetByName(n);
    if (!other || (self && other.getSheetId && self.getSheetId && other.getSheetId() === self.getSheetId())) return n;
    n = base + '（' + (k++) + '）';
  }
}

/* ---------- 内部処理 ---------- */

function state_(t, date) {
  const items = config_(t.id)[date] || [];
  const out = {};
  rows_(SH.LOG).forEach(function (r) {
    if (str_(r[1]) === t.id && ds_(r[3]) === date && str_(r[6]) === '有効') {
      const n = str_(r[4]);
      if (out[n]) return;
      const o = r[10] instanceof Date ? r[10] : r[0]; // 在庫切れ時刻（旧データは記録日時）
      const late = r[10] instanceof Date && r[0] instanceof Date && Math.abs(r[0] - r[10]) >= 5 * 60000;
      out[n] = { time: o instanceof Date ? hm_(o) : str_(o), by: str_(r[5]), late: late, at: late ? hm_(r[0]) : '', note: str_(r[11]) };
    }
  });
  const remain = {};
  let closed = null;
  rows_(SH.CLOSE).forEach(function (r) {
    if (str_(r[0]) === t.id && ds_(r[2]) === date) {
      remain[str_(r[3])] = Number(r[5]);
      if (r[9] instanceof Date && (!closed || r[9] > closed.d)) closed = { d: r[9], by: str_(r[8]) };
    }
  });
  // 受取済み。キーは 店舗|受取時間。シートが無い（setup() 前）ときは空で返し、画面は開けるようにする
  const recvd = {};
  rowsSoft_(SH.RECV).forEach(function (r) {
    if (str_(r[0]) !== t.id || ds_(r[2]) !== date || str_(r[5]) !== '受取済み') return;
    recvd[str_(r[3]) + '|' + rhm_(r[4])] = { at: r[6] instanceof Date ? hm_(r[6]) : str_(r[6]), by: str_(r[7]) };
  });
  return {
    date: date,
    received: recvd,
    items: items.map(function (it) {
      return {
        name: it.name, stock: it.stock, store: it.store, recv: it.recv, exp: it.exp, method: it.method, addr: it.addr, tel: it.tel, pay: it.pay, amt: it.amt,
        soldOut: out[it.name] || null,
        remain: Object.prototype.hasOwnProperty.call(remain, it.name) ? remain[it.name] : null,
      };
    }),
    closed: closed ? { at: Utilities.formatDate(closed.d, TZ, 'M/d HH:mm'), by: closed.by } : null,
  };
}

/* ---------- 30分前の知らせ（賞味期限・受取） ---------- */
const ALERT_MIN = 30;   // 何分前から知らせるか

/** 'yyyy-MM-dd' と 'HH:MM' から時刻を作る。24時超え（25:30 など）も読む */
function alertAt_(date, hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(str_(hm));
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(str_(date))) return 0;
  const base = new Date(date + 'T00:00:00+09:00').getTime();
  return base + (Number(m[1]) * 60 + Number(m[2])) * 60000;
}
/** 'yyyy-MM-dd HH:mm' */
function expAt_(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})/.exec(str_(s));
  return m ? alertAt_(m[1], m[2]) : 0;
}

/**
 * いまから ALERT_MIN 分以内に来る賞味期限と受取をまとめる。
 * 在庫切れ・期限切れ数を入れた品目と、受取済みの受取は外す（もう知らせる必要がない）。
 * 賞味期限は受取（店舗×受取時間×期限）ごとにまとめる。画面のバナーと同じまとめ方である。
 */
function dayAlerts_(st, date) {
  const now = Date.now(), lim = now + ALERT_MIN * 60000;
  const exp = {}, recv = {};
  (st.items || []).forEach(function (it) {
    if (it.recv && !(st.received || {})[it.store + '|' + it.recv]) {
      const t = alertAt_(date, it.recv);
      if (t > now && t <= lim) {
        const k = 'r|' + date + '|' + it.store + '|' + it.recv;
        recv[k] = { kind: 'recv', key: k, store: it.store, at: it.recv, min: Math.round((t - now) / 60000), names: [] };
      }
    }
    if (it.exp && !it.soldOut && it.remain == null) {
      const t = expAt_(it.exp);
      if (t > now && t <= lim) {
        const k = 'e|' + date + '|' + it.store + '|' + it.recv + '|' + it.exp;
        const g = exp[k] || (exp[k] = { kind: 'exp', key: k, store: it.store, at: str_(it.exp).slice(11), min: Math.round((t - now) / 60000), names: [] });
        const n = popBase_(it.name);
        if (g.names.indexOf(n) < 0) g.names.push(n);
      }
    }
  });
  const out = [];
  Object.keys(exp).forEach(function (k) { out.push(exp[k]); });
  Object.keys(recv).forEach(function (k) { out.push(recv[k]); });
  out.sort(function (a, b) { return a.min - b.min; });
  return out;
}

/**
 * 30分前になったら端末に通知する。5分おきのトリガーから呼ぶ。
 * プッシュは本文を持てないので、ここでは「鳴らす」だけ。
 * 文面は sw.js が getDayState の alerts から作る。
 * 同じ知らせで何度も鳴らさないよう、送った鍵をスクリプト プロパティに覚える。
 */
function pushAlerts() {
  const p = PropertiesService.getScriptProperties();
  const noted = JSON.parse(p.getProperty('PUSH_ALERT_NOTED') || '{}');
  const now = Date.now();
  let changed = false;
  tournaments_().filter(function (t) { return t.active; }).forEach(function (t) {
    const date = bizDate_();
    const fresh = dayAlerts_(state_(t, date), date).filter(function (a) { return !noted[a.key]; });
    if (!fresh.length) return;
    // 送れなかった端末があっても覚える。覚えないと5分おきに鳴り続ける
    fresh.forEach(function (a) { noted[a.key] = now; });
    changed = true;
    try { webPush_(t.id); } catch (e) {}
  });
  if (changed) {
    const keep = {}, old = now - 2 * 864e5;
    Object.keys(noted).forEach(function (k) { if (noted[k] > old) keep[k] = noted[k]; });
    p.setProperty('PUSH_ALERT_NOTED', JSON.stringify(keep));
  }
}

function tournaments_() {
  return rows_(SH.TOURN).filter(function (r) { return str_(r[0]); }).map(function (r) {
    // 注文受付は空欄なら「停止」とみなす（PIN不要の入口なので、明示したときだけ開ける）
    // 注文トークンはイベントに1つ。QRもイベントに1枚で、卓と席はプレイヤーが選ぶ
    return { id: str_(r[0]), name: str_(r[1]), staffPin: str_(r[2]), active: str_(r[3]) !== '無効',
      orderOpen: str_(r[5]) === '受付中', orderHours: str_(r[6]), orderToken: str_(r[7]) };
  });
}

function config_(tid) {
  const map=rawConfig_(tid);
  if(typeof portalOperationalStock_==='function')portalOperationalStock_(tid,map); // 大阪版のみ
  return map;
}

function rawConfig_(tid) {
  const map = {};
  rows_(SH.STOCK).forEach(function (r) {
    if (str_(r[0]) !== tid) return;
    const d = ds_(r[2]);
    (map[d] = map[d] || []).push({ name: str_(r[4]), stock: Number(r[5]) || 0, order: Number(r[3]) || 0,
      store: str_(r[6]), recv: r[7] instanceof Date ? hm_(r[7]) : str_(r[7]), exp: r[8] instanceof Date ? Utilities.formatDate(r[8], TZ, 'yyyy-MM-dd HH:mm') : str_(r[8]),
      method: str_(r[9]), addr: str_(r[10]), tel: str_(r[11]), pay: str_(r[12]), amt: str_(r[13]) });
  });
  Object.keys(map).forEach(function (d) { map[d].sort(function (a, b) { return a.order - b.order; }); });
  return map;
}

function staff_(tid, pin) {
  const t = tournaments_().filter(function (x) { return x.id === tid && x.active; })[0];
  if (!t) throw new Error('イベントが見つかりません');
  if (t.staffPin !== String(pin).trim()) throw new Error('PINが正しくありません');
  return t;
}

function admin_(pin) {
  const p = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!p || p !== String(pin).trim()) throw new Error('管理者PINが正しくありません');
}

function sheet_(name) {
  const sh = book_().getSheetByName(name);
  if (!sh) throw new Error('シート「' + name + '」がありません。メニュー「軽食アプリ → 初期設定」を実行してください');
  return sh;
}

/** シートが無くても落ちない。列を足した直後、setup() を実行する前でも画面が開けるようにする */
function rowsSoft_(name) {
  try { return rows_(name); } catch (e) { return []; }
}

/** シートが無ければ見出しと書式を付けて作る。setup() を忘れていても記録だけは残せる */
function ensureSheet_(name) {
  const book = book_();
  if (book.getSheetByName(name)) return;
  const sh = book.insertSheet(name);
  const h = HEAD[name];
  sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground('#f1f3f4');
  sh.setFrozenRows(1);
  (TEXT_COLS[name] || []).forEach(function (c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
  (TIME_COLS[name] || []).forEach(function (c) { sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat('yyyy/mm/dd hh:mm:ss'); });
}

function rows_(name) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, HEAD[name].length).getValues();
}

function ensureRows_(sh, lastNeeded) {
  if (lastNeeded > sh.getMaxRows()) {
    sh.insertRowsAfter(sh.getMaxRows(), lastNeeded - sh.getMaxRows() + 100);
    if (sh.getName() === SH.CLOSE) closeColors_(sh); // 行を増やしたら色分けの範囲も広げる
  }
}

function append_(name, rows) {
  if (!rows.length) return;
  const sh = sheet_(name);
  const start = sh.getLastRow() + 1;
  ensureRows_(sh, start + rows.length - 1);
  sh.getRange(start, 1, rows.length, HEAD[name].length).setValues(rows);
}

/** 条件に合う行を削除し、add を末尾に追加して書き戻す */
function replace_(name, removeFn, add) {
  const sh = sheet_(name);
  const w = HEAD[name].length;
  const last = sh.getLastRow();
  const keep = rows_(name).filter(function (r) { return !removeFn(r); }).concat(add);
  if (last >= 2) sh.getRange(2, 1, last - 1, w).clearContent();
  if (keep.length) {
    ensureRows_(sh, keep.length + 1);
    sh.getRange(2, 1, keep.length, w).setValues(keep);
  }
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('混み合っています。もう一度押してください');
  try { return fn(); } finally { lock.releaseLock(); }
}

function when_(clientAt) {
  const now = new Date();
  const c = Number(clientAt);
  if (c && c <= now.getTime() + 5 * 60000 && c >= now.getTime() - 24 * 3600000) return new Date(c);
  return now;
}

function book_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }
function str_(v) { return v == null ? '' : String(v).trim(); }
/** ドリチケ枚数などの数値セル。空や数にならない値は '' にする。NaN を注文シートに書き込まないため */
function num_(v) { if (v === '' || v == null) return ''; const n = Number(v); return (typeof n === 'number' && isFinite(n)) ? n : ''; }
function ds_(v) { return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : str_(v); }
function hm_(d) { return Utilities.formatDate(d, TZ, 'HH:mm'); }
/** 受取時間のセルを 'HH:MM' に揃える。書式が時刻に戻っていても文字と比べられる */
function rhm_(v) { return v instanceof Date ? hm_(v) : str_(v); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function newPin_() { return String(Math.floor(100000 + Math.random() * 900000)); }

/**
 * 「設定メモ」シートを作る（あれば書き直す）。
 *
 * PINやURLの控えを**スプレッドシートの中だけ**に置くためのシート。
 * 手引き（manual-staff.html / manual-admin.html）は GitHub Pages の公開ページなので、
 * そこにはPINを書けない。このシートはスプレッドシートの共有相手だけが見られる。
 *
 * 管理者PINは**スクリプト プロパティから読んで書き込む**。コードに値を書かないので、
 * リポジトリ（公開）にはPINが残らない。PINを再発行したら、もう一度これを実行する。
 */
function setupInfo() {
  const NAME = '設定メモ';
  const PAGES = 'https://tanakat-design.github.io/keishoku/';
  const API = 'https://script.google.com/macros/s/AKfycbzCLMde4qTOdRf06XvaUvqnHq3iKx6n3T_NXuQj_73kWVgeTVVCr8uoy8agzA7cvcSlNw/exec';
  const WEBAPP_ID = '18bldE18xsyoErj76LxhIf60b5j7__kzLQ7pO2_AS4N_swxRCe5uY5pNQ';
  const BOUND_ID = '1A-MfICMYBVBkASQjoxnacHcVh7cgsppcQ8WyPD1-8Ut1eKUPj2JH47oy';
  const p = PropertiesService.getScriptProperties();
  const or = function (v, alt) { return str_(v) || alt; };
  const rows = [
    ['項目', '値', 'メモ'],
    ['■ 合い言葉', '', ''],
    ['管理者PIN', or(p.getProperty('ADMIN_PIN'), '（未設定。メニューの「初期設定」で作られる）'),
      '管理画面に入る番号。アルバイトには渡さない'],
    ['スタッフPIN', '「イベント」シートのC列', 'イベントごとに違う。アルバイトに伝えるのはこちら'],
    ['', '', ''],
    ['■ URL', '', ''],
    ['アプリ（スタッフ・管理者）', PAGES + '?openExternalBrowser=1', '末尾の引数はLINE内ブラウザを避けるため'],
    ['アルバイト用の手引き', PAGES + 'manual-staff.html', 'アルバイトに配るのはこれ'],
    ['管理者用の手引き', PAGES + 'manual-admin.html', 'やりたいことから引く。全手順に画面の写し付き'],
    ['POPの表示テスト', PAGES + 'test.html', '見本データで開く。本番に触らない'],
    ['POP本番・注文QR', '管理画面の「POP設定」「注文設定」', 'イベントごとに違うので、そこで出す'],
    ['', '', ''],
    ['■ しくみ', '', ''],
    ['API_URL', API, '画面がサーバーを叩く先。「新しいデプロイ」を使うとこれが変わって壊れる'],
    ['Webアプリのスクリプト', 'JOPT 軽食在庫管理アプリ' + String.fromCharCode(10) + '' + WEBAPP_ID,
      '貼り替えもデプロイもこちら。管理者PINもこちらのプロパティ'],
    ['シートに紐付くスクリプト', '無題のプロジェクト' + String.fromCharCode(10) + '' + BOUND_ID,
      'このメニューはここから出ている。「管理者PINを表示」は別の番号を見せるので見ない'],
    ['通知の送り先', or(p.getProperty('NOTIFY_KIND'), '（未設定）'), 'discord / slack / line / mail'],
    ['', '', ''],
    ['■ このシートについて', '', ''],
    ['公開しない', 'PINが書いてある', '手引きは誰でも見られる公開ページなので、PINはこちらにだけ置く'],
    ['更新の仕方', 'メニュー「軽食アプリ」→「設定メモを作る・更新」', 'PINを再発行したらもう一度実行する'],
    ['書き換えられる', '実行すると全部上書き', '自分で足したメモは消えるので、別のシートに書く'],
  ];
  return withLock_(function () {
    const book = book_();
    const sh = book.getSheetByName(NAME) || book.insertSheet(NAME);
    sh.clear();
    sh.getRange(1, 1, rows.length, 3).setValues(rows).setVerticalAlignment('top').setWrap(true);
    sh.getRange(1, 1, 1, 3).setFontWeight('bold').setBackground('#f1f3f4');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 210); sh.setColumnWidth(2, 430); sh.setColumnWidth(3, 420);
    // 見出し行（■）を目立たせる
    rows.forEach(function (r, i) {
      if (String(r[0]).charAt(0) === '■') sh.getRange(i + 1, 1, 1, 3).setFontWeight('bold').setBackground('#e8f0fd');
    });
    // PINの行は文字扱いにする（先頭の0が消えないよう）
    sh.getRange(1, 2, rows.length, 1).setNumberFormat('@');
    try { SpreadsheetApp.getUi().alert('「' + NAME + '」シートを更新しました。'); } catch (e) { /* エディタから実行した場合 */ }
    return NAME;
  });
}

/* ---------- イベントを消す ---------- */

/**
 * イベントIDが入っている列（0始まり）。
 * ここに無いシート（POP設定・通知待ち・ドリンク）は全イベント共通なので消さない。
 * 列を足したりシートを增やしたら、ここも見直す。
 */
const TID_COL = (function () {
  const m = {};
  m[SH.TOURN] = 0; m[SH.STOCK] = 0; m[SH.LOG] = 1; m[SH.CLOSE] = 0;
  m[SH.TABLE] = 0; m[SH.ORDER] = 2; m[SH.RECV] = 0; m[SH.DOUT] = 0;
  return m;
})();

/** そのイベントに紐付く行数を数える。読むだけ。消す前に画面で見せるため */
function adminDeleteCount(pin, tid) {
  admin_(pin);
  tid = str_(tid);
  const t = tournaments_().filter(function (x) { return x.id === tid; })[0];
  if (!t) throw new Error('イベントが見つかりません');
  const rows = {};
  Object.keys(TID_COL).forEach(function (name) {
    if (name === SH.TOURN) return;
    const c = TID_COL[name];
    rows[name] = rowsSoft_(name).filter(function (r) { return str_(r[c]) === tid; }).length;
  });
  return { id: t.id, name: t.name, active: t.active, rows: rows };
}

/**
 * イベントを消す。**元には戻せない。**
 *
 * 止め具を二重にしてある。
 *   1. 表示中（有効）のイベントは消せない。先に「非表示」にする——開催中の誤削除を防ぐ
 *   2. name に画面で打った名前を渡し、一致しなければ消さない——行の取り違えを防ぐ
 *
 * 消すのはイベントIDで紐付く行と、集計の「残数_イベント名」シート。
 * POP設定・ドリンク・通知待ちは全イベント共通なので残る。
 */
function adminDeleteTournament(pin, tid, name) {
  admin_(pin);
  tid = str_(tid);
  return withLock_(function () {
    const t = tournaments_().filter(function (x) { return x.id === tid; })[0];
    if (!t) throw new Error('イベントが見つかりません');
    if (t.active) throw new Error('表示中のイベントは消せません。先に「非表示」にしてください');
    if (str_(name) !== str_(t.name)) throw new Error('イベント名が一致しません。消すイベントの名前をそのまま入力してください');
    const removed = {};
    Object.keys(TID_COL).forEach(function (s2) {
      const c = TID_COL[s2];
      let n = 0;
      try {
        replace_(s2, function (r) { const hit = str_(r[c]) === tid; if (hit) n++; return hit; }, []);
      } catch (e) { n = 0; }   // そのシートがまだ無い
      removed[s2] = n;
    });
    // 集計のシート（E1 にイベントIDが入っている）も消す
    let sheets = 0;
    try {
      const book = book_();
      const fixed = Object.keys(HEAD);
      if (book.getSheets && book.deleteSheet) {
        book.getSheets().forEach(function (x) {
          if (fixed.indexOf(x.getName()) < 0 && str_(x.getRange('E1').getValue()) === tid) { book.deleteSheet(x); sheets++; }
        });
      }
    } catch (e) { /* 集計シートが無くても削除自体は成立させる */ }
    return { name: t.name, removed: removed, sheets: sheets, list: adminList(pin) };
  });
}

/* ===== 端末への通知（Web プッシュ） =====
 * 画面を閉じていても鳴らすための仕組み。ホーム画面に追加した軽食アプリに届く。
 *
 * 本文は付けない（payload なし）。本文を付けるには受信者ごとの鍵で暗号化する必要があり、
 * GAS にその機能がないためである。サービスワーカーが「新しい注文があります」とだけ出す。
 *
 * 送るには VAPID の署名（ES256）が要る。Apps Script に ECDSA が無いので、
 * P-256 の計算を BigInt で自前に持っている（p256Sign_）。鍵はスクリプト プロパティに入れる。
 *   VAPID_KEY = 秘密鍵（base64url 32バイト）   VAPID_PUB = 公開鍵（base64url 65バイト）
 *   VAPID_SUB = 連絡先（mailto: か https:。未設定なら画面のURL）
 * どちらも無ければ getPushKey() が作る。作り直すと、登録済みの端末は全部登録し直しになる。
 */
const VAPID_DEF_SUB = 'https://tanakat-design.github.io/keishoku/';

// Apps Script のパーサーは BigInt の 0n のような書き方を受け付けない（構文エラーになる）。
// そのため、使う数は BigInt() で作ってここに置いてある。
const N0 = BigInt(0), N1 = BigInt(1), N2 = BigInt(2), N255 = BigInt(255), N3 = BigInt(3), N8 = BigInt(8), NM3 = BigInt(-3);
/* --- P-256（prime256v1）の計算。署名に必要な分だけ --- */
const EC = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  gx: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  gy: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'),
};
function ecMod_(a, m) { const r = a % m; return r < N0 ? r + m : r; }
function ecPow_(b, e, m) { let r = N1; b = ecMod_(b, m); while (e > N0) { if (e & N1) r = r * b % m; b = b * b % m; e >>= N1; } return r; }
function ecInv_(a, m) { return ecPow_(a, m - N2, m); }
/** ヤコビ座標での2倍。アフィンでやると毎回逆元が要って遅い */
function ecDbl_(P) {
  const p = EC.p, [X, Y, Z] = P;
  if (Y === N0) return [N0, N0, N0];
  const A = X * X % p, B = Y * Y % p, C = B * B % p, ZZ = Z * Z % p;
  const S = N2 * ((X + B) * (X + B) % p - A - C) % p;
  const M = (N3 * A + ecMod_(NM3, p) * (ZZ * ZZ % p)) % p;
  const X3 = ecMod_(M * M - N2 * S, p);
  return [X3, ecMod_(M * (S - X3) - N8 * C, p), ecMod_(N2 * Y * Z, p)];
}
function ecAdd_(P, Q) {
  const p = EC.p;
  if (P[2] === N0) return Q;
  if (Q[2] === N0) return P;
  const Z1 = P[2] * P[2] % p, Z2 = Q[2] * Q[2] % p;
  const U1 = P[0] * Z2 % p, U2 = Q[0] * Z1 % p;
  const S1 = P[1] * Z2 % p * Q[2] % p, S2 = Q[1] * Z1 % p * P[2] % p;
  const H = ecMod_(U2 - U1, p), R = ecMod_(S2 - S1, p);
  if (H === N0) return R === N0 ? ecDbl_(P) : [N0, N0, N0];
  const H2 = H * H % p, H3 = H2 * H % p, U1H2 = U1 * H2 % p;
  const X3 = ecMod_(R * R - H3 - N2 * U1H2, p);
  return [X3, ecMod_(R * (U1H2 - X3) - S1 * H3, p), ecMod_(P[2] * Q[2] % p * H, p)];
}
function ecMul_(k, P) {
  let R = [N0, N0, N0], Q = P;
  while (k > N0) { if (k & N1) R = ecAdd_(R, Q); Q = ecDbl_(Q); k >>= N1; }
  return R;
}
/** ヤコビ座標をアフィンに戻す */
function ecAff_(P) {
  if (P[2] === N0) return [N0, N0];
  const p = EC.p, zi = ecInv_(P[2], p), z2 = zi * zi % p;
  return [P[0] * z2 % p, P[1] * z2 % p * zi % p];
}

/* --- バイト列と数の行き来。GAS のバイトは符号つき（-128〜127）なので揃える --- */
function b2n_(bytes) { let n = N0; for (let i = 0; i < bytes.length; i++) n = (n << N8) | BigInt(bytes[i] & 255); return n; }
function n2b_(n, len) { const out = []; for (let i = len - 1; i >= 0; i--) { out[i] = Number(n & N255); n >>= N8; } return out; }
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function unb64u_(s) { return Utilities.base64DecodeWebSafe(s + '='.repeat((4 - s.length % 4) % 4)); }
function sha256_(bytes) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes); }
function str2b_(s) { return Utilities.newBlob(s).getBytes(); }

/** 乱数の種。Apps Script に暗号用の乱数が無いので、UUIDと時刻を混ぜてハッシュする */
function rand32_() {
  const s = Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random();
  return b2n_(sha256_(str2b_(s)));
}

/** ES256 の署名。返すのは r||s の64バイト */
function p256Sign_(msgBytes, d) {
  const n = EC.n, z = ecMod_(b2n_(sha256_(msgBytes)), n);
  for (let i = 0; i < 8; i++) {
    const k = ecMod_(rand32_(), n - N1) + N1;
    const R = ecAff_(ecMul_(k, [EC.gx, EC.gy, N1]));
    const r = ecMod_(R[0], n);
    if (r === N0) continue;
    const s = ecMod_(ecInv_(k, n) * (z + r * d), n);
    if (s === N0) continue;
    return n2b_(r, 32).concat(n2b_(s, 32));
  }
  throw new Error('署名を作れませんでした');
}

/** 鍵を用意して公開鍵（base64url）を返す。無ければその場で作る */
function vapidKeys_() {
  const p = PropertiesService.getScriptProperties();
  let d = str_(p.getProperty('VAPID_KEY')), pub = str_(p.getProperty('VAPID_PUB'));
  if (!d || !pub) {
    const k = ecMod_(rand32_(), EC.n - N1) + N1;
    const Q = ecAff_(ecMul_(k, [EC.gx, EC.gy, N1]));
    d = b64u_(n2b_(k, 32));
    pub = b64u_([4].concat(n2b_(Q[0], 32)).concat(n2b_(Q[1], 32)));
    p.setProperty('VAPID_KEY', d);
    p.setProperty('VAPID_PUB', pub);
  }
  return { d: d, pub: pub };
}

/** 画面が購読するときに使う公開鍵。PIN不要（秘密ではない） */
function getPushKey() { return vapidKeys_().pub; }

/** 送り先ごとの Authorization ヘッダー。同じ送り先なら使い回す */
function vapidAuth_(origin, keys, cache) {
  if (cache[origin]) return cache[origin];
  const sub = str_(PropertiesService.getScriptProperties().getProperty('VAPID_SUB')) || VAPID_DEF_SUB;
  const head = b64u_(str2b_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u_(str2b_(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sub })));
  const sig = b64u_(p256Sign_(str2b_(head + '.' + body), b2n_(unb64u_(keys.d))));
  return (cache[origin] = 'vapid t=' + head + '.' + body + '.' + sig + ', k=' + keys.pub);
}

/** そのイベントで登録されている端末 */
function pushSubs_(tid) {
  return rowsSoft_(SH.PUSH).filter(function (r) { return str_(r[0]) === str_(tid); })
    .map(function (r) { return { endpoint: str_(r[1]), staff: str_(r[4]) }; });
}

/**
 * 登録されている端末に通知を飛ばす。本文は持たせない。
 * 注文の書き込みが終わってから呼ぶ（ロックの中で外部通信をしない）。
 * 失敗しても注文は成立させるので、例外は外に出さない。
 */
function webPush_(tid) {
  try {
    const subs = pushSubs_(tid);
    if (!subs.length) return 0;
    const keys = vapidKeys_(), cache = {};
    const reqs = subs.map(function (s) {
      const m = s.endpoint.match(/^(https:\/\/[^\/]+)/);
      return {
        url: s.endpoint, method: 'post', payload: '', muteHttpExceptions: true,
        headers: { Authorization: vapidAuth_(m ? m[1] : '', keys, cache), TTL: '600', Urgency: 'high' },
      };
    });
    const res = UrlFetchApp.fetchAll(reqs);   // まとめて投げる。端末が増えても待ち時間は増えない
    const dead = [];
    res.forEach(function (r, i) { const c = r.getResponseCode(); if (c === 404 || c === 410) dead.push(subs[i].endpoint); });
    if (dead.length) withLock_(function () { replace_(SH.PUSH, function (r) { return dead.indexOf(str_(r[1])) >= 0; }, []); });
    return res.filter(function (r) { return r.getResponseCode() < 300; }).length;
  } catch (e) { return 0; }
}

/** この端末で通知を受け取る。スタッフPINで入れる */
function savePush(tid, pin, staff, endpoint, p256dh, auth) {
  staff_(tid, pin);
  tid = str_(tid); endpoint = str_(endpoint);
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000) throw new Error('通知の登録先が正しくありません');
  return withLock_(function () {
    ensureSheet_(SH.PUSH);
    // 同じ端末が押し直したら上書きする（行が増え続けないように）
    replace_(SH.PUSH, function (r) { return str_(r[1]) === endpoint; },
      [[tid, endpoint, str_(p256dh), str_(auth), str_(staff), new Date(), 0]]);
    return true;
  });
}

/** 通知をやめる */
function deletePush(tid, pin, endpoint) {
  staff_(tid, pin);
  endpoint = str_(endpoint);
  return withLock_(function () {
    replace_(SH.PUSH, function (r) { return str_(r[1]) === endpoint; }, []);
    return true;
  });
}

/** 設定の確認用。メニューから実行して、自分の端末に1回送る */
function testPush() {
  const ui = SpreadsheetApp.getUi();
  const subs = rowsSoft_(SH.PUSH);
  if (!subs.length) { ui.alert('通知の登録がありません。\n\nスタッフ画面の「注文」タブで「通知を受け取る」を押してから、もう一度実行してください。'); return; }
  const tids = {};
  subs.forEach(function (r) { tids[str_(r[0])] = 1; });
  let n = 0;
  Object.keys(tids).forEach(function (t) { n += webPush_(t); });
  ui.alert(n ? n + '台に送りました。端末に通知が出るか確かめてください。' : '送れませんでした。VAPIDの鍵と通知の登録を確かめてください。');
}
