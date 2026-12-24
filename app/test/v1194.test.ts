import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthsWorked, pegawaiOf, tenureText, thrOf } from '../src/lib/costs';
import type { CostItem } from '../src/lib/types';

const T = (kode: string, ts: string, total: number) => ({ jenis: 'pemasukan', kode, no_struk: kode, timestamp: ts, grand_total: total, bayar: total, metode_pembayaran: '0', data_transaksi: [{ nama_barang: 'Buket', kode_barang: 'BK1', banyak_barang: 1, harga_jual: total }] });
const file = {
  products: [{ id_barang: 'B1', kode_barang: 'BK1', nama_barang: 'Nama dari berkas', harga_jual: 1, kategori: 'Lama' }],
  categories: [{ nama: 'Lama' }],
  customers: [{ id: 'C1', nama: 'Rina', no_hp: '0812' }],
  transactions: [T('A1', '2026-12-01 23:30:00', 100000), T('A2', '2026-12-02 00:10:00', 200000), T('A3', '2026-12-05 10:00:00', 300000), { jenis: 'pengeluaran', kode: 'X', timestamp: '2026-12-05 11:00:00', grand_total: 9 }],
};

test('v1.19.4: impor hanya transaksi, rentang tanggal WIB, data yang sudah ada dilewati', async () => {
  const { planImport } = await import('../src/lib/kasirpintar');
  const { db } = await import('../src/lib/db');
  const only = { importStock: false, products: false, customers: false };
  const p = await planImport(file, 'outlet-utama', only);
  assert.deepEqual([...new Set(p.writes.map((w) => w.c))].sort(), ['orders', 'payments'], 'hanya transaksi & pembayaran');
  assert.deepEqual([p.orders, p.ordersTotal, p.first, p.last], [3, 600000, '2026-12-01', '2026-12-05']);
  const r = await planImport(file, 'outlet-utama', { ...only, from: '2026-12-02', to: '2026-12-04' });
  assert.deepEqual([r.orders, r.ordersTotal, r.outOfRange], [1, 200000, 2], '00:10 WIB tanggal 2 masuk; 23:30 tanggal 1 tidak');
  // sudah ada: transaksi yang dibatalkan & produk yang diubah owner tidak tersentuh
  await db.orders.put({ id: 'kpo-A1', no: 'A1', void: true, source: 'kasirpintar', created_at: '2026-12-01T16:30:00.000Z', outlet_id: 'outlet-utama' } as any);
  await db.orders.put({ id: 'app-1', no: '261205-KK001', created_at: '2026-12-05T04:00:00.000Z', outlet_id: 'outlet-utama' } as any);
  await db.products.put({ id: 'kp-B1', name: 'Nama dari owner', sku: 'BK1', price: 500000 } as any);
  const again = await planImport(file, 'outlet-utama', { importStock: true });
  assert.deepEqual(again.existing, { products: 1, customers: 0, orders: 1 });
  assert.ok(!again.writes.some((w) => w.id === 'kpo-A1' || w.id === 'kp-B1'), 'tidak menimpa');
  assert.equal(again.overlap, 1, 'transaksi yang dicatat langsung di Kasir Buket pada rentang sama diperingatkan');
  const item = (again.writes.find((w) => w.id === 'kpo-A2')!.patch as any).items[0];
  assert.equal(item.product_id, 'kp-B1', 'item tetap tertaut ke produk impor terdahulu lewat kode barang');
  assert.ok((await planImport(file, 'outlet-utama', { importStock: false, overwrite: true })).writes.some((w) => w.id === 'kp-B1'), 'menimpa hanya bila diminta');
  await db.orders.clear(); await db.products.clear();
});

test('v1.19.4: tanggal mulai bekerja → masa kerja, THR proporsional, tautan akun ke baris gaji', () => {
  assert.equal(monthsWorked('2026-09-24', '2026-12-24'), 3);
  assert.deepEqual([tenureText('2026-09-24', '2026-12-24'), tenureText('2025-09-24', '2026-12-24'), tenureText('2024-12-24', '2026-12-24'), tenureText('2026-12-01', '2026-12-24'), tenureText('2027-01-02', '2026-12-24')],
    ['3 bulan', '1 tahun 3 bulan', '2 tahun', 'kurang dari 1 bulan', 'belum mulai']);
  assert.equal(thrOf({ id: 'x', kind: 'pegawai', name: 'A', salary: 1_200_000, start: '2026-09-24' } as CostItem, '2026-12-24'), 300_000, '3 ÷ 12 × 1.200.000');
  const rows = [{ id: 'c1', kind: 'pegawai', name: 'Putri' }, { id: 'c2', kind: 'pegawai', name: 'Iin', user_id: 'u9' }] as CostItem[];
  const users = [{ id: 'u1', name: 'Putri Ayu' }, { id: 'u2', name: 'Putri Sari' }, { id: 'u9', name: 'Iin' }];
  assert.equal(pegawaiOf(users[0], users, rows)?.id, 'c1');
  assert.equal(pegawaiOf(users[1], users, rows), undefined, 'nama depan sama: baris gaji milik akun yang lebih dulu');
  assert.equal(pegawaiOf(users[2], users, rows)?.id, 'c2');
});
