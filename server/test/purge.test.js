// v1.15: hapus transaksi massal (owner + sandi, pratinjau, cadangan, tombstone yang ikut tersinkron).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/index.js';

let srv, store, base, dir, owner, kasir;
const json = async (method, p, body, token) => {
  const r = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};
const push = (changes, token = owner) => json('POST', '/api/sync/push', { changes }, token);
const pull = async (since = 0) => (await json('GET', `/api/sync/pull?since=${since}`, null, owner)).body;
const live = async (c) => (await pull(0)).changes.filter((x) => x.c === c && !x.del).map((x) => x.id).sort();

// WIB = UTC+7: 2026-11-14T23:30 WIB = 16:30Z; 2026-11-15T00:10 WIB = 2026-11-14T17:10Z
const T = {
  before: '2026-11-14T16:30:00.000Z',   // 14 Nov 23:30 WIB (di luar rentang)
  a: '2026-11-14T17:10:00.000Z',        // 15 Nov 00:10 WIB (batas awal, ikut)
  b: '2026-11-20T05:00:00.000Z',        // 20 Nov 12:00 WIB
  c: '2026-11-28T16:59:00.000Z',        // 28 Nov 23:59 WIB (batas akhir, ikut)
  after: '2026-11-28T17:00:00.000Z',    // 29 Nov 00:00 WIB (di luar rentang)
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-purge-'));
  ({ server: srv, store } = createServer({ dataDir: dir, staticDir: path.join(dir, 'none'), noBackup: true, noNotifyTimer: true }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  await json('POST', '/api/setup', { storeName: 'Buket Uji', ownerName: 'Vano', username: 'vano', password: 'rahasia1' });
  owner = (await json('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-p-1', deviceKind: 'K', deviceFn: 'O' })).body.token;
  await json('POST', '/api/users', { name: 'Kasir 1', username: 'kasir1', password: 'kasir123', role: 'kasir' }, owner);
  kasir = (await json('POST', '/api/auth/login', { username: 'kasir1', password: 'kasir123', deviceId: 'dev-p-2', deviceKind: 'K', deviceFn: 'K' })).body.token;
  const ord = (id, created_at, total, extra = {}) => ({ c: 'orders', id, patch: { no: id, total, created_at, outlet_id: 'outlet-utama', production_status: 'selesai', ...extra } });
  const r = await push([
    ord('ord-before', T.before, 100000),
    ord('ord-a', T.a, 50000),
    ord('ord-b', T.b, 300000),
    ord('ord-c', T.c, 25000),
    ord('ord-void', T.b, 70000, { void: true }),
    ord('ord-after', T.after, 90000),
    { c: 'payments', id: 'pay-a', patch: { order_id: 'ord-a', amount: 50000, method: 'tunai', created_at: T.a } },
    { c: 'payments', id: 'pay-b1', patch: { order_id: 'ord-b', amount: 100000, method: 'tunai', created_at: T.b } },
    { c: 'payments', id: 'pay-b2', patch: { order_id: 'ord-b', amount: 200000, method: 'qris', created_at: T.after } }, // pelunasan di luar rentang, tetap ikut pesanan
    { c: 'payments', id: 'pay-before', patch: { order_id: 'ord-before', amount: 100000, method: 'tunai', created_at: T.before } },
    { c: 'payments', id: 'pay-after', patch: { order_id: 'ord-after', amount: 90000, method: 'tunai', created_at: T.after } },
    { c: 'stock_moves', id: 'mv-b', patch: { product_id: 'p1', outlet_id: 'outlet-utama', qty: -1, reason: 'penjualan', ref_id: 'ord-b' } },
    { c: 'stock_moves', id: 'mv-after', patch: { product_id: 'p1', outlet_id: 'outlet-utama', qty: -1, reason: 'penjualan', ref_id: 'ord-after' } },
    { c: 'stock_moves', id: 'mv-awal', patch: { product_id: 'p1', outlet_id: 'outlet-utama', qty: 10, reason: 'impor' } },
    { c: 'print_jobs', id: 'job-b', patch: { order_id: 'ord-b', target: 'kasir', status: 'done', created_at: T.b } },
    { c: 'print_jobs', id: 'job-after', patch: { order_id: 'ord-after', target: 'kasir', status: 'done', created_at: T.after } },
    { c: 'shifts', id: 'shf-b', patch: { opened_at: T.b, outlet_id: 'outlet-utama' } },
    { c: 'shifts', id: 'shf-after', patch: { opened_at: T.after, outlet_id: 'outlet-utama' } },
    { c: 'cash_moves', id: 'cash-b', patch: { created_at: T.b, amount: 1000, outlet_id: 'outlet-utama' } },
  ]);
  assert.equal(r.body.results.filter((x) => x.error).length, 0, JSON.stringify(r.body.results.filter((x) => x.error)));
});
after(() => {
  srv.closeAllConnections?.();
  srv.close();
  store.db.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* sementara */ }
});

const range = { from: '2026-11-15', to: '2026-11-28' };

test('hanya owner; tanggal wajib dan berurutan', async () => {
  assert.equal((await json('POST', '/api/purge', { ...range, dryRun: true }, kasir)).status, 403);
  assert.equal((await json('POST', '/api/purge', { from: '2026-11-15', dryRun: true }, owner)).status, 400);
  assert.equal((await json('POST', '/api/purge', { from: '2026-11-28', to: '2026-11-15', dryRun: true }, owner)).status, 400);
  assert.equal((await json('POST', '/api/purge', { from: '15/11/2026', to: '2026-11-28', dryRun: true }, owner)).status, 400);
});

test('pratinjau: rentang WIB inklusif, pembayaran ikut pesanan, tidak mengubah data', async () => {
  const head = store.state.seq;
  const r = await json('POST', '/api/purge', { ...range, dryRun: true }, owner);
  assert.equal(r.status, 200);
  assert.equal(r.body.dryRun, true);
  assert.equal(r.body.orders, 4, 'a, b, c, void (before dan after di luar rentang)');
  assert.equal(r.body.orders_void, 1);
  assert.equal(r.body.sales_total, 50000 + 300000 + 25000, 'pesanan void tidak dihitung ke penjualan');
  assert.equal(r.body.payments, 3, 'pay-a, pay-b1, pay-b2 (pelunasan di luar rentang tetap ikut pesanannya)');
  assert.equal(r.body.payments_total, 50000 + 100000 + 200000);
  assert.equal(r.body.stock_moves, 1, 'hanya mutasi dengan ref_id pesanan terhapus; stok awal tidak');
  assert.equal(r.body.print_jobs, 1);
  assert.equal(r.body.shifts, 0, 'shift dan kas hanya bila dipilih');
  assert.equal(r.body.cash_moves, 0);
  assert.equal(store.state.seq, head, 'pratinjau tidak menulis apa pun');
  const withOpt = await json('POST', '/api/purge', { ...range, dryRun: true, shifts: true, cash_moves: true }, owner);
  assert.equal(withOpt.body.shifts, 1);
  assert.equal(withOpt.body.cash_moves, 1);
});

test('eksekusi butuh sandi owner; sandi salah ditolak (403)', async () => {
  const head = store.state.seq;
  assert.equal((await json('POST', '/api/purge', { ...range }, owner)).status, 403, 'tanpa sandi');
  assert.equal((await json('POST', '/api/purge', { ...range, password: 'salah' }, owner)).status, 403);
  assert.equal((await json('POST', '/api/purge', { ...range, password: 'kasir123' }, owner)).status, 403, 'sandi akun lain bukan sandi owner');
  assert.equal(store.state.seq, head, 'penolakan tidak mengubah data');
  assert.ok(!fs.existsSync(path.join(dir, 'backups')) || !fs.readdirSync(path.join(dir, 'backups')).some((f) => f.startsWith('sebelum-hapus')), 'tanpa sandi benar tidak ada cadangan');
});

test('eksekusi: cadangan dibuat, data terhapus dan tersinkron sebagai tombstone, data di luar rentang utuh', async () => {
  const r = await json('POST', '/api/purge', { ...range, password: 'rahasia1' }, owner);
  assert.equal(r.status, 200);
  await verifyResult(r.body);
});

test('lima sandi salah mengunci akun 15 menit, sandi benar pun ditolak (429)', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await json('POST', '/api/purge', { ...range, password: 'salah' }, owner)).status, 403);
  assert.equal((await json('POST', '/api/purge', { ...range, password: 'rahasia1' }, owner)).status, 429);
});

test('pilihan shift & kas, rentang kosong ditolak, impor ulang ID yang sama menghidupkan kembali baris', async () => {
  await runOnFreshServer();
});

async function verifyResult(body) {
  assert.equal(body.ok, true);
  assert.equal(body.orders, 4);
  assert.match(body.backup, /^sebelum-hapus-\d{8}T\d{6}(-\d+)?\.db$/);
  assert.ok(fs.existsSync(path.join(dir, 'backups', body.backup)));
  assert.deepEqual(await live('orders'), ['ord-after', 'ord-before']);
  assert.deepEqual(await live('payments'), ['pay-after', 'pay-before']);
  assert.deepEqual(await live('stock_moves'), ['mv-after', 'mv-awal']);
  assert.deepEqual(await live('print_jobs'), ['job-after']);
  assert.deepEqual(await live('shifts'), ['shf-after', 'shf-b'].sort(), 'shift tidak dipilih: tidak disentuh');
  const dels = (await pull(0)).changes.filter((x) => x.del).map((x) => `${x.c}/${x.id}`).sort();
  assert.deepEqual(dels, ['orders/ord-a', 'orders/ord-b', 'orders/ord-c', 'orders/ord-void', 'payments/pay-a', 'payments/pay-b1', 'payments/pay-b2', 'print_jobs/job-b', 'stock_moves/mv-b']);
  // cadangan memuat data sebelum dihapus
  const { DatabaseSync } = await import('node:sqlite');
  const snap = new DatabaseSync(path.join(dir, 'backups', body.backup), { readOnly: true });
  assert.equal(snap.prepare("SELECT COUNT(*) AS n FROM records WHERE c = 'orders' AND del = 0").get().n, 6);
  snap.close();
}

async function runOnFreshServer() {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-purge2-'));
  const s2 = createServer({ dataDir: dir2, staticDir: path.join(dir2, 'none'), noBackup: true, noNotifyTimer: true });
  await new Promise((r) => s2.server.listen(0, '127.0.0.1', r));
  const b2 = `http://127.0.0.1:${s2.server.address().port}`;
  const j2 = async (method, p, body, token) => {
    const r = await fetch(b2 + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  try {
    await j2('POST', '/api/setup', { storeName: 'B', ownerName: 'V', username: 'vano', password: 'rahasia1' });
    const t = (await j2('POST', '/api/auth/login', { username: 'vano', password: 'rahasia1', deviceId: 'dev-q-1', deviceKind: 'K', deviceFn: 'O' })).body.token;
    await j2('POST', '/api/sync/push', { changes: [
      { c: 'orders', id: 'ord-a', patch: { total: 50000, created_at: T.a } },
      { c: 'orders', id: 'ord-after', patch: { total: 90000, created_at: T.after } },
      { c: 'payments', id: 'pay-a', patch: { order_id: 'ord-a', amount: 50000 } },
      { c: 'shifts', id: 'shf-b', patch: { opened_at: T.b } },
      { c: 'cash_moves', id: 'cash-b', patch: { created_at: T.b, amount: 1 } },
    ] }, t);
    const ok = await j2('POST', '/api/purge', { ...range, password: 'rahasia1', shifts: true, cash_moves: true }, t);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.orders, 1);
    assert.equal(ok.body.payments, 1);
    assert.equal(ok.body.shifts, 1);
    assert.equal(ok.body.cash_moves, 1);
    assert.ok(fs.existsSync(path.join(dir2, 'backups', ok.body.backup)));
    const left = (await j2('GET', '/api/sync/pull?since=0', null, t)).body.changes.filter((x) => !x.del && ['orders', 'payments', 'shifts', 'cash_moves'].includes(x.c)).map((x) => x.id);
    assert.deepEqual(left, ['ord-after']);
    // rentang kosong → 400
    assert.equal((await j2('POST', '/api/purge', { ...range, password: 'rahasia1' }, t)).status, 400);
    // impor ulang ID yang sama menghidupkan kembali baris (tombstone dibatalkan penulisan berikutnya)
    await j2('POST', '/api/sync/push', { changes: [{ c: 'orders', id: 'ord-a', patch: { total: 50000, created_at: T.a } }] }, t);
    const back = (await j2('GET', '/api/sync/pull?since=0', null, t)).body.changes.find((x) => x.id === 'ord-a');
    assert.equal(back.del, false, 'penulisan ulang ID yang sama menghidupkan kembali pesanan (impor ulang Kasir Pintar aman)');
  } finally {
    s2.server.closeAllConnections?.(); s2.server.close(); s2.store.db.close();
    try { fs.rmSync(dir2, { recursive: true, force: true }); } catch { /* sementara */ }
  }
}
