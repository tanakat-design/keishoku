/**
 * Web プッシュの署名（VAPID / ES256）を GAS を動かさずに確かめる。
 *   node gas/test-push.js gas/Code.gs
 *
 * Code.gs の P-256 は BigInt で自前に書いてあるので、Node の crypto で
 * 「本当に検証を通る署名か」を突き合わせる。ここが通らないと、本番では
 * プッシュサービスに 401 で弾かれるだけで、原因が分からない。
 */
const fs = require('fs');
const crypto = require('crypto');

const src = fs.readFileSync(process.argv[2] || 'gas/Code.gs', 'utf8');

/* --- GAS のグローバルを最小限だけ作る --- */
const b64url = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const props = {};
const Utilities = {
  DigestAlgorithm: { SHA_256: 'SHA_256' },
  computeDigest: (_alg, bytes) => Array.from(crypto.createHash('sha256').update(Buffer.from(bytes.map(b => b & 255))).digest()).map(x => x > 127 ? x - 256 : x),
  base64EncodeWebSafe: b => b64url(Buffer.from(b.map(x => x & 255))),
  base64DecodeWebSafe: s => Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
  newBlob: s => ({ getBytes: () => Array.from(Buffer.from(s, 'utf8')).map(x => x > 127 ? x - 256 : x) }),
  getUuid: () => crypto.randomUUID(),
  formatDate: () => '2026-12-11',
};
const PropertiesService = {
  getScriptProperties: () => ({
    getProperty: k => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = v; },
  }),
};
const SpreadsheetApp = { getUi: () => ({ alert: () => {} }) };
const UrlFetchApp = { fetchAll: () => [] };
const sandbox = { Utilities, PropertiesService, SpreadsheetApp, UrlFetchApp, console, Date, Math, BigInt, JSON, String, Number, Object, Array, RegExp, Error };

const names = ['p256Sign_', 'vapidKeys_', 'getPushKey', 'vapidAuth_', 'ecMul_', 'ecAff_', 'EC', 'b2n_', 'n2b_', 'b64u_', 'unb64u_', 'str2b_', 'sha256_', 'str_'];
const fn = new Function(...Object.keys(sandbox), src + '\nreturn {' + names.map(n => n + ':' + n).join(',') + '};');
const X = fn(...Object.values(sandbox));

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  OK  ' + name); }
  else { fail++; console.log('  NG  ' + name + (extra ? '（' + extra + '）' : '')); }
};
const toBuf = b => Buffer.from(b.map(x => x & 255));

console.log('[VAPIDの鍵]');
const keys = X.vapidKeys_();
const pub = toBuf(X.unb64u_(keys.pub));
ok('公開鍵は65バイトの非圧縮形式', pub.length === 65 && pub[0] === 4, 'len=' + pub.length);
ok('秘密鍵は32バイト', toBuf(X.unb64u_(keys.d)).length === 32);
ok('2回目は同じ鍵を返す', X.vapidKeys_().pub === keys.pub);
ok('getPushKey が公開鍵を返す', X.getPushKey() === keys.pub);

// 秘密鍵から公開鍵が導けるか（d*G が公開鍵と一致するか）
const d = X.b2n_(X.unb64u_(keys.d));
const Q = X.ecAff_(X.ecMul_(d, [X.EC.gx, X.EC.gy, 1n]));
const derived = toBuf([4].concat(X.n2b_(Q[0], 32)).concat(X.n2b_(Q[1], 32)));
ok('公開鍵は秘密鍵と対になっている', derived.equals(pub));

console.log('');
console.log('[署名]');
// Node の crypto に渡すため、生の公開鍵を SPKI に包む
const SPKI_HEAD = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');
const keyObj = crypto.createPublicKey({ key: Buffer.concat([SPKI_HEAD, pub]), format: 'der', type: 'spki' });
const verify = (msg, sig) => {
  const r = Buffer.from(sig.slice(0, 32).map(x => x & 255)), s = Buffer.from(sig.slice(32).map(x => x & 255));
  return crypto.verify('sha256', Buffer.from(msg, 'utf8'), { key: keyObj, dsaEncoding: 'ieee-p1363' }, Buffer.concat([r, s]));
};
for (const msg of ['test', '', 'eyJ0eXAiOiJKV1QifQ.eyJhdWQiOiJodHRwczovL2ZjbS5nb29nbGVhcGlzLmNvbSJ9', 'あいうえお'.repeat(20)]) {
  const sig = X.p256Sign_(X.str2b_(msg), d);
  ok('検証を通る：' + (msg.slice(0, 24) || '（空）'), sig.length === 64 && verify(msg, sig));
}
// 毎回違う k を使っているか（同じなら秘密鍵が漏れる）
const a1 = X.p256Sign_(X.str2b_('x'), d), a2 = X.p256Sign_(X.str2b_('x'), d);
ok('同じ本文でも署名は毎回変わる', JSON.stringify(a1) !== JSON.stringify(a2));
// 本文を変えたら検証に落ちる
ok('別の本文では検証に落ちる', !verify('y', X.p256Sign_(X.str2b_('x'), d)));

console.log('');
console.log('[Authorization ヘッダー]');
const cache = {};
const auth = X.vapidAuth_('https://fcm.googleapis.com', keys, cache);
ok('vapid 形式', /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(auth), auth.slice(0, 40));
const [h, b, sg] = auth.slice('vapid t='.length).split(', k=')[0].split('.');
const head = JSON.parse(Buffer.from(h, 'base64url').toString());
const body = JSON.parse(Buffer.from(b, 'base64url').toString());
ok('alg は ES256', head.alg === 'ES256' && head.typ === 'JWT');
ok('aud は送り先のオリジン', body.aud === 'https://fcm.googleapis.com', body.aud);
ok('exp は未来で24時間以内', body.exp > Date.now() / 1000 && body.exp < Date.now() / 1000 + 86400);
ok('sub がある', typeof body.sub === 'string' && /^(mailto:|https:)/.test(body.sub), body.sub);
ok('JWT の署名が検証を通る', verify(h + '.' + b, X.unb64u_(sg)));
ok('k は公開鍵', auth.split(', k=')[1] === keys.pub);
ok('同じ送り先なら作り直さない', X.vapidAuth_('https://fcm.googleapis.com', keys, cache) === auth);
ok('送り先が違えば別のヘッダー', X.vapidAuth_('https://web.push.apple.com', keys, cache) !== auth);

console.log('');
console.log('合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
