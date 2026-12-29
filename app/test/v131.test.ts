// v1.31: DP minimal diatur owner: nominal per transaksi, persen, atau tidak wajib.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DP_RULE, dpAwal, dpPilihan, dpRuleOf, minDownPayment } from '../src/lib/dp.ts';
import { priceItem, type CatalogProduct } from '../src/lib/catalog.ts';
import { parseOrder } from '../src/lib/parse-order.ts';
import type { OrderItem } from '../src/lib/types.ts';

const it = (price: number, p: Partial<OrderItem> = {}): OrderItem => ({ name: 'x', qty: 1, price, cost: 0, discount: 0, ...p });
const nominal = dpRuleOf({ dp_cara: 'nominal', dp_nominal: 100000, dp_min_percent: 50 });

test('pengaturan lama tetap 50% mulai Rp 300.000; angka tidak sah memakai bawaan', () => {
  assert.deepEqual(dpRuleOf(undefined), DEFAULT_DP_RULE);
  assert.deepEqual(dpRuleOf({ dp_min_percent: 50 }), DEFAULT_DP_RULE);
  assert.deepEqual(dpRuleOf({ dp_cara: 'lain' as 'persen', dp_min_percent: 0, dp_nominal: 0, dp_threshold: -1 }), DEFAULT_DP_RULE);
  assert.equal(dpRuleOf({ dp_min_percent: 150 }).percent, 100);
  assert.equal(dpRuleOf({ dp_threshold: 0 }).threshold, 0);
});

test('nominal: Rp 100.000 per transaksi, tidak bertambah menurut jumlah buket, tidak melebihi nilai buket', () => {
  assert.equal(minDownPayment([it(600000)], nominal).min, 100000);
  assert.equal(minDownPayment([it(600000), it(350000, { qty: 3 })], nominal).min, 100000);
  assert.equal(minDownPayment([it(299999)], nominal).min, 0, 'di bawah batas tidak wajib');
  assert.equal(minDownPayment([it(300000)], { ...nominal, nominal: 400000 }).min, 300000);
  // batas 0 = semua buket, tetapi add-on tidak pernah memicu DP wajib
  assert.equal(minDownPayment([it(80000)], { ...nominal, threshold: 0 }).min, 80000);
  assert.equal(minDownPayment([it(80000, { type: 'addon' })], { ...nominal, threshold: 0 }).min, 0);
});

test('bebas: DP tidak diwajibkan; persen lain mengikuti pengaturan', () => {
  assert.equal(minDownPayment([it(900000)], { ...nominal, cara: 'bebas' }).min, 0);
  assert.equal(minDownPayment([it(600000)], dpRuleOf({ dp_min_percent: 30 })).min, 180000);
});

test('isian awal tetap persen dari total; pilihan cepat = minimal dan persen', () => {
  assert.equal(dpAwal(600000, 100000, nominal), 300000);
  assert.deepEqual(dpPilihan(600000, 100000, nominal), [100000, 300000]);
  assert.deepEqual(dpPilihan(100000, 100000, nominal), [], 'minimal = total: bayar lunas, tanpa pilihan');
  assert.deepEqual(dpPilihan(600000, 300000, DEFAULT_DP_RULE), []);
  assert.deepEqual(dpPilihan(200000, 100000, nominal), [100000]);
});

test('buket uang dengan bunga sebagai add-on per ukuran: harga Kasir, dan pesan pelanggan memilih jumlah yang disebut saja', () => {
  const uang = (jumlah: number, price: number, a: number, b: number): CatalogProduct => ({ id: `u${jumlah}`, name: `Hand Bouquet Cello Uang ${jumlah} lembar`, price, active: true, catalog: { list: '2611', group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet', bahan: 'Cello', varian: 'Uang', jumlah, satuan: 'lembar', uang: true, wajib: [], plastik: 0, row: jumlah, opsional: [{ name: 'Bunga 3 kuntum', price: a, kasir: true }, { name: 'Bunga 6 kuntum', price: b, kasir: true }] } });
  const ps = [uang(30, 100000, 15000, 30000), uang(50, 250000, 0, 0)];
  const harga = (p: CatalogProduct, x: string[]) => priceItem(p.catalog!, p.price, { opsional: x }, { kasir: true });
  assert.deepEqual([[], ['Bunga 3 kuntum'], ['Bunga 6 kuntum']].map((x) => harga(ps[0], x).unit), [100000, 115000, 130000]);
  assert.equal(harga(ps[1], ['Bunga 6 kuntum']).unit, 250000);
  assert.ok(harga(ps[1], ['Bunga 6 kuntum']).spec.includes('+ Bunga 6 kuntum'), 'yang gratis tetap tertulis di tiket perangkai');
  const baca = (t: string) => { const r = parseOrder(t, ps); return [r.candidates.map((p) => p.catalog!.jumlah), r.choice.opsional]; };
  assert.deepEqual(baca('buket uang 30 lembar pakai bunga 3 kuntum'), [[30], ['Bunga 3 kuntum']]);
  assert.deepEqual(baca('bunga 6 kuntum buket uang 50 lembar'), [[50], ['Bunga 6 kuntum']]);
  assert.deepEqual(baca('buket uang 30 lembar'), [[30], undefined]);
});
