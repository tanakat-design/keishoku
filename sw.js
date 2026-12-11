/**
 * サービスワーカー（軽食 在庫管理）
 *
 * やることは通知だけ。ページのキャッシュはしない。
 * index.html は1ファイルに全部入っていて頻繁に差し替えるので、
 * 古いものを配ると「直したはずの画面が直らない」が起きる。それを避けるためである。
 *
 * プッシュは本文を持たない（payload なし）。本文を付けるには鍵での暗号化が要り、
 * サーバー（GAS）にその機能がないため。何が届いたかは、開いた画面で見てもらう。
 */
const TITLE = '軽食 在庫管理';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let body = '新しい注文があります。画面を開いてください。';
  let tag = 'keishoku';
  // 将来、本文つきで送れるようになったときのため。いまは data が空で届く
  if (e.data) {
    try {
      const d = e.data.json();
      if (d && d.body) body = String(d.body);
      if (d && d.tag) tag = String(d.tag);
    } catch (err) {
      const t = e.data.text();
      if (t) body = t;
    }
  }
  e.waitUntil(self.registration.showNotification(TITLE, {
    body: body,
    icon: 'assets/icon-192.png',
    badge: 'assets/icon-192.png',
    tag: tag,
    renotify: true,              // 同じ tag でももう一度鳴らす
    vibrate: [200, 100, 200],
    requireInteraction: true,    // 触るまで消さない（対応漏れを防ぐ）
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // すでに開いているタブがあればそれを前に出す。無ければ開く
    for (const c of list) {
      if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) return c.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow('./index.html');
  })());
});
