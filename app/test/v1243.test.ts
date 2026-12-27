// v1.24.3: istilah "tangkai" menjadi "kuntum"; data, pencarian, daftar harga, dan pesan pelanggan yang masih memakai "tangkai" tetap dikenali.
import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogId, draftOf, filterHit, levelsOf, parsePriceList, productsFromRows, searchText, stepTitle, templateGrid, unitLabel, type CatalogProduct } from '../src/lib/catalog';
import { compositionSpec } from '../src/lib/composition';
import { parseOrder } from '../src/lib/parse-order';

const grid = (satuan: string, jumlah = 'Jumlah') => [
  ['Jenis', 'Bahan', 'Varian', jumlah, 'Satuan', 'Harga Dasar'],
  ['Round Bouquet', 'Cello', 'Bunga', '20', satuan, '250000'],
  ['Hand Bouquet', 'Cello', 'Uang', '20', 'lembar', '90000'],
];
const make = (satuan: string, jumlah?: string) => productsFromRows(parsePriceList(grid(satuan, jumlah)).rows, '2612').products as CatalogProduct[];

test('daftar harga lama (tangkai) dan baru (kuntum) menghasilkan SKU, ID, nama, dan harga yang sama', () => {
  const a = make('tangkai', 'Tangkai'), b = make('kuntum', 'Kuntum');
  assert.deepEqual(a, b);
  assert.deepEqual(b.map((p) => [p.name, p.price, p.catalog!.satuan]), [['Round Bouquet Cello Bunga 20 kuntum', 250000, 'kuntum'], ['Hand Bouquet Cello Uang 20 lembar', 90000, 'lembar']]);
  assert.equal(b[0].id, catalogId('2612', { jenis: 'Round Bouquet', bahan: 'Cello', varian: 'Bunga', jumlah: 20, wajib: [] }), 'ID tidak bergantung pada satuan');
  assert.deepEqual(templateGrid(b).slice(1).map((r) => r[4]), ['kuntum', 'lembar']);
});

test('rekaman dari perangkat versi lama (satuan "tangkai") tampil sebagai kuntum dan tetap bisa dicari dengan kedua kata', () => {
  const p = make('kuntum')[0];
  const lama = { ...p, name: 'Round Bouquet Cello Bunga 20 tangkai', catalog: { ...p.catalog!, satuan: 'tangkai' as unknown as 'kuntum' } };
  assert.equal(unitLabel(lama.catalog), '20 kuntum');
  assert.deepEqual(levelsOf(lama), ['Bunga', '20 kuntum', '']);
  assert.equal(stepTitle(lama, 1, ['20 kuntum'], [lama]), 'Jumlah kuntum');
  assert.equal(draftOf(lama).satuan, 'kuntum');
  for (const x of [lama, p]) for (const q of ['bunga 20 tangkai', 'Bunga 20 Kuntum']) assert.ok(filterHit(x, q), `${x.name} ← ${q}`);
  assert.equal(searchText('20 Tangkai'), '20 kuntum');
  assert.deepEqual(compositionSpec([{ name: 'Mawar', qty: 10, unit: 'tangkai' }]), ['10 kuntum Mawar']);
});

test('pesan pelanggan: tangkai, tgk, batang, dan kuntum dibaca sama', () => {
  const items = make('kuntum');
  for (const w of ['tangkai', 'tgk', 'batang', 'kuntum']) assert.deepEqual(parseOrder(`round bouquet 20 ${w}`, items).candidates.map((p) => p.price), [250000], w);
});
