/**
 * サービスワーカー（軽食 在庫管理）
 *
 * やることは通知だけ。ページのキャッシュはしない。
 * index.html は1ファイルに全部入っていて頻繁に差し替えるので、
 * 古いものを配ると「直したはずの画面が直らない」が起きる。それを避けるためである。
 *
 * プッシュ自体は本文を持たない（payload なし）。本文を付けるには受信者ごとの鍵で
 * 暗号化する必要があり、サーバー（GAS）にその機能がないためである。
 * そこで、プッシュが届いたら**この中からサーバーに聞きに行って**、
 * 卓・席・品目を自分で作る。前回見た状態との差分で「新しい注文」と「誰かが向かった」を見分ける。
 *
 * 画面（index.html）が保存庫に置いた { tid, pin, date } を使う。ログインしていなければ
 * 聞きに行けないので、そのときは「新しい注文があります」とだけ出す。
 */
const API_URL = 'https://script.google.com/macros/s/AKfycbyNSToSwLpP5j7c7tKeodstH8HOKnoYVNU1yrSahRfq0ZXxj8ZIL89zffPjkaPmm7oO/exec';
const TITLE = '軽食 在庫管理';
const DB = 'keishoku', STORE = 'kv';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

/* --- 保存庫。画面とサービスワーカーで同じものを読み書きする --- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  const db = await idb();
  return new Promise(res => {
    const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(k);
    q.onsuccess = () => res(q.result);
    q.onerror = () => res(undefined);
  });
}
async function idbSet(k, v) {
  const db = await idb();
  return new Promise(res => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(v, k);
    t.oncomplete = t.onerror = t.onabort = () => res();
  });
}

async function api(fn, args) {
  const r = await fetch(API_URL, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ fn: fn, args: args }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || '取得できません');
  return j.result;
}

/** 「コーラ×2、からあげ」 */
function itemText(lines) {
  return lines.map(o => o.name + (o.qty > 1 ? '×' + o.qty : '')).join('、');
}

/** 届いた通知の中身を作る。聞きに行けなければ、そっけない文面に落とす */
async function build() {
  const out = { title: TITLE, body: '新しい注文があります。画面を開いてください。', tag: 'keishoku' };
  const s = await idbGet('sess');
  if (!s || !s.tid || !s.pin || !s.date) return out;

  const d = await api('getDayState', [s.tid, s.pin, s.date]);
  const orders = d.orders || [];
  // 完了・取消になった明細は orders から消えるので、消えただけでは見分けがつかない。
  // サーバーが直前に終わったぶんだけ closed で返してくれる
  const closed = d.closed || [];
  const alerts = d.alerts || [];   // 30分前の知らせ（賞味期限・受取）
  const seen = (await idbGet('seen')) || {};
  const next = {};
  const fresh = [], taken = [], done = [];
  orders.forEach(o => {
    const k = o.id + '#' + o.no;
    next[k] = o.state;
    if (o.state === '受付' && seen[k] !== '受付') fresh.push(o);
    else if (o.state === '配達中' && seen[k] !== '配達中') taken.push(o);
  });
  closed.forEach(o => {
    const k = o.id + '#' + o.no;
    next[k] = o.state;
    if (o.state === '完了' && seen[k] !== '完了') done.push(o);
  });
  // 知らせはいま出ているものを全部覚える。覚え直さないと、次の通知でまた鳴る
  const newAlerts = [];
  alerts.forEach(a => {
    const k = 'a:' + a.key;
    next[k] = '1';
    if (seen[k] !== '1') newAlerts.push(a);
  });
  await idbSet('seen', next);

  if (fresh.length) {
    // 同じ注文IDは1件にまとめる。1品目1行で届くため
    const ids = [];
    fresh.forEach(o => { let g = ids.find(x => x.id === o.id); if (!g) ids.push(g = { id: o.id, table: o.table, seat: o.seat, lines: [] }); g.lines.push(o); });
    if (ids.length === 1) {
      out.title = ids[0].table + '番テーブル ' + ids[0].seat + '番シート';
      out.body = itemText(ids[0].lines);
    } else {
      out.title = '注文が' + ids.length + '件';
      out.body = ids.map(g => g.table + '番 ' + g.seat + '席：' + itemText(g.lines)).join('\n');
    }
    out.tag = 'ord';
    return out;
  }
  if (taken.length) {
    // 「届けに行く」を押した人を全員に知らせる。二重に走らないようにするため
    const o = taken[0];
    const tb = [];
    taken.forEach(x => { if (tb.indexOf(x.table) < 0) tb.push(x.table); });
    out.title = (o.by || '担当者') + 'が届けに行きます';
    out.body = tb.length > 1
      ? tb.map(t => t + '番テーブル').join('、')
      : o.table + '番テーブル ' + o.seat + '番シート　' + itemText(taken);
    out.tag = 'take';
    return out;
  }
  if (done.length) {
    // 配り終わったことを全員に知らせる
    const o = done[0];
    const tb = [];
    done.forEach(x => { if (tb.indexOf(x.table) < 0) tb.push(x.table); });
    out.title = '配膳完了';
    out.body = tb.length > 1
      ? tb.map(t => t + '番テーブル').join('、')
      : o.table + '番テーブル ' + o.seat + '番シート　' + itemText(done);
    out.tag = 'done';
    return out;
  }
  if (newAlerts.length) {
    // 賞味期限と受取の30分前。注文より急がないので、注文の知らせのあとに見る
    const a = newAlerts[0];
    out.title = 'あと' + a.min + '分で' + (a.kind === 'exp' ? '期限切れ' : '受取');
    out.body = a.kind === 'exp'
      ? a.store + ' ' + a.at + '\n' + a.names.join('、')
      : a.store + '　' + a.at + 'に受け取る';
    if (newAlerts.length > 1) out.body += '\nほか' + (newAlerts.length - 1) + '件';
    out.tag = a.kind === 'exp' ? 'exp' : 'recv';
    return out;
  }
  // 差分が無いとき（ほかの端末が先に取得したなど）も、通知は必ず出す決まりになっている
  const open = orders.filter(o => o.state === '受付').length;
  out.body = open ? '未対応の注文が' + open + '件あります。' : '注文が更新されました。';
  return out;
}

self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let n;
    try { n = await build(); } catch (err) { n = { title: TITLE, body: '新しい注文があります。画面を開いてください。', tag: 'keishoku' }; }
    return self.registration.showNotification(n.title, {
      body: n.body,
      icon: '../assets/icon-192.png',
      badge: '../assets/icon-192.png',
      tag: n.tag,
      renotify: true,              // 同じ tag でももう一度鳴らす
      vibrate: [200, 100, 200],
      requireInteraction: true,    // 触るまで消さない（対応漏れを防ぐ）
      data: { url: './index.html?tab=order' },
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './index.html?tab=order';
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // すでに開いているタブがあれば、注文タブに切り替えてから前に出す
    for (const c of list) {
      if (c.url.indexOf(self.registration.scope) === 0) {
        c.postMessage({ type: 'open-order' });
        if ('focus' in c) return c.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
  })());
});
