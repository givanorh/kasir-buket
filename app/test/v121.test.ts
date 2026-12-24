import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogProduct, carryOver, cascade, catalogItem, draftOf, formatAddons, parseAddons, parsePriceList, priceItem, productsFromRows, stepTitle, templateGrid, type Addon, type CatalogInfo, type CatalogProduct } from '../src/lib/catalog';
import { nextQuestion, parseOrder } from '../src/lib/parse-order';

const ed = (price: number, cost: number): Addon[] => [{ name: 'Edelweiss', price, kasir: true, cost }];
let row = 1;
const P = (varian: string, jumlah: number, price: number, extra: Partial<CatalogInfo> = {}, cost = 0): CatalogProduct => ({
  id: `pl2611-${row}`, name: `Round Bouquet Cello ${varian.replace(' · ', ' ')}${jumlah ? ` ${jumlah} tangkai` : ''}`, price, cost, active: true,
  catalog: { list: '2611', group: 'Round Bouquet · Cello', jenis: 'Round Bouquet', bahan: 'Cello', varian, jumlah: jumlah || undefined, satuan: jumlah ? 'tangkai' : undefined, wajib: [], opsional: [], plastik: 5000, row: row++, ...extra },
});
const items = [
  P('Biasa · Bunga', 20, 250000), P('Biasa · Money Flower', 20, 140000, { satuan: 'lembar', uang: true }), P('Biasa · Boneka', 0, 75000),
  P('Biasa · Satin', 5, 80000, { opsional: ed(50000, 1000) }, 7000), P('Biasa · Satin', 20, 320000, { opsional: ed(100000, 2000) }, 9000),
  P('Kriwil · Satin', 5, 160000, { opsional: ed(50000, 1000) }, 8000), P('Kriwil · Satin', 20, 440000, { opsional: ed(100000, 2000) }, 9500),
];

test('v1.21: bentuk buket dipilih lebih dulu, lalu jenis, lalu jumlah tangkai, masing-masing berjudul', () => {
  let r = cascade(items, []);
  assert.deepEqual(r.steps.map((s) => [s.title, s.options.map((o) => o.value)]), [['Bentuk buket', ['Biasa', 'Kriwil']]]);
  r = cascade(items, ['Biasa', 'Satin']);
  assert.deepEqual(r.steps.filter((s) => s.show).map((s) => s.title), ['Bentuk buket', 'Jenis buket', 'Jumlah tangkai']);
  assert.deepEqual(r.steps[1].options.map((o) => o.value), ['Bunga', 'Money Flower', 'Boneka', 'Satin']);
  r = cascade(items, ['Kriwil', '', '20 tangkai']);
  assert.equal(r.product?.price, 440000);
  assert.deepEqual(r.steps.filter((s) => s.show).map((s) => [s.title, s.value]), [['Bentuk buket', 'Kriwil'], ['Jenis buket', 'Satin'], ['Jumlah tangkai', '20 tangkai']], 'jenis tunggal pada Kriwil tetap terlihat');
  assert.equal(cascade(items, ['Biasa', 'Money Flower']).steps[2].title, 'Jumlah lembar uang');
});

test('v1.21: judul tingkat grup tanpa bentuk buket', () => {
  const hand = { ...P('Mawar', 5, 50000), }; hand.catalog = { ...hand.catalog!, group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet' };
  const papan = P('25 cm · Biasa XL · Full Bunga', 18, 300000); papan.catalog = { ...papan.catalog!, jenis: 'Papan Ucapan' };
  assert.deepEqual([stepTitle(hand, 0, ['Mawar', 'Lily'], [hand]), stepTitle(hand, 1, ['5 tangkai'], [hand]), stepTitle(hand, 2, ['', 'Lace'], [hand])], ['Jenis buket', 'Jumlah tangkai', 'Pelengkap']);
  assert.deepEqual([0, 1, 3].map((k) => stepTitle(papan, k, k ? ['Biasa XL'] : ['25 cm', '15cm'], [papan])), ['Ukuran', 'Varian', 'Jumlah tangkai']);
  assert.ok(cascade([hand], []).steps.every((s) => !s.show), 'satu pilihan tanpa bentuk tetap disembunyikan');
});

test('v1.21: edelweiss opsional di Kasir memakai harga & modal SKU itu; opsional lain tetap khusus halaman pelanggan', () => {
  const s20 = items[4], it = catalogItem(s20, { opsional: ['Edelweiss'] }, 1, { kasir: true });
  assert.deepEqual([it.price, it.base_price, it.cost, it.spec], [420000, 320000, 11000, ['+ Edelweiss']]);
  assert.deepEqual(it.parts, [{ label: 'Edelweiss', amount: 100000, kind: 'opsional' }]);
  assert.equal(catalogItem(s20, {}, 1, { kasir: true }).price, 320000, 'tanpa edelweiss = harga daftar');
  const lain = P('Biasa · Bunga', 15, 200000, { opsional: [{ name: 'Edelweiss + Tile', price: 50000 }] });
  assert.equal(priceItem(lain.catalog!, lain.price, { opsional: ['Edelweiss + Tile'] }, { kasir: true }).unit, 200000);
});

test('v1.21: penanda kasir & modal bertahan di template Excel, editor varian, dan impor versi baru', () => {
  assert.deepEqual(parseAddons('Edelweiss=50000 [kasir, modal 1.000]; Lace=20000'), [{ name: 'Edelweiss', price: 50000, kasir: true, cost: 1000 }, { name: 'Lace', price: 20000 }]);
  assert.equal(formatAddons([...ed(50000, 1000), { name: 'Lace', price: 20000 }]), 'Edelweiss=50000 [kasir, modal 1000]; Lace=20000');
  const grid = templateGrid(items).map((r) => r.map(String));
  const back = productsFromRows(parsePriceList(grid).rows, '2701').products;
  assert.deepEqual(back.map((p) => [p.catalog.varian, p.price, p.catalog.opsional]), items.map((p) => [p.catalog!.varian, p.price, p.catalog!.opsional]));
  assert.deepEqual(carryOver(back, items).map((p) => p.cost), items.map((p) => p.cost), 'HPP ikut pindah ke versi baru');
  const b = buildCatalogProduct({ ...draftOf(items[3]), harga: 85000 }, items, items[3]);
  assert.deepEqual([b.errors, b.product.name, b.product.catalog.opsional], [[], 'Round Bouquet Cello Biasa Satin 5 tangkai', ed(50000, 1000)]);
});

test('v1.21: pesan pelanggan "kriting" memilih bentuk Kriwil; tanpa bentuk ditanya bentuknya', () => {
  assert.deepEqual(parseOrder('round bouquet kriting satin 20 tangkai', items).candidates.map((p) => p.price), [440000]);
  const q = nextQuestion(parseOrder('round bouquet satin 5 tangkai', items).candidates)!;
  assert.deepEqual([q.level, q.options], [0, ['Biasa', 'Kriwil']]);
});
