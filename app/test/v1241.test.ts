// v1.24.1: sinkron pertama cepat (katalog dulu, tulis massal) dan balasan yang macet di tengah jalan tidak menggantung.
import 'fake-indexeddb/auto';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { db, getMeta, resetLocalData } from '../src/lib/db';
import { ApiError, api, updateSession } from '../src/lib/session';
import { sync } from '../src/lib/sync';

type Rec = { c: string; id: string; seq: number; del: boolean; data: any };
const engine = sync as any;
const realFetch = globalThis.fetch;
afterEach(async () => { globalThis.fetch = realFetch; await resetLocalData(); });

/** Server tiruan: `only` = server v1.24.1 (mengenal parameter c), false = server lama. */
function fakeServer(recs: Rec[], only = true) {
  const calls: { since: number; c: string | null }[] = [];
  globalThis.fetch = (async (u: string) => {
    const q = new URL(String(u)).searchParams;
    const since = Number(q.get('since')), limit = Math.min(Number(q.get('limit')), 3), c = q.get('c');
    calls.push({ since, c });
    const cols = only && c ? c.split(',') : null;
    const rows = recs.filter((r) => r.seq > since && (!cols || cols.includes(r.c))).sort((a, b) => a.seq - b.seq).slice(0, limit);
    return new Response(JSON.stringify({ changes: rows, cursor: rows.at(-1)?.seq ?? since, more: rows.length === limit, head: Math.max(...recs.map((r) => r.seq)), instanceId: 'inst-1', ...(cols ? { only: cols } : {}) }), { status: 200 });
  }) as any;
  return calls;
}
const rec = (c: string, id: string, seq: number, data: any = {}, del = false): Rec => ({ c, id, seq, del, data: { id, ...data } });
const history = [1, 2, 3, 4, 5, 6, 7].map((n) => rec('orders', `o-000${n}`, n, { no: `KP-${n}`, created_at: '2025-01-01' }));
const ready = () => updateSession({ serverUrl: 'https://toko.contoh', token: 't', serverInstance: 'inst-1', deviceId: 'dev-uji-0001' });

test('sinkron pertama: katalog tersimpan sebelum riwayat transaksi ditarik', async () => {
  await ready();
  const calls = fakeServer([...history, rec('products', 'p-0001', 8, { name: 'Hand Bouquet' }), rec('settings', 'toko', 9, { store_name: 'Uji' })]);
  let seen = -1;
  const f = globalThis.fetch;
  globalThis.fetch = (async (u: string, o: any) => { if (seen < 0 && !new URL(u).searchParams.get('c')) seen = await db.products.count(); return f(u, o); }) as any;
  await engine.pull();
  assert.equal(seen, 1, 'produk sudah ada saat riwayat mulai ditarik');
  assert.ok(calls[0].c && !/orders|payments|purchases/.test(calls[0].c));
  assert.equal(await db.orders.count(), 7);
  assert.equal(await getMeta('cursor', 0), 9);
  calls.length = 0;
  await engine.pull();
  assert.deepEqual(calls, [{ since: 9, c: null }], 'sinkron berikutnya tetap satu permintaan');
});

test('server lama tanpa parameter c: seluruh data tetap lengkap', async () => {
  await ready();
  fakeServer([...history, rec('products', 'p-0001', 8, { name: 'Hand Bouquet' })], false);
  await engine.pull();
  assert.deepEqual([await db.orders.count(), await db.products.count(), await getMeta('cursor', 0)], [7, 1, 8]);
});

test('perubahan lokal yang belum terkirim tetap menang, rekaman terhapus ikut hilang', async () => {
  await ready();
  await db.products.bulkPut([{ id: 'p-0001', name: 'Lama', price: 1 }, { id: 'p-0002', name: 'Dihapus' }, { id: 'p-0003', name: 'Diubah lokal' }] as any);
  await db.outbox.bulkAdd([
    { c: 'products', id: 'p-0001', patch: { price: 5 }, ts: 1 }, { c: 'products', id: 'p-0001', patch: { price: 7 }, ts: 2 },
    { c: 'products', id: 'p-0003', patch: { name: 'Lokal' }, ts: 3 },
  ]);
  fakeServer([rec('products', 'p-0001', 1, { name: 'Baru', price: 2 }), rec('products', 'p-0002', 2, {}, true), rec('products', 'p-0003', 3, { stock: 4 }, true), rec('takdikenal', 'x-0001', 4)]);
  await engine.pull();
  assert.deepEqual(await db.products.get('p-0001'), { id: 'p-0001', name: 'Baru', price: 7 });
  assert.equal(await db.products.get('p-0002'), undefined);
  assert.equal((await db.products.get('p-0003'))?.name, 'Lokal');
});

test('balasan yang berhenti di tengah jalan diputus dan dilaporkan sebagai galat jaringan', async () => {
  await ready();
  globalThis.fetch = (async (_u: string, o: any) => new Response(new ReadableStream({
    start(ctl) { ctl.enqueue(new TextEncoder().encode('{"changes":[')); o.signal.addEventListener('abort', () => ctl.error(new Error('aborted'))); },
  }), { status: 200 })) as any;
  const r = await Promise.race([api('/api/sync/pull?since=0', { timeout: 60 }).catch((e) => e), new Promise((ok) => setTimeout(() => ok('menggantung'), 1500))]);
  assert.ok(r instanceof ApiError && r.status === 0, `hasil: ${r}`);
});

test('unduhan lambat tetapi terus berjalan tidak diputus', async () => {
  await ready();
  globalThis.fetch = (async (_u: string, o: any) => new Response(new ReadableStream({
    async start(ctl) {
      let mati = false; o.signal.addEventListener('abort', () => { mati = true; ctl.error(new Error('aborted')); });
      for (const s of ['{"a"', ':"', 'sé', 'l', 'esai', '"}']) { await new Promise((ok) => setTimeout(ok, 60)); if (mati) return; ctl.enqueue(new TextEncoder().encode(s)); }
      ctl.close();
    },
  }), { status: 200 })) as any;
  assert.deepEqual(await api('/x', { timeout: 200 }), { a: 'sélesai' });
});
