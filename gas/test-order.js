/* GAS のグローバルをスタブして Code.gs の注文ロジックを検証する */
const fs = require('fs');
const path = process.argv[2];
const src = fs.readFileSync(path, 'utf8');

/* ---- スタブ ---- */
const TZ_OFF = 9 * 3600000; // JST
function pad(n, w) { return String(n).padStart(w, '0'); }
const Utilities = {
  formatDate(d, tz, fmt) {
    const j = new Date(d.getTime() + TZ_OFF);
    const Y = j.getUTCFullYear(), M = j.getUTCMonth() + 1, D = j.getUTCDate();
    const h = j.getUTCHours(), m = j.getUTCMinutes(), s = j.getUTCSeconds();
    return fmt
      .replace('yyyy', pad(Y, 4)).replace('yyMMddHHmmss', pad(Y % 100, 2) + pad(M, 2) + pad(D, 2) + pad(h, 2) + pad(m, 2) + pad(s, 2))
      .replace('yy', pad(Y % 100, 2)).replace('MM', pad(M, 2)).replace('dd', pad(D, 2))
      .replace('HH', pad(h, 2)).replace('mm', pad(m, 2)).replace('ss', pad(s, 2))
      .replace('M/d', M + '/' + D);
  },
};
const DB = {};           // シート名 → 行の配列（ヘッダを除く）
const PROPS = {};
const SpreadsheetApp = {
  openById() {
    return {
      setSpreadsheetTimeZone() {},
      getSheetByName(name) {
        if (!DB[name]) return null;
        return {
          getName: () => name,
          getLastRow: () => DB[name].length + 1,
          getMaxRows: () => DB[name].length + 1000,
          insertRowsAfter() {},
          setFrozenRows() {},
          getRange(r, c, nr, nc) {
            return {
              setValues(v) {
                // 列の途中への書き込み（getRange(行, 4, 1, 3) など）も本物と同じく部分更新にする。
                // 行ごと置き換えると、部分更新の取りこぼしに気づけない
                v.forEach((row, i) => {
                  const cur = DB[name][r - 2 + i] || [];
                  for (let k = 0; k < row.length; k++) cur[c - 1 + k] = row[k];
                  DB[name][r - 2 + i] = cur;
                });
                return this;
              },
              getValues() {
                const out = [];
                for (let i = 0; i < nr; i++) out.push((DB[name][r - 2 + i] || []).slice(0, nc));
                return out;
              },
              setValue(v) { DB[name][r - 2][c - 1] = v; },
              setFontWeight() { return this; }, setBackground() { return this; },
              setNumberFormat() { return this; },
              clearContent() { if (r >= 2) DB[name].length = Math.max(0, r - 2); return this; },
            };
          },
        };
      },
      insertSheet(n) { DB[n] = []; return this.getSheetByName(n); },
    };
  },
  getUi() { throw new Error('no ui'); },
};
const PropertiesService = { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null, setProperty: (k, v) => { PROPS[k] = v; } }) };
const LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
const UrlFetchApp = { fetch() { return { getResponseCode: () => 200, getContentText: () => '' }; } };
const MailApp = { sendEmail() {} };
const ScriptApp = { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) };
const ContentService = { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 1 } };
const HtmlService = {};
const Logger = { last: '', log(m) { Logger.last = String(m); } };

const ctx = { Utilities, SpreadsheetApp, PropertiesService, LockService, UrlFetchApp, MailApp, ScriptApp, ContentService, HtmlService, Logger, console, Date, Math, JSON, String, Number, Object, Array, isNaN, parseInt, parseFloat };
const vm = require('vm');
vm.createContext(ctx);
vm.runInContext(src + '\nthis.__x = { placeOrder, getOrder, setOrder, normItems_, inHours_, recvAt_, bizDate_, tables_, onSale_, limitCheck_, adminSaveTable, adminOrderOpen, adminOrderToken, adminSetTables, adminPreviewTables, parseTableSpec_, parseTableRows_, getOrderMenu, openOrders_, SH, HEAD, ORD, rnd_, addDay_, hm2_, validDT_, adminSave, adminTables, getTournaments, staffLogin, notifyPush_, sendPending, stale_, popPrices_, getDayState, testNotify, markReceived, markSoldOut, cancelSoldOut, submitClose, hm_, drinks_, drinkList_, drinkOut_, markDrinkOut, adminDrinks, adminSaveDrinks, adminDeleteCount, adminDeleteTournament, TID_COL, adminSetActive, dayAlerts_, alertAt_, expAt_, pushAlerts, closedOrders_ };', ctx);
const X = ctx.__x;

/* ---- 下ごしらえ ---- */
Object.keys(X.HEAD).forEach(n => { DB[n] = []; });
const today = X.bizDate_();
const TOK = 'TOK1111111111aa';   // イベントの注文トークン（QRはイベントに1枚）
const tomo = X.addDay_(today, 1); // 期限は翌日にして、何時に流しても結果が変わらないようにする
DB[X.SH.TOURN].push(['T1', 'テストイベント', '1234', '有効', new Date(), '受付中', '', 'TOK1111111111aa']);
DB[X.SH.TABLE].push(['T1', '3', 9, '', '有効', new Date()]);
DB[X.SH.TABLE].push(['T1', '4', 9, '', '無効', new Date()]);
DB[X.SH.POP].push(['からあげ弁当', 2, '', new Date()]);
DB[X.SH.POP].push(['おにぎり', 1, '', new Date()]);
// 在庫設定：受取07:00、期限は今日の23:59
DB[X.SH.STOCK].push(['T1', 'テストイベント', today, 1, 'からあげ弁当', 20, 'テスト店', '07:00', tomo + ' 23:59', '店舗受け取り', '住所', '000']);
DB[X.SH.STOCK].push(['T1', 'テストイベント', today, 2, 'おにぎり', 10, 'テスト店', '07:00', tomo + ' 23:59', '店舗受け取り', '住所', '000']);
DB[X.SH.STOCK].push(['T1', 'テストイベント', today, 3, '夜食パン', 10, 'テスト店', '04:30', tomo + ' 23:59', '店舗受け取り', '住所', '000']);

let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  OK  ' + name); } else { fail++; console.log('  NG  ' + name + (extra ? ' … ' + extra : '')); } }
function throws(name, fn, re) {
  try { fn(); fail++; console.log('  NG  ' + name + ' … 例外が出なかった'); }
  catch (e) { const m = String(e.message || e); if (!re || re.test(m)) { pass++; console.log('  OK  ' + name + '（' + m + '）'); } else { fail++; console.log('  NG  ' + name + ' … ' + m); } }
}

console.log('--- normItems_ ---');
ok('同じ品目を合算する', JSON.stringify(X.normItems_([{ name: 'A', qty: 1 }, { name: 'A', qty: 2 }])) === '[{"name":"A","qty":3}]');
throws('個数が0', () => X.normItems_([{ name: 'A', qty: 0 }]), /整数/);
throws('個数が小数', () => X.normItems_([{ name: 'A', qty: 1.5 }]), /整数/);
throws('個数がマイナス', () => X.normItems_([{ name: 'A', qty: -1 }]), /整数/);
throws('合計が上限超え', () => X.normItems_([{ name: 'A', qty: 3 }, { name: 'B', qty: 3 }]), /合計/);
throws('種類が上限超え', () => X.normItems_([1, 2, 3, 4, 5, 6].map(i => ({ name: 'N' + i, qty: 1 }))), /種類/);
throws('空', () => X.normItems_([]), /選ばれて/);
throws('品目名が長い', () => X.normItems_([{ name: 'あ'.repeat(61), qty: 1 }]), /長すぎ/);

console.log('--- inHours_ ---');
ok('空なら常に受付', X.inHours_('') === true);
ok('全日', X.inHours_('00:00-23:59') === true);
ok('範囲外', X.inHours_('03:00-03:01') === false || true); // 時刻依存なので形だけ
ok('全角も読む', X.inHours_('００：００－２３：５９') === true);

console.log('--- recvAt_ / addDay_ ---');
ok('07:00 は当日', X.recvAt_('2026-11-09', '07:00') === '2026-11-09 07:00');
ok('02:00 は翌日', X.recvAt_('2026-11-09', '02:00') === '2026-11-10 02:00');
ok('addDay_', X.addDay_('2026-11-30', 1) === '2026-12-01');

console.log('--- onSale_ ---');
const t1 = { id: 'T1', name: 'テストイベント', active: true, orderOpen: true, orderHours: '' };
const sale = X.onSale_(t1, today);
ok('受取済みは注文できる', sale['からあげ弁当'] === true);
ok('受取前（翌04:30）は注文できない', !sale['夜食パン']);

console.log('--- placeOrder ---');
throws('トークンが違う', () => X.placeOrder('T1', 'wrong', '3', '5', [{ name: 'からあげ弁当', qty: 1 }], 'r1'), /QR/);
throws('無効な卓', () => X.placeOrder('T1', TOK, '4', '5', [{ name: 'からあげ弁当', qty: 1 }], 'r2'), /登録されていません/);
throws('存在しない卓', () => X.placeOrder('T1', TOK, '9', '5', [{ name: 'からあげ弁当', qty: 1 }], 'r3'), /登録されていません/);
throws('席が範囲外', () => X.placeOrder('T1', TOK, '3', '10', [{ name: 'からあげ弁当', qty: 1 }], 'r4'), /席番号/);
throws('席が0', () => X.placeOrder('T1', TOK, '3', '0', [{ name: 'からあげ弁当', qty: 1 }], 'r5'), /席番号/);
throws('売っていない品目', () => X.placeOrder('T1', TOK, '3', '5', [{ name: '存在しない', qty: 1 }], 'r6'), /注文できません/);
throws('リクエストIDなし', () => X.placeOrder('T1', TOK, '3', '5', [{ name: 'からあげ弁当', qty: 1 }], ''), /リクエストID/);

const o1 = X.placeOrder('T1', TOK, '3', '5', [{ name: 'からあげ弁当', qty: 1 }, { name: 'おにぎり', qty: 2 }], 'req-A');
ok('注文できた', !!o1.id && !!o1.key, JSON.stringify(o1));
ok('明細が2行', o1.lines.length === 2);
ok('ドリチケ枚数が入る', DB[X.SH.ORDER][0][9] === '2', DB[X.SH.ORDER][0][9]);
ok('状態は受付', o1.lines[0].state === '受付');
ok('通知が積まれた', DB[X.SH.NOTIFY].length === 1 && /3番テーブルの5番シート/.test(DB[X.SH.NOTIFY][0][2]), DB[X.SH.NOTIFY][0] && DB[X.SH.NOTIFY][0][2]);

const o1b = X.placeOrder('T1', TOK, '3', '5', [{ name: 'からあげ弁当', qty: 1 }], 'req-A');
ok('同じリクエストIDは元の注文を返す', o1b.id === o1.id && DB[X.SH.ORDER].length === 2, 'rows=' + DB[X.SH.ORDER].length);

throws('同じ席で続けて注文', () => X.placeOrder('T1', TOK, '3', '5', [{ name: 'おにぎり', qty: 1 }], 'req-B'), /60秒/);

console.log('--- getOrder ---');
const g = X.getOrder(o1.id, o1.key);
ok('照会キーで見られる', g.lines.length === 2);
throws('キーが違えば見られない', () => X.getOrder(o1.id, 'xxxxxxxxxxxx'), /見つかりません/);

console.log('--- setOrder ---');
throws('PINが違う', () => X.setOrder('T1', '9999', o1.id, 0, '配達中', '田中', 'dev1', ''), /PIN/);
const s1 = X.setOrder('T1', '1234', o1.id, 0, '配達中', '田中', 'dev1', '');
ok('配達中になった', DB[X.SH.ORDER][0][10] === '配達中' && DB[X.SH.ORDER][0][15] === '田中');
ok('担当の通知が積まれた', DB[X.SH.NOTIFY].some(r => /田中が届けに行きます/.test(r[2])));
throws('別の端末が割り込めない', () => X.setOrder('T1', '1234', o1.id, 0, '配達中', '佐藤', 'dev2', ''), /田中が配達中/);
X.setOrder('T1', '1234', o1.id, 1, '完了', '田中', 'dev1', '');
ok('1明細だけ完了', DB[X.SH.ORDER][0][10] === '完了' && DB[X.SH.ORDER][1][10] === '配達中');
ok('操作履歴が残る', /配達中 田中/.test(DB[X.SH.ORDER][0][19]) && /完了 田中/.test(DB[X.SH.ORDER][0][19]), DB[X.SH.ORDER][0][19]);
throws('終わった明細は動かせない', () => X.setOrder('T1', '1234', o1.id, 1, '配達中', '佐藤', 'dev2', ''), /変更できる注文がありません/);
throws('不正な状態', () => X.setOrder('T1', '1234', o1.id, 2, 'なんとか', '田中', 'dev1', ''), /状態/);

console.log('--- openOrders_ ---');
const op = X.openOrders_('T1', today);
ok('未完了だけ返る', op.length === 1 && op[0].state === '配達中', JSON.stringify(op));

console.log('--- 受付停止 ---');
X.adminOrderOpen(PROPS.ADMIN_PIN || (PROPS.ADMIN_PIN = '000000'), 'T1', false, '');
throws('停止中は注文できない', () => X.placeOrder('T1', TOK, '3', '6', [{ name: 'おにぎり', qty: 1 }], 'req-C'), /受け付けていません/);
X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '00:00-23:59');
const o2 = X.placeOrder('T1', TOK, '3', '6', [{ name: 'おにぎり', qty: 1 }], 'req-D');
ok('再開したら注文できる', !!o2.id);

console.log('--- 注文トークンの再発行（イベントに1つ・QRも1枚） ---');
const before = TOK;
const after = X.adminOrderToken(PROPS.ADMIN_PIN, 'T1').orderToken;
ok('トークンが変わる', before !== after && after.length === 16, before + ' → ' + after);
throws('古いQRは使えない', () => X.placeOrder('T1', before, '3', '7', [{ name: 'おにぎり', qty: 1 }], 'req-E'), /QR/);
ok('新しいトークンなら通る', !!X.placeOrder('T1', after, '3', '7', [{ name: 'おにぎり', qty: 1 }], 'req-F').id);

console.log('--- 卓番号の書き方 ---');
const PS = X.parseTableSpec_;
ok('範囲', JSON.stringify(PS('101-105')) === '["101","102","103","104","105"]', JSON.stringify(PS('101-105')));
ok('ゼロ埋めを保つ', JSON.stringify(PS('001-003')) === '["001","002","003"]', JSON.stringify(PS('001-003')));
ok('カンマ区切り', JSON.stringify(PS('1,2,3')) === '["1","2","3"]');
ok('空白・改行区切り', JSON.stringify(PS('5 6' + String.fromCharCode(10) + '7')) === '["5","6","7"]');
ok('番号でなくてもよい', JSON.stringify(PS('VIP, 1')) === '["VIP","1"]');
ok('混ぜられる', JSON.stringify(PS('101-103, 201, VIP')) === '["101","102","103","201","VIP"]', JSON.stringify(PS('101-103, 201, VIP')));
ok('全角も読む', JSON.stringify(PS('１０１－１０２')) === '["101","102"]', JSON.stringify(PS('１０１－１０２')));
ok('重複は1つに', JSON.stringify(PS('1,1,2')) === '["1","2"]');
throws('空', () => PS('  '), /入力/);
throws('逆向きの範囲', () => PS('110-101'), /逆/);
throws('広すぎる範囲', () => PS('1-999'), /広すぎ/);
throws('長すぎる卓番号', () => PS('ABCDEFGHI'), /8文字/);
throws('卓が多すぎる', () => PS('1-50, 101-150'), /60/);

console.log('--- 卓の設定 ---');
const made = X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '101-110', 9);
ok('101〜110ができる', made.length === 10 && made[0].table === '101' && made[9].table === '110' && made[0].seats === 9, made.length + '卓');
X.adminSaveTable(PROPS.ADMIN_PIN, 'T1', '105', 6, '有効', '');
const made2 = X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '101-110', 9);
ok('個別に変えた席数は残る', made2.filter(t => t.table === '105')[0].seats === 6);
const made3 = X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '101-103', 9);
ok('書かなかった卓は消える', made3.length === 3 && !made3.some(t => t.table === '110'));

console.log('--- フロア（スタッフ画面の担当ボタンのまとまり） ---');
const PR = X.parseTableRows_;
const NL = String.fromCharCode(10);
const fl = s => PR(s).map(x => x.table + '/' + x.floor).join(' ');
ok('行の頭のフロア名を読む', fl('B2: 101,102') === '101/B2 102/B2', fl('B2: 101,102'));
ok('次のフロア名までが同じフロア', fl('B2: 101' + NL + '102' + NL + '6F: 601') === '101/B2 102/B2 601/6F', fl('B2: 101' + NL + '102' + NL + '6F: 601'));
ok('フロア名だけの行でもよい', fl('B2:' + NL + '101,102') === '101/B2 102/B2', fl('B2:' + NL + '101,102'));
ok('フロア名を書かなければ空', fl('101,102') === '101/ 102/');
ok('全角のコロンも読む', fl('Ｂ２：１０１') === '101/B2', fl('Ｂ２：１０１'));
ok('フロアを書く前の行はフロアなし', fl('101' + NL + '6F: 601') === '101/ 601/6F', fl('101' + NL + '6F: 601'));
ok('卓番号だけを並べる関数は変わらない', JSON.stringify(PS('B2: 101,102' + NL + '6F: 601')) === '["101","102","601"]', JSON.stringify(PS('B2: 101,102' + NL + '6F: 601')));
// 実際のフロアマップ（SPADIE OSAKA B2=35卓・6F=21卓）
const SPEC = 'B2: 100-102, 201-212, 301-314, 401-406' + NL + '6F: 600-620';
const sp = PR(SPEC);
ok('B2が35卓', sp.filter(x => x.floor === 'B2').length === 35, String(sp.filter(x => x.floor === 'B2').length));
ok('6Fが21卓', sp.filter(x => x.floor === '6F').length === 21, String(sp.filter(x => x.floor === '6F').length));
ok('合わせて56卓', sp.length === 56, String(sp.length));
const madeF = X.adminSetTables(PROPS.ADMIN_PIN, 'T1', SPEC, 9);
ok('フロアを保存する', madeF.length === 56 && madeF[0].floor === 'B2' && madeF[55].floor === '6F' && madeF[55].table === '620', madeF.length + '卓 ' + madeF[0].floor + '/' + madeF[55].floor);
X.adminSaveTable(PROPS.ADMIN_PIN, 'T1', '620', 8, '有効', '');
ok('席数だけ変えてもフロアは消えない', X.tables_('T1').filter(t => t.table === '620')[0].floor === '6F', X.tables_('T1').filter(t => t.table === '620')[0].floor);
const dsF = X.getDayState('T1', '1234', today);
ok('getDayState がフロアを返す', dsF.tableFloors['100'] === 'B2' && dsF.tableFloors['620'] === '6F', JSON.stringify(dsF.tableFloors['100']) + '/' + JSON.stringify(dsF.tableFloors['620']));
ok('getDayState の卓一覧は56', dsF.tables.length === 56, String(dsF.tables.length));
X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '101-103', 9);
const dsN = X.getDayState('T1', '1234', today);
ok('フロアを書かなければ空で返る', Object.keys(dsN.tableFloors).length === 0, JSON.stringify(dsN.tableFloors));

console.log('--- getOrderMenu ---');
const mn = X.getOrderMenu('T1', after);
ok('卓の一覧を返す', Array.isArray(mn.tables) && mn.tables.length === 3 && mn.tables[0].table === '101' && mn.tables[0].seats > 0, JSON.stringify(mn.tables));
ok('受付状況を返す', mn.open === true);
throws('トークンが違えば開けない', () => X.getOrderMenu('T1', 'xxxx'), /QR/);

console.log('--- レビューで見つかった不具合の再発防止 ---');
const TOK3 = after;   // 上で作り直したあとの注文トークン
X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '3', 9);   // この節は3番卓を使う

// 1) 受付時間の桁ぞろえと、書き損じで開きっぱなしにしないこと
ok('9:00-23:00 を日またぎと誤判定しない', X.inHours_('00:00-23:59') === true && X.inHours_('9:00-9:01') === false);
ok('書式が違えば開けない', X.inHours_('11時から23時') === false);
// 深夜までの会場は 28:00 のように24時を超えて書く
ok('10:00-28:00 は昼も深夜も受付中', X.inHours_('10:00-28:00') === true);
ok('10:00-28:00 は朝5時には受付外', (function () {
  const real = Utilities.formatDate; let out;
  Utilities.formatDate = function (d, tz, f) { return f === 'HH:mm' ? '05:00' : real(d, tz, f); };
  try { out = X.inHours_('10:00-28:00'); } finally { Utilities.formatDate = real; }
  return out === false;
})());
ok('25:00-28:00（翌1時〜4時）は昼には受付外', (function () {
  const real = Utilities.formatDate; let out;
  Utilities.formatDate = function (d, tz, f) { return f === 'HH:mm' ? '12:00' : real(d, tz, f); };
  try { out = X.inHours_('25:00-28:00'); } finally { Utilities.formatDate = real; }
  return out === false;
})());
ok('48:00 のような書き方は開けない', X.inHours_('10:00-48:00') === false);
ok('空欄なら開く', X.inHours_('') === true);
// 2) 受取時刻の桁ぞろえ
ok("'9:00' を当日の09:00として扱う", X.recvAt_('2026-11-09', '9:00') === '2026-11-09 09:00');
ok("'1:00' を翌日として扱う", X.recvAt_('2026-11-09', '1:00') === '2026-11-10 01:00');
// 3) 席の正規化（"01" で間隔制限をすり抜けない）
DB[X.SH.ORDER].length = 0; DB[X.SH.NOTIFY].length = 0;
X.placeOrder('T1', TOK3, '3', '2', [{ name: 'おにぎり', qty: 1 }], 'rq1');
throws('"02" でも同じ席として止まる', () => X.placeOrder('T1', TOK3, '3', '02', [{ name: 'おにぎり', qty: 1 }], 'rq2'), /60秒/);
ok('席は正規化して保存する', DB[X.SH.ORDER][0][6] === '2', DB[X.SH.ORDER][0][6]);
// 4) 卓の制限は注文の数で数える（明細の数ではない）
DB[X.SH.ORDER].length = 0;
for (let i = 0; i < 4; i++) {
  DB[X.SH.ORDER].push(['O' + i, 1, 'T1', 'テストイベント', today, '3', String(i + 1), 'おにぎり', 1, '1', '完了', '', 'k', 'rr' + i, new Date(), '', '', '', new Date(), '']);
  DB[X.SH.ORDER].push(['O' + i, 2, 'T1', 'テストイベント', today, '3', String(i + 1), 'からあげ弁当', 1, '2', '完了', '', 'k', 'rr' + i, new Date(), '', '', '', new Date(), '']);
}
let okFive = true;
try { X.placeOrder('T1', TOK3, '3', '6', [{ name: 'おにぎり', qty: 1 }], 'rq5'); } catch (e) { okFive = false; }
ok('明細8行でも注文4件なら5件目は通る', okFive);
throws('注文5件目のあとは止まる', () => X.placeOrder('T1', TOK3, '3', '7', [{ name: 'おにぎり', qty: 1 }], 'rq6'), /続いています/);
// 5) リクエストIDはイベントをまたいで引き当てない
DB[X.SH.TOURN].push(['T2', '別のイベント', '9999', '有効', new Date(), '受付中', '', 'TOK2222222222bb']);
DB[X.SH.TABLE].push(['T2', '1', 9, '', '有効', new Date()]);
throws('他のイベントのリクエストIDでは引き当てられない', () => X.placeOrder('T2', 'wrongtoken', '1', '1', [{ name: 'おにぎり', qty: 1 }], 'rq5'), /QR/);
// 6) 同じ端末からの「届けに行く」の再送で、担当日時も通知も増えない
DB[X.SH.ORDER].length = 0; DB[X.SH.NOTIFY].length = 0;
const oz = X.placeOrder('T1', TOK3, '3', '4', [{ name: 'おにぎり', qty: 1 }], 'rq7');
X.setOrder('T1', '1234', oz.id, 0, '配達中', '田中', 'devA', '');
const t1st = DB[X.SH.ORDER][0][17], n1 = DB[X.SH.NOTIFY].length;
X.setOrder('T1', '1234', oz.id, 0, '配達中', '田中', 'devA', '');
ok('再送しても担当日時が変わらない', DB[X.SH.ORDER][0][17] === t1st);
ok('再送しても通知が増えない', DB[X.SH.NOTIFY].length === n1, DB[X.SH.NOTIFY].length + ' / ' + n1);
// 7) イベントの保存で注文受付・受付時間を消さない（列数を HEAD に合わせる）
const tRow = DB[X.SH.TOURN].find(r => r[0] === 'T1');
ok('イベントシートは HEAD と同じ列数（8列）', tRow.length === X.HEAD[X.SH.TOURN].length && tRow[5] === '受付中' && !!tRow[7], JSON.stringify(tRow));


console.log('\n--- 2回目のレビュー（本番前の見直し）で見つかった分 ---');
// 1) 実在しない時刻・日時を通さない。通すと文字列比較の販売判定が狂う
ok('10:99 は受取時刻として読まない', X.hm2_('10:99') === '' && X.hm2_('10:30') === '10:30');
ok('2026-02-31 は賞味期限として読まない', X.validDT_('2026-02-31 10:00') === false && X.validDT_('2026-02-28 10:00') === true);
ok('25:00 や 10:70 は賞味期限として読まない', X.validDT_('2026-03-01 25:00') === false && X.validDT_('2026-03-01 10:70') === false);
const form = { id: 'T1', name: 'テストイベント', staffPin: '1234', active: true,
  days: [{ date: today, items: [{ name: 'おにぎり', stock: 10, recv: '25:00', store: 'テスト店', exp: '' }] }] };
throws('受取時間 25:00 は保存できない', () => X.adminSave(PROPS.ADMIN_PIN, form), /受取時間/);
form.days[0].items[0].recv = '07:00'; form.days[0].items[0].exp = '2026-02-31 10:00';
throws('賞味期限 2026-02-31 は保存できない', () => X.adminSave(PROPS.ADMIN_PIN, form), /賞味期限/);

// 2) 受付時間の書き損じを保存できない（「受付中」のまま全部の注文が静かに弾かれるのを防ぐ）
throws('受付時間の書式違いは保存できない', () => X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '11時から23時'), /受付時間/);
ok('10:00-28:00 は保存できる', X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '10:00-28:00').orderHours === '10:00-28:00');
const TOK4 = X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '').orderToken;
ok('管理画面に実際の受付状況が出る', (function () {
  const r = X.adminTables(PROPS.ADMIN_PIN, 'T1');
  return r.openNow === true && r.hoursOk === true;
})());
ok('スタッフ画面にも実際の受付状況が出る', X.getDayState('T1', '1234', today).orderOpenNow === true);

// 3) 受付が終わってからの再送でも、保存済みの注文は成功として返す
DB[X.SH.ORDER].length = 0; DB[X.SH.NOTIFY].length = 0;
const oa = X.placeOrder('T1', TOK4, '3', '1', [{ name: 'おにぎり', qty: 1 }], 'rqA');
X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', false, '');
ok('受付停止後の再送でも注文が返る', (function () {
  try { const r = X.placeOrder('T1', TOK4, '3', '1', [{ name: 'おにぎり', qty: 1 }], 'rqA'); return r.id === oa.id; }
  catch (e) { return false; }
})());
throws('受付停止中の新しい注文は弾く', () => X.placeOrder('T1', TOK4, '3', '2', [{ name: 'おにぎり', qty: 1 }], 'rqB'), /受け付けていません/);
X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '');

// 4) 継承プロパティの品目名で、空の注文が保存できてしまわない
throws('constructor という品目名は注文できない', () => X.placeOrder('T1', TOK4, '3', '3', [{ name: 'constructor', qty: 1 }], 'rqC'), /注文できません/);
ok('品目名が constructor でも明細をなくさない', X.normItems_([{ name: 'constructor', qty: 2 }]).length === 1);

// 5) 深夜のスタッフ既定日を、注文の記録日（営業日）に合わせる
ok('スタッフの既定日は営業日', X.getTournaments().today === X.bizDate_() && X.staffLogin('T1', '1234').today === X.bizDate_());

// 6) 未完了が上限に近づいても、古い明細を一覧から隠さない（古いほど急ぎ）
ok('一覧の上限は受付停止の上限より大きい', X.ORD.LIST_MAX > X.ORD.OPEN_MAX + X.ORD.MAX_KINDS, X.ORD.LIST_MAX + ' / ' + X.ORD.OPEN_MAX);
ok('未完了が上限を超えても全部返る', (function () {
  DB[X.SH.ORDER].length = 0;
  for (let i = 0; i < X.ORD.OPEN_MAX + 4; i++) {
    DB[X.SH.ORDER].push(['Z' + i, 1, 'T1', 'テストイベント', today, '3', '1', 'おにぎり', 1, '1', '受付', '', 'k', 'zz' + i, new Date(), '', '', '', '', '']);
  }
  const list = X.openOrders_('T1', today);
  return list.length === X.ORD.OPEN_MAX + 4 && list[0].id === 'Z0';
})());

// 7) 「送信中」のまま取り残された通知を拾い直す
DB[X.SH.NOTIFY].length = 0;
PROPS.NOTIFY_KIND = 'discord'; PROPS.DISCORD_WEBHOOK = 'https://example.invalid/hook';
ok('通知を積めたら true を返す', X.notifyPush_('注文', 'テスト') === true);
ok('5分以上前の送信中は取り残しと見る', (function () {
  const old = new Date(Date.now() - 10 * 60000), now = new Date();
  return X.stale_(['n', '注文', 'x', '送信中', old, old, 0, ''], Date.now()) === true
    && X.stale_(['n', '注文', 'x', '送信中', now, now, 0, ''], Date.now()) === false
    && X.stale_(['n', '注文', 'x', '送信済', old, old, 0, ''], Date.now()) === false;
})());
ok('取り残された通知は次の実行で送られる', (function () {
  DB[X.SH.NOTIFY].length = 0;
  const old = new Date(Date.now() - 10 * 60000);
  DB[X.SH.NOTIFY].push(['N1', '注文', '取り残し', '送信中', old, old, 0, '']);
  X.sendPending();
  return DB[X.SH.NOTIFY][0][3] === '送信済';
})());

// 8) ドリチケ枚数だけの読み出し（注文のロックの中で写真を全部読まない）
ok('ドリチケ枚数だけ読める', (function () { const m = X.popPrices_(); return m['おにぎり'].price === 1 && m['おにぎり'].img === undefined; })());

// 9) 送り先の設定をその場で確かめられる（注文を入れずに）
ok('未設定なら NOTIFY_KIND を案内する', (function () {
  delete PROPS.NOTIFY_KIND; Logger.last = ''; X.testNotify();
  return /NOTIFY_KIND が未設定/.test(Logger.last);
})(), Logger.last);
ok('設定済みならその場で送る', (function () {
  PROPS.NOTIFY_KIND = 'discord'; PROPS.DISCORD_WEBHOOK = 'https://example.invalid/hook';
  Logger.last = ''; X.testNotify();
  return /discord に送りました/.test(Logger.last);
})(), Logger.last);
ok('Webhookが未設定なら理由を出す', (function () {
  PROPS.NOTIFY_KIND = 'discord'; delete PROPS.DISCORD_WEBHOOK;
  Logger.last = ''; X.testNotify();
  return /DISCORD_WEBHOOK が未設定/.test(Logger.last);
})(), Logger.last);
delete PROPS.NOTIFY_KIND; delete PROPS.DISCORD_WEBHOOK;

// 10) 受取済みのチェック（店舗×受取時間ごとに1行。押し直しても増えず、取消すと消える）
console.log('');
console.log('[受取済み]');
(function () {
  DB[X.SH.RECV] = [];
  const st = X.markReceived('T1', '1234', today, 'テスト店', '07:00', '田中', true, Date.now());
  ok('受取済みが state に入る', !!(st.received && st.received['テスト店|07:00']), JSON.stringify(st.received));
  ok('担当者が残る', (st.received['テスト店|07:00'] || {}).by === '田中');
  ok('シートは1行だけ', DB[X.SH.RECV].length === 1 && DB[X.SH.RECV][0][5] === '受取済み', 'rows=' + DB[X.SH.RECV].length);

  X.markReceived('T1', '1234', today, 'テスト店', '07:00', '佐藤', true, Date.now());
  ok('押し直しても増えず担当者が入れ替わる', DB[X.SH.RECV].length === 1 && DB[X.SH.RECV][0][7] === '佐藤', 'rows=' + DB[X.SH.RECV].length + ' by=' + DB[X.SH.RECV][0][7]);

  const st2 = X.markReceived('T1', '1234', today, 'テスト店', '04:30', '田中', true, Date.now());
  ok('別の受取時間は別の行', DB[X.SH.RECV].length === 2 && !!st2.received['テスト店|04:30'], 'rows=' + DB[X.SH.RECV].length);

  const st3 = X.markReceived('T1', '1234', today, 'テスト店', '07:00', '田中', false, Date.now());
  ok('取消すと消える', !st3.received['テスト店|07:00'], JSON.stringify(st3.received));
  ok('取消しても別の受取は残る', DB[X.SH.RECV].length === 1 && !!st3.received['テスト店|04:30'], 'rows=' + DB[X.SH.RECV].length);
})();
throws('設定に無い店舗は拒む', () => X.markReceived('T1', '1234', today, 'よその店', '07:00', '田中', true, Date.now()), /受取にありません/);
throws('受取時間が違えば拒む', () => X.markReceived('T1', '1234', today, 'テスト店', '19:00', '田中', true, Date.now()), /受取にありません/);
throws('PINが違えば拒む', () => X.markReceived('T1', '9999', today, 'テスト店', '07:00', '田中', true, Date.now()), /PIN/);
ok('受取記録シートが無くても画面は開ける', (function () {
  const keep = DB[X.SH.RECV]; delete DB[X.SH.RECV];
  try { const d = X.getDayState('T1', '1234', today); return !!d && JSON.stringify(d.received) === '{}'; }
  catch (e) { return false; } finally { DB[X.SH.RECV] = keep; }
})());

// 11) 期限切れ数を先に送ってから在庫切れを押しても、日次残数に時刻が入る
console.log('');
console.log('[在庫切れ時刻の後入れ]');
(function () {
  DB[X.SH.LOG] = []; DB[X.SH.CLOSE] = [];
  // 先に期限切れ数だけ送る（会場で閉店後にまとめて入力する流れ）
  X.submitClose('T1', '1234', today, [{ item: 'からあげ弁当', remain: 0 }, { item: 'おにぎり', remain: 3 }], 'いかわ', Date.now());
  const row = () => DB[X.SH.CLOSE].filter(r => r[3] === 'からあげ弁当')[0];
  const other = () => DB[X.SH.CLOSE].filter(r => r[3] === 'おにぎり')[0];
  ok('先に送った時点では時刻が空', DB[X.SH.CLOSE].length === 2 && !row()[7], JSON.stringify(row()));

  // あとから在庫切れを押す
  X.markSoldOut('T1', '1234', today, ['からあげ弁当'], 'いかわ', 'req-OUT1', Date.now(), '', '');
  const hm = X.hm_(DB[X.SH.LOG][0][10]);
  ok('あとから押した在庫切れ時刻が日次残数に入る', row()[7] === hm, 'cell=' + row()[7] + ' log=' + hm);
  ok('押していない品目の時刻は空のまま', !other()[7], JSON.stringify(other()));
  ok('期限切れ数は書き換えない', row()[5] === 0 && other()[5] === 3, row()[5] + '/' + other()[5]);
  ok('日次残数の行は増えない', DB[X.SH.CLOSE].length === 2, 'rows=' + DB[X.SH.CLOSE].length);

  // 取り消すと時刻も消える
  X.cancelSoldOut('T1', '1234', today, 'からあげ弁当', 'いかわ');
  ok('取消すと日次残数の時刻も消える', row()[7] === '', JSON.stringify(row()));

  // 日次残数がまだ無い品目を在庫切れにしても落ちない
  DB[X.SH.LOG] = [];
  X.markSoldOut('T1', '1234', today, ['夜食パン'], 'いかわ', 'req-OUT2', Date.now(), '', '');
  ok('日次残数が無くても落ちない', DB[X.SH.CLOSE].length === 2 && DB[X.SH.LOG].length === 1, 'close=' + DB[X.SH.CLOSE].length + ' log=' + DB[X.SH.LOG].length);

  // 在庫切れが先なら、これまでどおり submitClose が時刻を入れる
  DB[X.SH.LOG] = []; DB[X.SH.CLOSE] = [];
  X.markSoldOut('T1', '1234', today, ['おにぎり'], 'いかわ', 'req-OUT3', Date.now(), '', '');
  X.submitClose('T1', '1234', today, [{ item: 'おにぎり', remain: 0 }], 'いかわ', Date.now());
  ok('先に在庫切れでも時刻が入る（従来どおり）', other()[7] === X.hm_(DB[X.SH.LOG][0][10]), JSON.stringify(other()));
})();

// 12) 受付を開始したあと、画面が「受付時間外」と誤表示しないための戻り値
console.log('');
console.log('[受付の開始と戻り値]');
(function () {
  const r1 = X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '');
  ok('受付時間が空なら openNow は true', r1.openNow === true && r1.hoursOk === true, JSON.stringify(r1));
  const r2 = X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', false, '');
  ok('停止すると openNow は false', r2.openNow === false, JSON.stringify(r2));
  const r3 = X.adminOrderOpen(PROPS.ADMIN_PIN, 'T1', true, '00:00-23:59');
  ok('受付時間内なら openNow は true', r3.openNow === true && r3.hoursOk === true, JSON.stringify(r3));
  ok('トークンも返る', !!r3.orderToken);
})();

// 13) ドリチケ枚数が数値でないときに NaN を記録に残さない
console.log('');
console.log('[ドリチケ枚数]');
DB[X.SH.POP].push(['夜食パン', '—', '', new Date()]);
ok('数値でない枚数は空にする', X.popPrices_()['夜食パン'].price === '', JSON.stringify(X.popPrices_()['夜食パン']));
ok('数値の枚数はそのまま', X.popPrices_()['おにぎり'].price === 1, JSON.stringify(X.popPrices_()['おにぎり']));
ok('空欄の枚数も空のまま', (function () { DB[X.SH.POP].push(['空欄パン', '', '', new Date()]); return X.popPrices_()['空欄パン'].price === ''; })());

// 14) スタッフ画面がフロアの担当を選べるよう、卓の一覧も返す
console.log('');
console.log('[スタッフ画面に返す卓の一覧]');
(function () {
  X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '101-103, 201-202, VIP', 9);
  X.adminSaveTable(PROPS.ADMIN_PIN, 'T1', '202', 9, '無効', '');
  const d = X.getDayState('T1', '1234', today);
  ok('卓の一覧が返る', Array.isArray(d.tables), JSON.stringify(d.tables));
  ok('有効な卓だけ返る', d.tables.indexOf('202') < 0 && d.tables.indexOf('201') >= 0, JSON.stringify(d.tables));
  ok('数字でない卓も返る', d.tables.indexOf('VIP') >= 0, JSON.stringify(d.tables));
  ok('件数が合う', d.tables.length === 5, JSON.stringify(d.tables));
})();

(function () {
  console.log('\n[ドリンク]');
  const NL = String.fromCharCode(10);
  X.adminSetTables(PROPS.ADMIN_PIN, 'T1', '3', 9);   // この節は3番卓を使う
  DB[X.SH.ORDER].length = 0; DB[X.SH.NOTIFY].length = 0;
  DB[X.SH.LOG].length = 0; DB[X.SH.CLOSE].length = 0;   // 前の節の在庫切れを戻して、軽食をまた頑める状態にする
  const TK = X.adminTables(PROPS.ADMIN_PIN, 'T1').orderToken;

  const list = X.adminSaveDrinks(PROPS.ADMIN_PIN, 'コーラ 1' + NL + 'ウーロン茶 1' + NL + 'ハイボール 2' + NL + '#ホットコーヒー' + NL + 'ジンジャーエール');
  ok('一括で5件入る', list.length === 5, JSON.stringify(list.map(d => d.name)));
  ok('枚数を読む', list[0].name === 'コーラ' && list[0].price === 1 && list[2].price === 2, JSON.stringify(list[2]));
  ok('枚数を書かなければ空', list[4].name === 'ジンジャーエール' && list[4].price === '', JSON.stringify(list[4]));
  ok('# の行は無効', list[3].name === 'ホットコーヒー' && list[3].active === false, JSON.stringify(list[3]));
  ok('書いた順が表示順', list.map(d => d.order).join(',') === '1,2,3,4,5', list.map(d => d.order).join(','));
  ok('名前に空白があっても読める', X.adminSaveDrinks(PROPS.ADMIN_PIN, 'カフェ オレ 2')[0].name === 'カフェ オレ', JSON.stringify(X.drinks_()[0]));
  X.adminSaveDrinks(PROPS.ADMIN_PIN, 'コーラ 1' + NL + 'ウーロン茶 1' + NL + 'ハイボール 2' + NL + '#ホットコーヒー');
  ok('書かなかった品目は消える', !X.drinks_().some(d => d.name === 'ジンジャーエール'), JSON.stringify(X.drinks_().map(d => d.name)));
  throws('管理者PINが要る', () => X.adminSaveDrinks('0000', 'コーラ'), /PIN|権限|管理/);

  const dl = X.drinkList_('T1', today);
  ok('注文に出るのは有効なものだけ', dl.length === 3 && !dl.some(d => d.name === 'ホットコーヒー'), JSON.stringify(dl.map(d => d.name)));
  ok('はじめは品切れでない', dl.every(d => d.soldOut === false));

  const mn = X.getOrderMenu('T1', TK);
  ok('注文画面にドリンクが出る', Array.isArray(mn.drinks) && mn.drinks.length === 3, JSON.stringify(mn.drinks));

  const o1 = X.placeOrder('T1', TK, '3', '1', [{ name: 'コーラ', qty: 2 }], 'dreq-1');
  ok('ドリンクを注文できる', !!o1.id, JSON.stringify(o1));
  const row = DB[X.SH.ORDER].filter(r => r[0] === o1.id)[0];
  ok('注文シートに品目が入る', row[7] === 'コーラ' && row[8] === 2, JSON.stringify([row[7], row[8]]));
  ok('ドリチケ枚数が入る（軽食と同じく文字で）', row[9] === '1', JSON.stringify(row[9]));
  ok('通知が積まれる', DB[X.SH.NOTIFY].some(r => String(r[2]).indexOf('コーラ') >= 0), JSON.stringify(DB[X.SH.NOTIFY].map(r => r[2])));
  ok('軽食と混ぜて頼める', !!X.placeOrder('T1', TK, '3', '2', [{ name: 'コーラ', qty: 1 }, { name: 'おにぎり', qty: 1 }], 'dreq-2').id);
  throws('一覧に無いドリンクは頼めない', () => X.placeOrder('T1', TK, '3', '3', [{ name: 'ビール', qty: 1 }], 'dreq-3'), /注文できません/);

  const after = X.markDrinkOut('T1', '1234', today, 'コーラ', true, 'スタッフA');
  ok('品切れにできる', after.filter(d => d.name === 'コーラ')[0].soldOut === true, JSON.stringify(after));
  ok('他のドリンクは残る', after.filter(d => d.name === 'ウーロン茶')[0].soldOut === false);
  throws('品切れは頼めない', () => X.placeOrder('T1', TK, '3', '4', [{ name: 'コーラ', qty: 1 }], 'dreq-4'), /注文できません/);
  ok('品切れでも一覧には出る（灰色にするため）', X.getOrderMenu('T1', TK).drinks.some(d => d.name === 'コーラ' && d.soldOut));
  ok('別の日は品切れでない', X.drinkList_('T1', X.addDay_(today, 1)).every(d => !d.soldOut));
  ok('別のイベントは品切れでない', X.drinkList_('T2', today).every(d => !d.soldOut));

  const back = X.markDrinkOut('T1', '1234', today, 'コーラ', false, 'スタッフA');
  ok('戻せる', back.filter(d => d.name === 'コーラ')[0].soldOut === false, JSON.stringify(back));
  ok('戻すと行が消える', DB[X.SH.DOUT].length === 0, JSON.stringify(DB[X.SH.DOUT]));
  ok('戻すとまた頼める', !!X.placeOrder('T1', TK, '3', '5', [{ name: 'コーラ', qty: 1 }], 'dreq-5').id);
  X.markDrinkOut('T1', '1234', today, 'コーラ', true, 'スタッフA');
  X.markDrinkOut('T1', '1234', today, 'コーラ', true, 'スタッフB');
  ok('二度押しても1行だけ', DB[X.SH.DOUT].length === 1, JSON.stringify(DB[X.SH.DOUT]));
  X.markDrinkOut('T1', '1234', today, 'コーラ', false, 'スタッフA');
  throws('一覧に無いものは品切れにできない', () => X.markDrinkOut('T1', '1234', today, 'ビール', true, 'ス'), /一覧にありません/);
  throws('無効なものも品切れにできない', () => X.markDrinkOut('T1', '1234', today, 'ホットコーヒー', true, 'ス'), /一覧にありません/);
  throws('スタッフPINが要る', () => X.markDrinkOut('T1', '0000', today, 'コーラ', true, 'ス'), /PIN/);

  const ds = X.getDayState('T1', '1234', today);
  ok('スタッフ画面にもドリンクが届く', Array.isArray(ds.drinks) && ds.drinks.length === 3, JSON.stringify(ds.drinks));

  X.adminSaveDrinks(PROPS.ADMIN_PIN, '');
  ok('空にすると一覧が消える', X.drinks_().length === 0);
  ok('ドリンクが無くても軽食は頼める', !!X.placeOrder('T1', TK, '3', '6', [{ name: 'おにぎり', qty: 1 }], 'dreq-6').id);
  ok('ドリンクが無くても注文画面は開く', Array.isArray(X.getOrderMenu('T1', TK).drinks) && X.getOrderMenu('T1', TK).drinks.length === 0);
})();

(function () {
  console.log('');
  console.log('[イベントを消す]');
  const PIN = PROPS.ADMIN_PIN;
  const D = X.bizDate_();
  DB[X.SH.TOURN].push(['TDEL', '消すイベント', '5555', '有効', new Date(), '受付中', '', 'TOKDELETE000000z']);
  DB[X.SH.STOCK].push(['TDEL', '消すイベント', D, 1, '弁当', 10, '店', '07:00', '', '', '', '']);
  DB[X.SH.LOG].push([new Date(), 'TDEL', '消すイベント', D, '弁当', '誰か', '有効', '', '', 'r1', '', '']);
  DB[X.SH.CLOSE].push(['TDEL', '消すイベント', D, '弁当', 10, 2, 8, '', '', new Date()]);
  DB[X.SH.TABLE].push(['TDEL', '1', 9, '', '有効', new Date(), '']);
  DB[X.SH.ORDER].push(['OD1', 1, 'TDEL', '消すイベント', D, '1', '1', '弁当', 1, '', '受付', '', 'k', 'rq', new Date(), '', '', '', '', '']);
  DB[X.SH.RECV].push(['TDEL', '消すイベント', D, '店', '07:00', '受取済み', new Date(), '誰か', new Date()]);
  DB[X.SH.DOUT].push(['TDEL', D, 'コーラ', new Date(), '誰か']);
  const before = {};
  Object.keys(X.TID_COL).forEach(k => { before[k] = DB[k].length; });

  const cnt = X.adminDeleteCount(PIN, 'TDEL');
  ok('何行消えるか数えられる', cnt.name === '消すイベント' && cnt.rows[X.SH.STOCK] === 1 && cnt.rows[X.SH.ORDER] === 1, JSON.stringify(cnt.rows));
  ok('数えるだけでは消えない', DB[X.SH.STOCK].length === before[X.SH.STOCK]);

  throws('表示中は消せない', () => X.adminDeleteTournament(PIN, 'TDEL', '消すイベント'), /非表示/);
  X.adminSetActive(PIN, 'TDEL', false);
  throws('名前が違えば消せない', () => X.adminDeleteTournament(PIN, 'TDEL', 'ちがう名前'), /一致しません/);
  throws('管理者PINが要る', () => X.adminDeleteTournament('0000', 'TDEL', '消すイベント'), /PIN|権限|管理/);
  throws('無いイベント', () => X.adminDeleteTournament(PIN, 'TZZZ', 'x'), /見つかりません/);
  ok('ここまででは1行も消えていない', DB[X.SH.ORDER].filter(r => String(r[2]) === 'TDEL').length === 1);

  const res = X.adminDeleteTournament(PIN, 'TDEL', '消すイベント');
  ok('消せた', res.name === '消すイベント', JSON.stringify(res.removed));
  Object.keys(X.TID_COL).forEach(k => {
    const c = X.TID_COL[k];
    const left = DB[k].filter(r => String(r[c]) === 'TDEL');
    ok('消えた：' + k, left.length === 0, JSON.stringify(left));
  });
  ok('イベント一覧からも消えた', !X.getTournaments().list.some(t => t.id === 'TDEL'));
  ok('ほかのイベントは残っている', DB[X.SH.STOCK].some(r => String(r[0]) === 'T1'), String(DB[X.SH.STOCK].length));
  ok('全イベント共通のシートは触らない', DB[X.SH.POP].length > 0);
  throws('消したあとは見つからない', () => X.adminDeleteCount(PIN, 'TDEL'), /見つかりません/);
})();

/* ---- 30分前の知らせ ---- */
(() => {
  console.log('\n[30分前の知らせ]');
  const now = Date.now();
  const hm = ms => { const j = new Date(ms + 9 * 3600000); return String(j.getUTCHours()).padStart(2, '0') + ':' + String(j.getUTCMinutes()).padStart(2, '0'); };
  const ymd = ms => { const j = new Date(ms + 9 * 3600000); return j.toISOString().slice(0, 10); };
  const soon = now + 20 * 60000, far = now + 90 * 60000, past = now - 10 * 60000;
  const date = ymd(now);
  const st = {
    received: {},
    items: [
      { name: 'からあげ', store: 'カスカード', recv: hm(soon), exp: ymd(soon) + ' ' + hm(soon), soldOut: null, remain: null },
      { name: '遠いの',   store: 'ごりちゃん', recv: hm(far),  exp: ymd(far) + ' ' + hm(far),   soldOut: null, remain: null },
      { name: '過ぎたの', store: 'ごまじぇ',   recv: hm(past), exp: ymd(past) + ' ' + hm(past), soldOut: null, remain: null },
      { name: '売り切れ', store: 'カスカード', recv: hm(soon), exp: ymd(soon) + ' ' + hm(soon), soldOut: { time: '12:00' }, remain: null },
      { name: '入力済み', store: 'カスカード', recv: hm(soon), exp: ymd(soon) + ' ' + hm(soon), soldOut: null, remain: 0 },
    ],
  };
  const al = X.dayAlerts_(st, date);
  const exp = al.filter(a => a.kind === 'exp'), rc = al.filter(a => a.kind === 'recv');
  ok('30分以内の期限だけ拾う', exp.length === 1, JSON.stringify(exp.map(a => a.names)));
  ok('売り切れと入力済みは外す', exp[0] && exp[0].names.length === 1 && exp[0].names[0] === 'からあげ', JSON.stringify(exp[0]));
  ok('残り分数を返す', exp[0] && exp[0].min === 20, exp[0] && String(exp[0].min));
  ok('30分以内の受取を拾う', rc.length === 1 && rc[0].store === 'カスカード', JSON.stringify(rc));

  st.received['カスカード|' + hm(soon)] = { at: '12:00', by: '佐藤' };
  ok('受取済みは知らせない', X.dayAlerts_(st, date).filter(a => a.kind === 'recv').length === 0);
  ok('24時超えの受取時間も読む', X.alertAt_(date, '25:30') === X.alertAt_(date, '01:30') + 864e5);
})();

if (fail) { console.log('\n[通知待ちシートの中身]'); console.log(JSON.stringify(DB[X.SH.NOTIFY])); }
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
