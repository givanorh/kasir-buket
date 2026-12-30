// v1.32: denda sewa hanya diputihkan owner; kasir mengajukan, dan owner bisa mematikan pengajuan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/index.js';

let srv, store, base, dir, owner, kasir;
const mails = [];
const json = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const push = async (token, ...changes) => (await json('POST', '/api/sync/push', { changes }, token)).body.results;
const rec = (c, id) => JSON.parse(store.db.prepare('SELECT data FROM records WHERE c = ? AND id = ?').get(c, id).data);
const denda = (id, extra = {}) => ({ c: 'orders', id, patch: { no: id, total: 220000, ref_order_id: 'sewa-1', customer_name: 'Gading', fulfillment: 'sekarang', production_status: 'siap', items: [{ name: 'Denda sewa: Terlambat 4 × 24 jam', qty: 1, price: 220000 }], ...extra } });
const ajuan = { status: 'pending', reason: 'Hujan deras' };

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-denda-'));
  ({ server: srv, store } = createServer({ dataDir: dir, staticDir: path.join(dir, 'none'), noBackup: true, sendMail: async (_cfg, m) => { mails.push(m); } }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  await json('POST', '/api/setup', { storeName: 'Buket Uji', ownerName: 'Vano', username: 'vano', password: 'rahasia1' });
  owner = (await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-o' })).body.token;
  await json('POST', '/api/users', { name: 'Putri', username: 'putri', password: 'putri123', role: 'kasir' }, owner);
  kasir = (await json('POST', '/api/auth/login', { username: 'putri', password: 'putri123', deviceId: 'dev-k' })).body.token;
  store.db.prepare("UPDATE users SET email = 'vano@contoh.id' WHERE username = 'vano'").run();
  store.kvSet('smtp', JSON.stringify({ host: 'smtp.contoh.id', port: 465, user: 'a', pass: 'b', from: 'a@contoh.id' }));
});
after(() => { srv.closeAllConnections?.(); srv.close(); store.db.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* folder sementara */ } });

test('kasir tidak bisa menghapus denda sendiri, walau belum dibayar', async () => {
  const [baru] = await push(kasir, denda('fine-1'));
  assert.ok(baru.seq);
  for (const patch of [{ void: true, production_status: 'batal' }, { production_status: 'batal' }]) {
    const [r] = await push(kasir, { c: 'orders', id: 'fine-1', patch });
    assert.match(r.error, /Denda sewa hanya bisa diputihkan owner/);
  }
  const [langsung] = await push(kasir, denda('fine-2', { void: true, production_status: 'batal' }));
  assert.match(langsung.error, /hanya bisa diputihkan owner/, 'denda baru yang sudah dihapus juga ditolak');
  const [lepas] = await push(kasir, { c: 'orders', id: 'fine-1', patch: { ref_order_id: '', void: true } });
  assert.match(lepas.error, /hanya bisa diputihkan owner/, 'melepas tautan sewa tidak meloloskan');
  // pesanan biasa yang belum lunas tetap bisa dibatalkan kasir seperti sebelumnya
  const [, biasa] = await push(kasir, { c: 'orders', id: 'ord-9', patch: { no: 'ord-9', total: 50000, production_status: 'antri' } }, { c: 'orders', id: 'ord-9', patch: { void: true, production_status: 'batal' } });
  assert.ok(biasa.seq);
});

test('kasir mengajukan pemutihan: identitas dicap server, owner diberi email, owner memutihkan', async () => {
  const [r] = await push(kasir, denda('fine-3', { cancel_request: { ...ajuan, by_name: 'Orang lain' } }));
  assert.ok(r.seq);
  const cr = rec('orders', 'fine-3').cancel_request;
  assert.deepEqual([cr.status, cr.reason, cr.by_name], ['pending', 'Hujan deras', 'Putri']);
  const m = mails.at(-1);
  assert.match(m.subject, /pemutihan denda/i);
  assert.match(m.text, /Putri mengajukan pemutihan denda sewa/);
  assert.ok(!/sudah lunas/.test(m.text), 'denda belum dibayar tidak ditulis lunas');
  const [sah] = await push(kasir, { c: 'orders', id: 'fine-3', patch: { cancel_request: { ...ajuan, status: 'approved' } } });
  assert.match(sah.error, /Hanya owner/);
  const [ok] = await push(owner, { c: 'orders', id: 'fine-3', patch: { void: true, production_status: 'batal' } });
  assert.ok(ok.seq);
});

test('owner mematikan pengajuan: denda ditolak, pembatalan pesanan biasa tetap bisa diajukan', async () => {
  await push(owner, { c: 'settings', id: 'produksi', patch: { ajukan: false } });
  const [d] = await push(kasir, { c: 'orders', id: 'fine-1', patch: { cancel_request: ajuan } });
  assert.match(d.error, /dimatikan owner/);
  const [b] = await push(kasir, { c: 'orders', id: 'ord-10', patch: { no: 'ord-10', total: 50000, cancel_request: ajuan } });
  assert.ok(b.seq);
  const [s] = await push(kasir, { c: 'settings', id: 'produksi', patch: { ajukan: true } });
  assert.match(s.error, /izin/, 'setelan hanya bisa diubah owner');
});
