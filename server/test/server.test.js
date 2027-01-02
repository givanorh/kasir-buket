import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer, uaInfo, usernameFrom, rolesOf } from '../src/index.js';

let srv, store, base, dir;
const json = async (method, p, body, token) => {
  const r = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-'));
  ({ server: srv, store } = createServer({ dataDir: dir, staticDir: path.join(dir, 'none'), noBackup: true }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => {
  smtp?.close();
  srv.closeAllConnections?.();
  srv.close();
  store.db.close(); // Windows tidak bisa menghapus berkas yang masih terbuka
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* folder sementara, boleh tertinggal */ }
});

let owner, kasir, perangkai;

test('setup awal hanya sekali', async () => {
  assert.equal((await json('GET', '/api/health')).body.needsSetup, true);
  const r = await json('POST', '/api/setup', { storeName: 'Buket Uji', ownerName: 'Vano', username: 'Vano', password: 'rahasia1' });
  assert.equal(r.status, 200);
  assert.equal((await json('POST', '/api/setup', { storeName: 'X', ownerName: 'Y', username: 'z', password: 'rahasia1' })).status, 409);
  assert.equal((await json('GET', '/api/health')).body.needsSetup, false);
});

test('login, kode perangkat bermakna & unik, dan sandi salah ditolak', async () => {
  assert.equal((await json('POST', '/api/auth/login', { username: 'vano', password: 'salah' })).status, 401);
  const a = await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-kasir-1', deviceKind: 'K', deviceFn: 'K' });
  assert.equal(a.status, 200);
  owner = a.body.token;
  assert.equal(a.body.device.code, 'KK');
  assert.equal(a.body.device.name, 'Komputer Kasir');
  const b = await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-kasir-1' });
  assert.equal(b.body.device.code, 'KK', 'perangkat sama mempertahankan kodenya');
  const old = await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-lama-1', deviceName: 'Tablet Kasir' });
  assert.equal(old.body.device.code, 'TK', 'aplikasi versi lama: jenis ditebak dari nama perangkat');
  const twin = await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-kasir-3', deviceKind: 'K', deviceFn: 'K' });
  assert.equal(twin.body.device.code, 'KK2', 'komputer kasir kedua mendapat KK2');
});

test('ubah jenis/fungsi perangkat: kode baru, kode lama tidak diberikan ke perangkat lain', async () => {
  const t = (await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-kasir-3', deviceKind: 'K', deviceFn: 'K' })).body.token;
  assert.equal((await json('POST', '/api/devices/code', { kind: 'X', fn: 'K' }, t)).status, 400);
  const r = await json('POST', '/api/devices/code', { kind: 'T', fn: 'K' }, t);
  assert.equal(r.status, 200);
  assert.equal(r.body.device.code, 'TK2', 'TK sudah dipakai tablet lain');
  const n = await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-kasir-4', deviceKind: 'K', deviceFn: 'K' });
  assert.equal(n.body.device.code, 'KK3', 'KK2 dicadangkan untuk perangkat yang dulu memakainya');
  const back = await json('POST', '/api/devices/code', { kind: 'K', fn: 'K' }, t);
  assert.equal(back.body.device.code, 'KK2', 'perangkat boleh kembali ke kode lamanya sendiri');
});

test('owner membuat staf; staf tersalin ke koleksi staff', async () => {
  assert.equal((await json('POST', '/api/users', { name: 'Kasir 1', username: 'kasir1', password: 'kasir123', role: 'kasir' }, owner)).status, 200);
  assert.equal((await json('POST', '/api/users', { name: 'Perangkai 1', username: 'rangkai1', password: 'rangkai1', role: 'perangkai' }, owner)).status, 200);
  kasir = (await json('POST', '/api/auth/login', { username: 'kasir1', password: 'kasir123', deviceId: 'dev-kasir-2' })).body.token;
  const p = await json('POST', '/api/auth/login', { username: 'rangkai1', password: 'rangkai1', deviceId: 'dev-produksi', deviceKind: 'H', deviceFn: 'R' });
  perangkai = p.body.token;
  assert.equal(p.body.device.code, 'HR');
  assert.equal((await json('POST', '/api/users', { name: 'X', username: 'xx1', password: 'xxxxxx' }, kasir)).status, 403);
  const pull = await json('GET', '/api/sync/pull?since=0', null, kasir);
  assert.equal(pull.body.changes.filter((c) => c.c === 'staff').length, 3);
});

test('pull per koleksi (v1.24.1): hanya koleksi yang diminta, izin baca tetap berlaku', async () => {
  const r = (await json('GET', '/api/sync/pull?since=0&c=outlets,staff,costs,..%2Fx', null, kasir)).body;
  assert.deepEqual([...new Set(r.changes.map((x) => x.c))].sort(), ['outlets', 'staff']);
  assert.deepEqual(r.only, ['outlets', 'staff', 'costs']);
  assert.equal(r.more, false);
  const all = (await json('GET', '/api/sync/pull?since=0', null, kasir)).body;
  assert.equal(all.only, undefined);
  assert.ok(all.changes.some((x) => x.c === 'settings'));
});

test('push/pull: merge per kolom, nomor urut naik, izin per peran', async () => {
  const head0 = (await json('GET', '/api/sync/pull?since=0&limit=1', null, owner)).body.head;
  let r = await json('POST', '/api/sync/push', { changes: [{ c: 'products', id: 'p-001', patch: { name: 'Buket Mawar', price: 150000 } }] }, kasir);
  assert.match(r.body.results[0].error, /izin/);
  r = await json('POST', '/api/sync/push', { changes: [{ c: 'products', id: 'p-001', patch: { name: 'Buket Mawar', price: 150000, cost: 90000 } }] }, owner);
  assert.ok(r.body.results[0].seq > head0);
  r = await json('POST', '/api/sync/push', {
    changes: [{ c: 'orders', id: 'o-001', patch: { no: '251115-A001', total: 150000, production_status: 'antri', notes: 'pita merah', florist: 'Perangkai 1' } }],
  }, kasir);
  assert.ok(r.body.results[0].seq);
  // perangkai hanya boleh mengubah kolom produksi; kolom lain dibuang
  r = await json('POST', '/api/sync/push', { changes: [{ c: 'orders', id: 'o-001', patch: { production_status: 'dirangkai', total: 1 } }] }, perangkai);
  assert.ok(r.body.results[0].seq);
  r = await json('POST', '/api/sync/push', { changes: [{ c: 'orders', id: 'o-baru', patch: { total: 5 } }] }, perangkai);
  assert.match(r.body.results[0].error, /izin/);
  const pull = await json('GET', `/api/sync/pull?since=${head0}`, null, kasir);
  const o = pull.body.changes.filter((c) => c.id === 'o-001').pop().data;
  assert.equal(o.production_status, 'dirangkai');
  assert.equal(o.total, 150000);
  assert.equal(o.notes, 'pita merah');
  const seqs = pull.body.changes.map((c) => c.seq);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
});

test('Riwayat: hanya owner bisa menyembunyikan dan memulihkan, tanpa mengubah penjualan', async () => {
  const change = async (user, value) => (await json('POST', '/api/sync/push', {changes:[
    {c:'orders',id:'o-001',patch:{ history_hidden:value }}
  ]}, user)).body.results[0];
  for (const hidden of [true, false]) {
    for (const user of [kasir, perangkai]) assert.match((await change(user,hidden)).error, /owner/);
    const {seq} = await change(owner,hidden);
    assert.ok(seq);
    const updates = (await json('GET', '/api/sync/pull?since='+(seq-1), null, kasir)).body.changes;
    const order = updates.find(r=>r.id==='o-001').data;
    assert.equal(order.history_hidden, hidden);
    assert.equal(order.total, 150000);
    assert.equal(order.production_status, 'dirangkai');
    assert.ok(!order.void);
    assert.ok(!updates.some(r=>r.c==='payments'||r.c==='stock_moves'));
  }
});

test('SSE memberi tahu perubahan baru', async () => {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/events?token=${encodeURIComponent(kasir)}`, { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = dec.decode((await reader.read()).value);
  assert.match(buf, /event: seq/);
  await json('POST', '/api/sync/push', { changes: [{ c: 'customers', id: 'cust-1', patch: { name: 'Bu Rina', phone: '0812' } }] }, kasir);
  buf = dec.decode((await reader.read()).value);
  assert.match(buf, /"seq":\d+/);
  ac.abort();
});

test('token palsu ditolak', async () => {
  assert.equal((await json('GET', '/api/sync/pull', null, owner.slice(0, -2) + 'xx')).status, 401);
});

// ---------- reset kata sandi lewat email (SMTP palsu di localhost) ----------
import net from 'node:net';
const mails = [];
let smtp, smtpPort;
function startFakeSmtp() {
  return new Promise((resolve) => {
    smtp = net.createServer((sock) => {
      let data = false, buf = '', msg = '', auth = [];
      const w = (s) => sock.write(s + '\r\n');
      w('220 fake ESMTP');
      sock.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\r\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (data) {
            if (line === '.') { data = false; mails.push({ raw: msg, auth }); w('250 OK queued'); } else msg += line + '\n';
            continue;
          }
          if (/^EHLO/.test(line)) { sock.write('250-fake\r\n250 AUTH LOGIN\r\n'); }
          else if (line === 'AUTH LOGIN') w('334 VXNlcm5hbWU6');
          else if (auth.length < 2 && /^[A-Za-z0-9+/=]+$/.test(line) && !/^(MAIL|RCPT|DATA|QUIT)/.test(line)) { auth.push(Buffer.from(line, 'base64').toString()); w(auth.length === 1 ? '334 UGFzc3dvcmQ6' : (auth[1] === 'apppass' ? '235 ok' : '535 bad')); }
          else if (/^MAIL FROM/.test(line) || /^RCPT TO/.test(line)) w('250 OK');
          else if (line === 'DATA') { data = true; msg = ''; w('354 go'); }
          else if (line === 'QUIT') { w('221 bye'); sock.end(); }
        }
      });
    }).listen(0, '127.0.0.1', () => { smtpPort = smtp.address().port; resolve(); });
  });
}
const lastCode = () => {
  const raw = mails[mails.length - 1].raw;
  const body = Buffer.from(raw.split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString();
  return body.match(/\b(\d{6})\b/)[1];
};

test('health & login membawa instanceId yang konsisten', async () => {
  const h = (await json('GET', '/api/health')).body;
  assert.match(h.instanceId, /^[0-9a-f]{16}$/);
  const l = await json('POST', '/api/auth/login', { username: 'kasir1', password: 'kasir123', deviceId: 'dev-kasir-2' });
  assert.equal(l.body.instanceId, h.instanceId);
});

test('lupa sandi: belum diatur → 503; konfigurasi email khusus owner', async () => {
  assert.equal((await json('POST', '/api/auth/forgot', { username: 'vano' })).status, 503);
  assert.equal((await json('GET', '/api/email-config', null, kasir)).status, 403);
  await startFakeSmtp();
  const r = await json('POST', '/api/email-config', { host: '127.0.0.1', port: smtpPort, user: 'toko@gmail.com', pass: 'app pass', from: 'toko@gmail.com', fromName: 'Buket Uji' }, owner);
  assert.equal(r.status, 200);
  assert.equal(r.body.configured, true);
  assert.equal(r.body.hasPassword, true);
  assert.equal(r.body.pass, undefined, 'kata sandi SMTP tidak pernah dikirim balik');
  assert.equal((await json('PATCH', `/api/users/${(await json('GET', '/api/users', null, owner)).body.users.find((u) => u.username === 'vano').id}`, { email: 'Vano@Example.com' }, owner)).status, 200);
  const t = await json('POST', '/api/email-config/test', {}, owner);
  assert.equal(t.status, 200);
  assert.equal(t.body.to, 'vano@example.com');
  assert.deepEqual(mails[0].auth, ['toko@gmail.com', 'apppass'], 'spasi app password Gmail dibuang');
});

test('lupa sandi: kode 6 digit via email, salah ditolak, benar mengganti sandi sekali pakai', async () => {
  const unknown = await json('POST', '/api/auth/forgot', { username: 'tidakada' });
  assert.equal(unknown.status, 200, 'respons generik untuk akun tak dikenal');
  assert.equal(unknown.body.to, undefined);
  const before = mails.length;
  const f = await json('POST', '/api/auth/forgot', { username: 'vano' });
  assert.equal(f.status, 200);
  assert.equal(f.body.to, 'va***@example.com');
  assert.equal(mails.length, before + 1);
  assert.match(mails.at(-1).raw, /Subject: =\?UTF-8\?B\?|Subject: Kode reset/);
  const code = lastCode();
  const wrong = String((Number(code) + 1) % 1000000).padStart(6, '0');
  assert.equal((await json('POST', '/api/auth/reset', { username: 'vano', code: wrong, password: 'sandiBaru1' })).status, 400);
  assert.equal((await json('POST', '/api/auth/reset', { username: 'vano', code, password: '123' })).status, 400, 'sandi terlalu pendek');
  const ok = await json('POST', '/api/auth/reset', { username: 'vano', code, password: 'sandiBaru1' });
  assert.equal(ok.status, 200);
  assert.equal((await json('POST', '/api/auth/reset', { username: 'vano', code, password: 'lainlagi1' })).status, 400, 'kode tidak bisa dipakai ulang');
  assert.equal((await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1' })).status, 401);
  assert.equal((await json('POST', '/api/auth/login', { username: 'vano', password: 'sandiBaru1', deviceId: 'dev-kasir-1' })).status, 200);
  // lewat email juga bisa
  assert.equal((await json('POST', '/api/auth/forgot', { username: 'vano@example.com' })).body.to, 'va***@example.com');
  smtp.close();
});

test('owner bisa melihat sandi yang diatur owner; sandi pilihan pengguna sendiri tidak tersimpan', async () => {
  const users = (await json('GET', '/api/users', null, owner)).body.users;
  const k1 = users.find((u) => u.username === 'kasir1');
  const me = users.find((u) => u.username === 'vano');
  assert.equal(k1.can_view, true);
  assert.equal((await json('GET', `/api/users/${k1.id}/password`, null, owner)).body.password, 'kasir123');
  assert.equal((await json('GET', `/api/users/${k1.id}/password`, null, kasir)).status, 403, 'selain owner ditolak');
  await json('PATCH', `/api/users/${k1.id}`, { password: 'kasirBaru9' }, owner);
  assert.equal((await json('GET', `/api/users/${k1.id}/password`, null, owner)).body.password, 'kasirBaru9', 'sandi baru dari tombol Sandi');
  // vano mengganti sandinya sendiri lewat "Lupa kata sandi?" (uji sebelumnya): salinan dihapus
  assert.equal(me.can_view, false);
  const r = await json('GET', `/api/users/${me.id}/password`, null, owner);
  assert.equal(r.status, 404);
  assert.match(r.body.error, /dipilih sendiri/);
  const raw = store.db.prepare('SELECT pw_view FROM users WHERE id = ?').get(k1.id).pw_view;
  assert.ok(raw.startsWith('gcm$') && !raw.includes('kasirBaru9'), 'tersimpan terenkripsi, bukan teks biasa');
});

test('gaji & biaya (koleksi costs): hanya owner yang menulis dan menarik; kursor pull tetap maju', async () => {
  const head0 = (await json('GET', '/api/sync/pull?since=0&limit=2000', null, owner)).body.head;
  const p = await json('POST', '/api/sync/push', { changes: [{ c: 'costs', id: 'cost-iin', patch: { kind: 'pegawai', name: 'Iin', salary: 1400000 } }] }, owner);
  assert.ok(p.body.results[0].seq > head0);
  const k = await json('POST', '/api/sync/push', { changes: [{ c: 'costs', id: 'cost-x', patch: { kind: 'pegawai', name: 'X', salary: 1 } }] }, kasir);
  assert.ok(k.body.results[0].error, 'Admin tidak boleh menulis gaji');
  const ko = await json('GET', `/api/sync/pull?since=${head0}`, null, kasir);
  assert.equal(ko.body.changes.filter((c) => c.c === 'costs').length, 0, 'Admin tidak menerima data gaji');
  assert.equal(ko.body.cursor, p.body.results[0].seq, 'kursor Admin tetap melewati baris gaji');
  const ow = await json('GET', `/api/sync/pull?since=${head0}`, null, owner);
  assert.equal(ow.body.changes.find((c) => c.c === 'costs').data.salary, 1400000);
});

test('Reset Password: App Password Gmail wajib 16 huruf; Tes Email memakai isian formulir; tanpa email owner dikirim ke Akun GMAIL Toko', async () => {
  const bad = await json('POST', '/api/email-config', { host: 'smtp.gmail.com', port: 465, user: 'toko@gmail.com', pass: 'sandiBiasa123', from: 'toko@gmail.com' }, owner);
  assert.equal(bad.status, 400, 'sandi Gmail biasa ditolak sebelum disimpan');
  assert.match(bad.body.error, /16 huruf \(yang terisi 10 huruf\)/);
  assert.equal((await json('GET', '/api/email-config', null, owner)).body.passLen, 7, 'pengaturan lama tetap utuh');
  const vano = (await json('GET', '/api/users', null, owner)).body.users.find((u) => u.username === 'vano');
  await json('PATCH', `/api/users/${vano.id}`, { email: '' }, owner); // owner belum punya email
  await startFakeSmtp();
  const salah = await json('POST', '/api/email-config/test', { host: '127.0.0.1', port: smtpPort, user: 'toko@gmail.com', pass: 'salah' }, owner);
  assert.equal(salah.status, 502, 'isian formulir yang salah ikut diuji walau belum disimpan');
  const ok = await json('POST', '/api/email-config/test', { host: '127.0.0.1', port: smtpPort, user: 'toko@gmail.com', pass: 'app pass' }, owner);
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.to, ok.body.via], ['toko@gmail.com', 'toko'], 'tujuan cadangan = Akun GMAIL Toko');
  const manual = await json('POST', '/api/email-config/test', { to: 'Givanorh@Gmail.com', host: '127.0.0.1', port: smtpPort, user: 'toko@gmail.com', pass: 'app pass' }, owner);
  assert.deepEqual([manual.body.to, manual.body.via], ['givanorh@gmail.com', 'manual']);
  smtp.close();
});

test('CORS: preflight mengizinkan header ngrok-skip-browser-warning; galat API selalu JSON', async () => {
  const r = await fetch(base + '/api/sync/pull', { method: 'OPTIONS', headers: { Origin: 'https://contoh.app', 'Access-Control-Request-Headers': 'authorization, content-type, ngrok-skip-browser-warning' } });
  assert.equal(r.status, 204);
  assert.match(r.headers.get('access-control-allow-headers'), /ngrok-skip-browser-warning/);
  const g = await fetch(base + '/api/tidak-ada', { headers: { Authorization: `Bearer ${owner}`, 'ngrok-skip-browser-warning': '1' } });
  assert.equal(g.status, 404);
  assert.ok((await g.json()).error, 'rute API tak dikenal tetap menjawab JSON {error}, bukan halaman HTML');
});

const UA_HP = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const loginUa = async (body, ua) => {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': ua }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('v1.8 ringkasan User-Agent untuk daftar perangkat', () => {
  assert.equal(uaInfo(UA_PC), 'Chrome · Windows');
  assert.equal(uaInfo(UA_HP), 'Chrome · Android SM-A546E');
  assert.equal(uaInfo('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'), 'Chrome · Android');
  assert.equal(uaInfo('Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230805.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36'), 'Aplikasi Android · Pixel 7');
  assert.equal(uaInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), 'Safari · iPhone');
  assert.equal(uaInfo(UA_PC + ' Edg/130.0.0.0'), 'Edge · Windows');
  assert.equal(uaInfo(''), '');
});

test('v1.8 login tanpa pilihan perangkat: jenis dikenali otomatis, fungsi mengikuti peran akun', async () => {
  // HP perangkai: jenis dari User-Agent (H), fungsi dari peran perangkai (R). HR sudah dipakai dev-produksi → HR2.
  const hp = await loginUa({ username: 'rangkai1', password: 'rangkai1', deviceId: 'dev-auto-hp' }, UA_HP);
  assert.equal(hp.status, 200);
  assert.equal(hp.body.device.code, 'HR2');
  assert.equal(hp.body.device.name, 'HP Ruang Rangkai');
  // hasil deteksi klien (layar sentuh besar = tablet) didahulukan dari User-Agent; fungsi dari peran kasir (K)
  const tab = await loginUa({ username: 'kasir1', password: 'kasirBaru9', deviceId: 'dev-auto-tab', deviceKind: 'T' }, UA_PC);
  assert.match(tab.body.device.code, /^TK\d+$/);
  // owner di komputer: KO (Komputer Owner)
  const pc = await loginUa({ username: 'vano', password: 'sandiBaru1', deviceId: 'dev-auto-pc' }, UA_PC);
  assert.equal(pc.body.device.code, 'KO');
  // perangkat yang sudah terdaftar: pilihan dari klien versi lama tidak lagi mengubah kode
  const again = await loginUa({ username: 'kasir1', password: 'kasirBaru9', deviceId: 'dev-auto-hp', deviceKind: 'K', deviceFn: 'K' }, UA_HP);
  assert.equal(again.body.device.code, 'HR2', 'kategori hanya diubah owner');
});

test('v1.8 owner mengelola perangkat: daftar + riwayat login, ganti nama & kategori; perangkat menerima kode barunya lewat sinkron', async () => {
  // selain owner ditolak (juga endpoint lama)
  assert.equal((await json('PATCH', '/api/devices/dev-auto-hp', { name: 'X' }, kasir)).status, 403);
  assert.equal((await json('POST', '/api/devices/code', { kind: 'T', fn: 'K' }, kasir)).status, 403);
  assert.equal((await json('GET', '/api/devices', null, perangkai)).status, 403);

  const list = await json('GET', '/api/devices', null, owner);
  assert.equal(list.status, 200);
  const hp = list.body.devices.find((d) => d.id === 'dev-auto-hp');
  assert.equal(hp.ua, 'Chrome · Android SM-A546E');
  assert.equal(hp.logins, 2);
  assert.equal(hp.user_name, 'Kasir 1', 'pengguna terakhir yang masuk');
  assert.equal(list.body.devices.filter((d) => d.current).length, 1);
  assert.equal(list.body.devices.find((d) => d.current).id, 'dev-kasir-1');
  const log = list.body.logins.filter((l) => l.device_id === 'dev-auto-hp');
  assert.deepEqual(log.map((l) => l.user_name), ['Kasir 1', 'Perangkai 1'], 'riwayat login terbaru di atas');

  // ganti nama saja: kode tetap
  const ren = await json('PATCH', '/api/devices/dev-auto-hp', { name: '  HP Nazra <b> ' }, owner);
  assert.equal(ren.body.device.name, 'HP Nazra b');
  assert.equal(ren.body.device.code, 'HR2');
  // ganti kategori: kode baru, nama buatan owner dipertahankan, kode lama tetap dicadangkan
  const cat = await json('PATCH', '/api/devices/dev-auto-hp', { kind: 'T', fn: 'R' }, owner);
  assert.equal(cat.body.device.code, 'TR');
  assert.equal(cat.body.device.name, 'HP Nazra b');
  assert.equal((await json('PATCH', '/api/devices/dev-auto-hp', { kind: 'Z' }, owner)).status, 400);
  assert.equal((await json('PATCH', '/api/devices/tidak-ada', { name: 'X' }, owner)).status, 404);
  // nama dikosongkan: kembali ke nama bawaan kategori
  const auto = await json('PATCH', '/api/devices/dev-auto-hp', { name: '' }, owner);
  assert.equal(auto.body.device.name, 'Tablet Ruang Rangkai');
  // perangkat lain tidak bisa mengambil kode yang pernah dipakai dev-auto-hp
  const other = await loginUa({ username: 'rangkai1', password: 'rangkai1', deviceId: 'dev-auto-hp2' }, UA_HP);
  assert.equal(other.body.device.code, 'HR3', 'HR2 tetap dicadangkan');
  // perangkat menerima kode & nama barunya lewat koleksi devices saat sinkron
  const pull = await json('GET', '/api/sync/pull?since=0', null, perangkai);
  const rec = pull.body.changes.find((c) => c.c === 'devices' && c.id === 'dev-auto-hp');
  assert.equal(rec.data.code, 'TR');
  assert.equal(rec.data.name, 'Tablet Ruang Rangkai');
  assert.equal(rec.data.ua, 'Chrome · Android SM-A546E');
});

const lastBody = () => {
  const raw = mails[mails.length - 1].raw;
  return Buffer.from(raw.split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString();
};

test('v1.9 reset sandi mandiri kasir/perangkai: verifikasi email + No HP + tanggal lahir, sandi baru dikirim ke email', async () => {
  await startFakeSmtp();
  assert.equal((await json('POST', '/api/email-config', { host: '127.0.0.1', port: smtpPort, user: 'toko@gmail.com', pass: 'app pass', from: 'toko@gmail.com' }, owner)).status, 200);
  const users = (await json('GET', '/api/users', null, owner)).body.users;
  const k1 = users.find((u) => u.username === 'kasir1');
  const p1 = users.find((u) => u.username === 'rangkai1');
  // data verifikasi belum lengkap → 409, owner tidak memakai menu ini → 403
  await json('PATCH', `/api/users/${k1.id}`, { email: '' }, owner);
  assert.equal((await json('POST', '/api/auth/self-reset', { email: 'x@y.co', phone: '0812', birth_date: '2000-01-01' }, kasir)).status, 409);
  assert.equal((await json('POST', '/api/auth/self-reset', {}, owner)).status, 403);
  // owner mengisi data: format dicek, No HP dinormalkan ke 08…
  assert.equal((await json('PATCH', `/api/users/${k1.id}`, { birth_date: '1999-02-30' }, owner)).status, 400, '30 Februari ditolak');
  assert.equal((await json('PATCH', `/api/users/${k1.id}`, { phone: '12345' }, owner)).status, 400);
  assert.equal((await json('PATCH', `/api/users/${k1.id}`, { email: 'Kasir1@Example.com', phone: '+62 812-3456-7890', birth_date: '1999-04-12' }, owner)).status, 200);
  const k1b = (await json('GET', '/api/users', null, owner)).body.users.find((u) => u.id === k1.id);
  assert.deepEqual([k1b.email, k1b.phone, k1b.birth_date], ['kasir1@example.com', '081234567890', '1999-04-12']);
  const pull = await json('GET', '/api/sync/pull?since=0', null, kasir);
  assert.ok(!JSON.stringify(pull.body.changes.filter((c) => c.c === 'staff')).match(/081234567890|1999-04-12/), 'No HP & tanggal lahir tidak ikut sinkron');

  // data salah → 400, sandi lama tetap
  const before = mails.length;
  const bad = await json('POST', '/api/auth/self-reset', { email: 'kasir1@example.com', phone: '081234567890', birth_date: '1999-04-13' }, kasir);
  assert.equal(bad.status, 400);
  assert.equal(mails.length, before, 'tidak ada email bila data salah');
  // benar (huruf besar/kecil email & format HP berbeda tetap cocok) → sandi baru dikirim ke email pribadi
  const ok = await json('POST', '/api/auth/self-reset', { email: ' KASIR1@example.com ', phone: '62 812 3456 7890', birth_date: '1999-04-12' }, kasir);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.to, 'ka***@example.com');
  assert.equal(mails.length, before + 1);
  assert.match(mails.at(-1).raw, /To: <kasir1@example\.com>/);
  const pw = lastBody().match(/\n {4}([A-Za-z0-9]{10})\n/)[1];
  assert.match(pw, /[a-z]/); assert.match(pw, /[A-Z]/); assert.match(pw, /\d/);
  assert.equal((await json('POST', '/api/auth/login', { username: 'kasir1', password: 'kasirBaru9' })).status, 401, 'sandi lama tidak berlaku');
  assert.equal((await json('POST', '/api/auth/login', { username: 'kasir1', password: pw, deviceId: 'dev-kasir-2' })).status, 200, 'masuk dengan sandi dari email');
  assert.equal((await json('GET', `/api/users/${k1.id}/password`, null, owner)).body.password, pw, 'sandi buatan server tetap bisa dilihat owner');
  assert.equal((await json('GET', '/api/auth/me', null, kasir)).status, 200, 'perangkat yang sedang masuk tidak ikut keluar');

  // perangkai: 5 kali salah → dikunci 15 menit walau data berikutnya benar
  await json('PATCH', `/api/users/${p1.id}`, { email: 'sari@example.com', phone: '0813 1111 2222', birth_date: '2001-08-17' }, owner);
  for (let i = 0; i < 5; i++) assert.equal((await json('POST', '/api/auth/self-reset', { email: 'sari@example.com', phone: '081311112222', birth_date: '2001-08-18' }, perangkai)).status, 400);
  assert.equal((await json('POST', '/api/auth/self-reset', { email: 'sari@example.com', phone: '081311112222', birth_date: '2001-08-17' }, perangkai)).status, 429);
  smtp.close();
});


test('v1.10 peran ganda pegawai: Admin + Perangkai; owner tunggal; akun dibuat dari daftar Staff dengan sandi acak', async () => {
  assert.equal(usernameFrom('Iin Ruslinda'), 'iin');
  assert.equal(usernameFrom('Ré'), 'res', 'aksen dibuang, minimal 3 karakter');
  assert.deepEqual(rolesOf({ role: 'kasir', roles: 'kasir,perangkai' }), ['kasir', 'perangkai']);
  assert.deepEqual(rolesOf({ role: 'perangkai', roles: null }), ['perangkai'], 'akun lama tanpa kolom roles');
  assert.deepEqual(rolesOf({ role: 'owner', roles: 'kasir' }), ['owner']);
  assert.equal((await json('POST', '/api/users', { name: 'X', generate: true, roles: ['owner', 'kasir'] }, owner)).status, 400, 'owner tidak bisa digabung');
  assert.equal((await json('POST', '/api/users', { name: 'X', generate: true, roles: [] }, owner)).status, 400, 'minimal satu peran');
  const iin = await json('POST', '/api/users', { name: 'Iin Ruslinda', generate: true, roles: ['perangkai', 'kasir'] }, owner);
  assert.equal(iin.status, 200);
  assert.equal(iin.body.username, 'iin');
  assert.deepEqual(iin.body.roles, ['kasir', 'perangkai']);
  assert.match(iin.body.password, /^[A-Za-z0-9]{10}$/);
  const iin2 = await json('POST', '/api/users', { name: 'Iin', generate: true, roles: ['perangkai'] }, owner);
  assert.equal(iin2.body.username, 'iin2', 'username kembar diberi angka');
  assert.equal((await json('GET', `/api/users/${iin.body.id}/password`, null, owner)).body.password, iin.body.password, 'sandi acak bisa dilihat owner');
  const login = await json('POST', '/api/auth/login', { username: 'iin', password: iin.body.password, deviceId: 'dev-iin' });
  assert.equal(login.body.user.role, 'kasir', 'peran utama = kasir (izin kasir mencakup perangkai)');
  assert.deepEqual(login.body.user.roles, ['kasir', 'perangkai']);
  const pull = await json('GET', '/api/sync/pull?since=0', null, owner);
  assert.deepEqual(pull.body.changes.filter((c) => c.c === 'staff' && c.id === iin.body.id).pop().data.roles, ['kasir', 'perangkai'], 'peran ganda ikut sinkron ke koleksi staff');
  // ubah peran: hanya Perangkai
  assert.equal((await json('PATCH', `/api/users/${iin2.body.id}`, { roles: ['kasir', 'perangkai'] }, owner)).status, 200);
  const u2 = (await json('GET', '/api/users', null, owner)).body.users.find((u) => u.id === iin2.body.id);
  assert.deepEqual([u2.role, u2.roles], ['kasir', ['kasir', 'perangkai']]);
});

test('v1.10 status antri/dirangkai hanya oleh perangkai yang ditunjuk; tanpa perangkai harus ditunjuk dulu', async () => {
  const users = (await json('GET', '/api/users', null, owner)).body.users;
  const sari = users.find((u) => u.username === 'rangkai1');
  const iin = users.find((u) => u.username === 'iin');
  const iinTok = (await json('POST', '/api/auth/login', { username: 'iin', password: (await json('GET', `/api/users/${iin.id}/password`, null, owner)).body.password, deviceId: 'dev-iin' })).body.token;
  const push = (tok, id, patch) => json('POST', '/api/sync/push', { changes: [{ c: 'orders', id, patch }] }, tok).then((r) => r.body.results[0]);
  // pesanan tanpa perangkai: tidak ada yang bisa memulai rangkai
  assert.ok((await push(kasir, 'o-tunjuk', { no: '261117-KK901', total: 100000, production_status: 'antri', fulfillment: 'ambil' })).seq);
  assert.match((await push(perangkai, 'o-tunjuk', { production_status: 'dirangkai' })).error, /belum ditunjuk/);
  assert.match((await push(owner, 'o-tunjuk', { production_status: 'dirangkai' })).error, /belum ditunjuk/);
  // perangkai tidak bisa menunjuk dirinya sendiri (kolom florist bukan kolom produksi)
  await push(perangkai, 'o-tunjuk', { florist: 'Perangkai 1', florist_id: sari.id });
  assert.match((await push(perangkai, 'o-tunjuk', { production_status: 'dirangkai' })).error, /belum ditunjuk/);
  // kasir menunjuk Iin: hanya Iin yang bisa memulai; Sari (perangkai lain) dan owner ditolak
  assert.ok((await push(kasir, 'o-tunjuk', { florist: 'Iin Ruslinda', florist_id: iin.id })).seq);
  assert.match((await push(perangkai, 'o-tunjuk', { production_status: 'dirangkai' })).error, /Hanya Iin Ruslinda/);
  assert.match((await push(owner, 'o-tunjuk', { production_status: 'dirangkai' })).error, /Hanya Iin Ruslinda/);
  assert.ok((await push(iinTok, 'o-tunjuk', { production_status: 'dirangkai' })).seq);
  assert.ok((await push(iinTok, 'o-tunjuk', { production_status: 'siap' })).seq);
  // siap → selesai (diambil) bukan bagian rangkai: kasir boleh
  assert.ok((await push(kasir, 'o-tunjuk', { production_status: 'selesai' })).seq);
  const o = (await json('GET', '/api/sync/pull?since=0', null, owner)).body.changes.filter((c) => c.id === 'o-tunjuk').pop().data;
  assert.deepEqual([o.production_status, o.florist_id], ['selesai', iin.id]);
});

test('v1.11 kartu ucapan & catatan: perangkai mana pun boleh mengedit, server mengecap pengubah; selesai/batal dikunci kecuali owner', async () => {
  const push = (tok, id, patch) => json('POST', '/api/sync/push', { changes: [{ c: 'orders', id, patch }] }, tok).then((r) => r.body.results[0]);
  const pull = async () => (await json('GET', '/api/sync/pull?since=0', null, owner)).body.changes.filter((c) => c.id === 'o-teks').pop().data;
  assert.ok((await push(kasir, 'o-teks', { no: '261201-KK902', total: 150000, production_status: 'antri', fulfillment: 'ambil', card_message: 'Selamat', notes: 'pink' })).seq);
  let o = await pull();
  assert.equal(o.text_edited_at, undefined, 'pesanan baru dari checkout tidak dicap "diubah"');
  // perangkai (tidak ditunjuk) mengedit kartu; kolom selain produksi/kartu/catatan tetap disaring; cap palsu diabaikan
  assert.ok((await push(perangkai, 'o-teks', { card_message: 'Selamat wisuda, Rina!', total: 1, text_edited_name: 'Palsu' })).seq);
  o = await pull();
  assert.equal(o.card_message, 'Selamat wisuda, Rina!');
  assert.equal(o.total, 150000);
  assert.equal(o.text_edited_name, 'Perangkai 1');
  assert.ok(o.text_edited_at && o.text_edited_by);
  // panjang dibatasi 500 karakter
  await push(kasir, 'o-teks', { notes: 'x'.repeat(800) });
  assert.equal((await pull()).notes.length, 500);
  // selesai: kasir & perangkai ditolak, owner boleh
  await push(kasir, 'o-teks', { production_status: 'selesai' });
  assert.match((await push(perangkai, 'o-teks', { card_message: 'Ubah lagi' })).error, /hanya bisa diubah owner/);
  assert.match((await push(kasir, 'o-teks', { notes: 'Ubah lagi' })).error, /hanya bisa diubah owner/);
  assert.ok((await push(owner, 'o-teks', { card_message: 'Koreksi owner' })).seq);
  assert.equal((await pull()).card_message, 'Koreksi owner');
});

test('v1.28 ucapan papan: perangkai boleh mengisi, server memotong isian dan mengecap pengubah; selesai dikunci kecuali owner', async () => {
  const push = (tok, id, patch) => json('POST', '/api/sync/push', { changes: [{ c: 'orders', id, patch }] }, tok).then((r) => r.body.results[0]);
  const pull = async () => (await json('GET', '/api/sync/pull?since=0', null, owner)).body.changes.filter((c) => c.id === 'o-papan').pop().data;
  const papan = { ucapan: 'Selamat dan Sukses', acara: 'Atas Grand Opening', nama: 'Toko Sepatu Akira', dari: 'Toko Zayyan', lembar: 2, watermark: true };
  assert.ok((await push(kasir, 'o-papan', { no: '261228-KK950', total: 80000, production_status: 'antri', fulfillment: 'ambil', papan })).seq);
  let o = await pull();
  assert.deepEqual(o.papan, papan);
  assert.equal(o.text_edited_at, undefined);
  assert.ok((await push(kasir, 'o-papan', { papan })).seq);
  assert.equal((await pull()).text_edited_at, undefined, 'isi sama tidak dicap');
  assert.ok((await push(perangkai, 'o-papan', { papan: { ...papan, nama: 'x'.repeat(400), nested: { a: 1 } }, total: 1 })).seq);
  o = await pull();
  assert.deepEqual([o.papan.nama.length, o.papan.nested, o.total, o.text_edited_name], [160, null, 80000, 'Perangkai 1']);
  // v1.33: letak From dan huruf per bagian ikut tersimpan; v1.34: ukuran per bagian (22 kolom)
  const lengkap = { ...papan, komentar: 'Semoga berkah', huruf: 'meriah', latar: 'transparan', cara: 'potong', papan: '25', dari_sebaris: true, font_ucapan: 'vibes', font_acara: 'kaushan', font_nama: 'bevan', font_komentar: 'kaushan', font_dari: 'bevan', tinggi_ucapan: 43, tinggi_acara: 45.5, tinggi_nama: 55, tinggi_komentar: 28, tinggi_dari: 24 };
  assert.ok((await push(perangkai, 'o-papan', { papan: lengkap })).seq);
  assert.deepEqual((await pull()).papan, lengkap);
  await push(kasir, 'o-papan', { production_status: 'selesai' });
  assert.match((await push(kasir, 'o-papan', { papan })).error, /hanya bisa diubah owner/);
  assert.ok((await push(owner, 'o-papan', { papan })).seq);
});

test('v1.12 katalog publik /api/public/catalog: tanpa login, hanya produk daftar harga aktif & publik, tanpa HPP', async () => {
  const push = (c, id, patch) => json('POST', '/api/sync/push', { changes: [{ c, id, patch }] }, owner).then((r) => r.body.results[0]);
  const cat = { list: '2612', group: 'Round Bouquet · Cello', jenis: 'Round Bouquet', bahan: 'Cello', varian: 'Bunga', jumlah: 20, satuan: 'tangkai', wajib: [], opsional: [{ name: 'Edelweiss + Tile', price: 50000 }, { name: 'Edelweiss', price: 60000, kasir: true, cost: 12345 }], plastik: 5000, row: 5 };
  assert.ok((await push('products', 'pl2612-uji1', { name: 'Round Bouquet Cello Bunga 20 tangkai', price: 250000, cost: 120000, type: 'buket', active: true, public: true, catalog: cat })).seq);
  assert.ok((await push('products', 'pl2612-uji2', { name: 'Arsip', price: 1, cost: 1, type: 'buket', catalog: cat, valid_until: '2020-01-01T00:00:00.000Z' })).seq);
  assert.ok((await push('products', 'pl2612-uji3', { name: 'Belum berlaku', price: 1, cost: 1, type: 'buket', catalog: cat, valid_from: '2999-01-01T00:00:00.000Z' })).seq);
  assert.ok((await push('products', 'pl2612-uji4', { name: 'Tidak publik', price: 1, cost: 1, type: 'buket', catalog: cat, public: false })).seq);
  const r = await json('GET', '/api/public/catalog');
  assert.equal(r.status, 200);
  const ids = r.body.products.map((p) => p.id);
  assert.ok(ids.includes('pl2612-uji1'));
  assert.ok(!ids.includes('pl2612-uji2') && !ids.includes('pl2612-uji3') && !ids.includes('pl2612-uji4'), 'arsip, belum berlaku, dan non-publik tidak tampil');
  assert.ok(!JSON.stringify(r.body).includes('120000') && !JSON.stringify(r.body).includes('"cost"') && !JSON.stringify(r.body).includes('12345'), 'HPP produk & modal add-on tidak pernah dikirim');
  assert.ok(JSON.stringify(r.body).includes('60000'), 'harga add-on tetap tampil');
  assert.ok(Array.isArray(r.body.outlets) && r.body.outlets.every((o) => 'wa' in o && !('location' in o)));
  // v1.24.3: sakelar "Uang dari toko" (kosong = tampil)
  assert.equal(r.body.uang_toko, true);
  assert.ok((await push('settings', 'toko', { uang_toko: false })).seq);
  assert.equal((await json('GET', '/api/public/catalog')).body.uang_toko, false);
  assert.ok((await push('settings', 'toko', { uang_toko: true })).seq);
  // v1.31: aturan DP ikut agar halaman pelanggan menulis DP minimal yang sama dengan Kasir
  assert.ok((await push('settings', 'toko', { dp_cara: 'nominal', dp_nominal: 100000 })).seq);
  assert.deepEqual((await json('GET', '/api/public/catalog')).body.dp, { dp_cara: 'nominal', dp_nominal: 100000, dp_min_percent: 50 });
  // tidak ada endpoint tulis publik
  assert.equal((await json('POST', '/api/public/catalog', {})).status, 401);
  assert.ok((await json('GET', '/api/public/catalog')).status === 200);
});

test('v1.35 katalog publik mengikuti sakelar produk, dan harga kembaran yang disembunyikan tidak berubah', async () => {
  const push = (id, patch) => json('POST', '/api/sync/push', { changes: [{ c: 'products', id, patch }] }, owner).then((r) => r.body.results[0]);
  const cat = { list: '2612', group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet', bahan: 'Cello', varian: 'Kembar', jumlah: 10, satuan: 'kuntum', wajib: [], opsional: [], plastik: 0 };
  const isi = async (id) => (await json('GET', '/api/public/catalog')).body.products.find((p) => p.id === id);
  await push('pl2612-kembar1', { name: 'Kembar', price: 100000, cost: 1, type: 'buket', catalog: cat });
  await push('pl2612-kembar2', { name: 'Kembar Lace', price: 100000, cost: 1, type: 'buket', catalog: { ...cat, wajib: [{ name: 'Lace', price: 25000 }] } });
  assert.ok(await isi('pl2612-kembar1') && !(await isi('pl2612-kembar2')).catalog.pembeda, 'keduanya tampil: pembeda dihitung di halaman dari daftar yang lengkap');
  await push('pl2612-kembar1', { katalog: false });
  assert.equal(await isi('pl2612-kembar1'), undefined, 'sakelar mati: tidak tampil di halaman pelanggan');
  assert.equal((await isi('pl2612-kembar2')).catalog.pembeda, true, 'Lace tetap ditagih');
  await push('pl2612-kembar1', { katalog: true });
  assert.ok(await isi('pl2612-kembar1'));
});

test('v1.13 log server: berkas harian WIB, login gagal, push ditolak, galat aplikasi; hanya owner yang membaca', async () => {
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  await json('POST', '/api/auth/login', { username: 'vano', password: 'salah-log' });
  await json('POST', '/api/sync/push', { changes: [{ c: 'costs', id: 'cost-log-1', patch: { amount: 1 } }] }, kasir);
  const cl = await json('POST', '/api/client-log', { message: 'TypeError: x is undefined', stack: 'at Kasir (Kasir.tsx:10)\n  at App', version: '1.13.0', page: '#/kasir' }, kasir);
  assert.equal(cl.body.ok, true);
  assert.equal((await json('POST', '/api/client-log', { message: 'tanpa login' })).status, 401);
  // berkas ada di DATA_DIR/logs dengan nama tanggal WIB
  const file = path.join(dir, 'logs', `server-${today}.log`);
  assert.ok(fs.existsSync(file));
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /WARN  \[login\] Login gagal \| username=vano/);
  assert.ok(!text.includes('salah-log'), 'kata sandi tidak pernah ditulis ke log');
  assert.match(text, /WARN  \[sync\] Perubahan ditolak \| \S+ costs\/cost-log-1: Tidak punya izin/);
  assert.match(text, /ERROR \[aplikasi\] TypeError: x is undefined \| \S+ v1\.13\.0 #\/kasir/);
  assert.ok(text.split('\n').filter(Boolean).every((l) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+07:00 (INFO |WARN |ERROR) \[/.test(l)), 'satu kejadian satu baris, stempel WIB');
  // owner membaca daftar & isi, bisa disaring level; kasir ditolak
  assert.equal((await json('GET', '/api/logs', null, kasir)).status, 403);
  const files = (await json('GET', '/api/logs', null, owner)).body.files;
  assert.equal(files[0].date, today);
  assert.ok(files[0].errors >= 1 && files[0].warns >= 2);
  const errs = (await json('GET', `/api/logs/${today}?level=ERROR`, null, owner)).body.lines;
  assert.ok(errs.length >= 1 && errs.every((l) => l.includes(' ERROR ')));
  assert.equal((await json('GET', '/api/logs/..%2F..%2Fkasir', null, owner)).status, 400, 'nama tanggal divalidasi (tidak bisa membaca berkas lain)');
});

test('v1.35 hapus akun: khusus owner, bukan akun sendiri, nama di transaksi dan perangkat tetap ada', async () => {
  const daftar = async () => (await json('GET', '/api/users', null, owner)).body.users;
  const baru = await json('POST', '/api/users', { name: 'Sari Sementara', username: 'sari9', password: 'sementara1', roles: ['kasir', 'perangkai'], email: 'sari9@example.com' }, owner);
  const id = baru.body.id;
  const tok = (await json('POST', '/api/auth/login', { username: 'sari9', password: 'sementara1', deviceId: 'dev-sari9', deviceKind: 'H' })).body.token;
  const order = { no: 'X-SARI', outlet_id: 'outlet-utama', items: [], total: 0, cashier_id: id, cashier_name: 'Sari Sementara' };
  assert.ok((await json('POST', '/api/sync/push', { changes: [{ c: 'orders', id: 'ord-sari9', patch: order }] }, tok)).body.results[0].seq);

  assert.equal((await json('DELETE', `/api/users/${id}`, null, kasir)).status, 403, 'kasir ditolak');
  const saya = (await json('GET', '/api/auth/me', null, owner)).body.user;
  assert.equal((await json('DELETE', `/api/users/${saya.id}`, null, owner)).status, 400, 'akun sendiri tidak bisa dihapus');
  assert.equal((await json('DELETE', '/api/users/tidak-ada', null, owner)).status, 404);
  assert.equal((await json('DELETE', '/api/users', null, owner)).status, 405, 'tanpa ID tidak menghapus apa pun');
  assert.ok((await daftar()).some((u) => u.id === id), 'penolakan di atas tidak menghapus akun');

  assert.equal((await json('DELETE', `/api/users/${id}`, null, owner)).status, 200);
  assert.ok(!(await daftar()).some((u) => u.id === id));
  assert.equal((await json('GET', '/api/auth/me', null, tok)).status, 401, 'perangkat yang masih masuk langsung ditolak');
  assert.equal((await json('POST', '/api/auth/login', { username: 'sari9', password: 'sementara1' })).status, 401);
  assert.equal((await json('DELETE', `/api/users/${id}`, null, owner)).status, 404, 'hapus kedua kali tidak berefek');

  const rec = (c, rid) => JSON.parse(store.db.prepare('SELECT data FROM records WHERE c = ? AND id = ?').get(c, rid).data);
  const staff = rec('staff', id);
  assert.ok(staff.deleted === true && staff.active === false && staff.name === 'Sari Sementara', 'rekaman pegawai ditandai terhapus, namanya tetap');
  assert.equal(rec('orders', 'ord-sari9').cashier_name, 'Sari Sementara', 'transaksi tidak berubah');
  const perangkat = (await json('GET', '/api/devices', null, owner)).body;
  assert.equal(perangkat.devices.find((d) => d.id === 'dev-sari9').user_name, 'Sari Sementara', 'riwayat perangkat masih menyebut namanya');

  const lagi = await json('POST', '/api/users', { name: 'Sari Baru', username: 'sari9', password: 'sementara2', role: 'kasir' }, owner);
  assert.equal(lagi.status, 200, 'username bisa dipakai lagi');
  assert.notEqual(lagi.body.id, id);
  assert.equal((await json('GET', '/api/auth/me', null, tok)).status, 401, 'token lama tidak ikut hidup');
  await json('DELETE', `/api/users/${lagi.body.id}`, null, owner);
});
