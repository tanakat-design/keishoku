/**
 * サービスワーカー（sw.js）が通知の文面を作るところを Node で確かめる。
 *   node test-sw.js
 *
 * 通知が届いてからサーバーに聞きに行き、前回との差分で
 * 「新しい注文」と「誰かが届けに行った」を見分ける。ここを間違えると、
 * 注文のたびに「誰かが対応中」と出たり、逆に何も出なくなったりする。
 */
const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync('sw.js', 'utf8');

/** sw.js を、偽の self / indexedDB / fetch の上で動かす */
function load(state, day) {
  const store = Object.assign({}, state);
  const listeners = {};
  const ctx = {
    self: {
      addEventListener: (k, f) => { listeners[k] = f; },
      skipWaiting: () => {}, clients: { claim: () => {}, matchAll: async () => [] },
      registration: { showNotification: async () => {}, scope: 'https://x/' },
    },
    indexedDB: {
      open: () => {
        const req = {};
        setTimeout(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => {},
            transaction: () => ({
              objectStore: () => ({
                get: k => { const q = {}; setTimeout(() => { q.result = store[k]; q.onsuccess && q.onsuccess(); }, 0); return q; },
                put: (v, k) => { store[k] = v; },
                delete: k => { delete store[k]; },
              }),
              set oncomplete(f) { setTimeout(f, 0); },
              set onerror(f) {}, set onabort(f) {},
            }),
          };
          req.onsuccess && req.onsuccess();
        }, 0);
        return req;
      },
    },
    fetch: async (_url, opt) => {
      const req = JSON.parse(opt.body);
      if (day instanceof Error) throw day;
      return { json: async () => ({ ok: true, result: day, fn: req.fn }) };
    },
    console,
    __store: () => store,
  };
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.__build = build;', ctx);
  return { build: ctx.__build, store: ctx.__store };
}

const SESS = { tid: 'T1', pin: '1234', date: '2026-12-11' };
const o = (id, no, table, seat, name, qty, state, by) => ({ id, no, table, seat, name, qty, state, by: by || '', at: '19:21' });

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  OK  ' + name); }
  else { fail++; console.log('  NG  ' + name + (extra ? '（' + extra + '）' : '')); }
};

(async () => {
  console.log('[通知の文面]');

  // 1件の新しい注文
  let m = load({ sess: SESS }, { orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '受付'), o('OD1', 2, '103', '4', 'からあげ', 2, '受付')] });
  let n = await m.build();
  ok('卓と席が見出しに出る', n.title === '103番テーブル 4番シート', n.title);
  ok('品目と個数が本文に出る', n.body === 'コーラ、からあげ×2', n.body);
  ok('同じ注文は1件にまとまる', !/103.*103/.test(n.title + n.body));
  ok('見た状態を覚える', m.store().seen['OD1#1'] === '受付');

  // 同じ状態でもう一度（取りこぼしの再通知）
  m = load({ sess: SESS, seen: { 'OD1#1': '受付' } }, { orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '受付')] });
  n = await m.build();
  ok('差分が無ければ件数だけ出す', n.body === '未対応の注文が1件あります。', n.body);

  // 2件まとめて
  m = load({ sess: SESS }, { orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '受付'), o('OD2', 1, '205', '2', '弁当', 1, '受付')] });
  n = await m.build();
  ok('2件なら件数の見出し', n.title === '注文が2件', n.title);
  ok('2件とも本文に出る', /103番 4席：コーラ/.test(n.body) && /205番 2席：弁当/.test(n.body), JSON.stringify(n.body));

  // 誰かが「届けに行く」を押した
  m = load({ sess: SESS, seen: { 'OD1#1': '受付' } }, { orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '配達中', '佐藤')] });
  n = await m.build();
  ok('担当者の名前が出る', n.title === '佐藤が届けに行きます', n.title);
  ok('届け先が本文に出る', n.body === '103番テーブル 4番シート　コーラ', n.body);
  ok('新しい注文とは別の tag', n.tag === 'take');

  // 新しい注文と配達中が同時にあるときは、新しい注文を優先する
  m = load({ sess: SESS, seen: { 'OD1#1': '受付' } }, {
    orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '配達中', '佐藤'), o('OD9', 1, '301', '1', 'サンド', 1, '受付')],
  });
  n = await m.build();
  ok('新しい注文を先に出す', n.title === '301番テーブル 1番シート', n.title);
  ok('配達中も覚えている', m.store().seen['OD1#1'] === '配達中');

  // 配り終わった
  m = load({ sess: SESS, seen: { 'OD1#1': '配達中' } }, { orders: [], closed: [Object.assign(o('OD1', 1, '103', '4', 'コーラ', 1, '完了', '佐藤'))] });
  n = await m.build();
  ok('配膳完了と出る', n.title === '配膳完了', n.title);
  ok('届け先と品目が出る', n.body === '103番テーブル 4番シート　コーラ', n.body);
  ok('完了も覚える', m.store().seen['OD1#1'] === '完了');

  // 同じ完了をもう一度拾っても鳴らし直さない
  m = load({ sess: SESS, seen: { 'OD1#1': '完了' } }, { orders: [], closed: [o('OD1', 1, '103', '4', 'コーラ', 1, '完了', '佐藤')] });
  n = await m.build();
  ok('完了は一度だけ', n.title !== '配膳完了', n.title + '／' + n.body);

  // 取消は配膳完了にしない
  m = load({ sess: SESS, seen: { 'OD1#1': '受付' } }, { orders: [], closed: [o('OD1', 1, '103', '4', 'コーラ', 1, '取消', '佐藤')] });
  n = await m.build();
  ok('取消は配膳完了にしない', n.title !== '配膳完了', n.title + '／' + n.body);

  // 新しい注文のほうが優先
  m = load({ sess: SESS, seen: {} }, {
    orders: [o('OD9', 1, '301', '1', 'サンド', 1, '受付')],
    closed: [o('OD1', 1, '103', '4', 'コーラ', 1, '完了', '佐藤')],
  });
  n = await m.build();
  ok('新しい注文が配膳完了より先', n.title === '301番テーブル 1番シート', n.title);

  // 賞味期限の30分前
  const EXPA = { kind: 'exp', key: 'e|2026-12-11|カスカード|17:00|2026-12-11 23:00', store: 'カスカード', at: '23:00', min: 28, names: ['からあげ', 'サンド'] };
  const RECVA = { kind: 'recv', key: 'r|2026-12-11|ごりちゃん|19:00', store: 'ごりちゃん', at: '19:00', min: 25, names: [] };

  m = load({ sess: SESS }, { orders: [], alerts: [EXPA] });
  n = await m.build();
  ok('あと何分かが出る', n.title === 'あと28分で期限切れ', n.title);
  ok('店舗と品目が出る', n.body === 'カスカード 23:00\nからあげ、サンド', JSON.stringify(n.body));
  ok('知らせを覚える', m.store().seen['a:' + EXPA.key] === '1');

  m = load({ sess: SESS, seen: { ['a:' + EXPA.key]: '1' } }, { orders: [], alerts: [EXPA] });
  n = await m.build();
  ok('同じ知らせで鳴らし直さない', n.title !== 'あと28分で期限切れ', n.title + '／' + n.body);

  m = load({ sess: SESS }, { orders: [], alerts: [RECVA] });
  n = await m.build();
  ok('受取の知らせ', n.title === 'あと25分で受取' && n.body === 'ごりちゃん　19:00に受け取る', n.title + '／' + n.body);

  m = load({ sess: SESS }, { orders: [], alerts: [RECVA, EXPA] });
  n = await m.build();
  ok('2件あればほか1件と出る', /ほか1件/.test(n.body), n.body);

  m = load({ sess: SESS }, { orders: [o('OD9', 1, '301', '1', 'サンド', 1, '受付')], alerts: [EXPA] });
  n = await m.build();
  ok('注文のほうが先', n.title === '301番テーブル 1番シート', n.title);
  ok('出さなかった知らせも覚える', m.store().seen['a:' + EXPA.key] === '1');

  // ログインしていない端末
  m = load({}, { orders: [] });
  n = await m.build();
  ok('ログイン前はそっけない文面', n.body === '新しい注文があります。画面を開いてください。', n.body);

  // サーバーに聞けない
  m = load({ sess: SESS }, new Error('圏外'));
  let threw = false;
  try { await m.build(); } catch (e) { threw = true; }
  ok('取得に失敗したら例外（呼び出し側が受け止める）', threw);

  // 取消だけが残っているとき
  m = load({ sess: SESS, seen: { 'OD1#1': '受付' } }, { orders: [o('OD1', 1, '103', '4', 'コーラ', 1, '取消')] });
  n = await m.build();
  ok('未対応が無ければそう言う', n.body === '注文が更新されました。', n.body);

  console.log('');
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
