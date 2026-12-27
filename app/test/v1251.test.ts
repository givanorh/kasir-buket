// v1.25.1: Kriwil/Biasa dipilih di awal pada bahan mana pun yang punya varian Kriwil, tanpa mengubah data varian lain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cascade, pathOf, stepTitle, type CatalogProduct } from '../src/lib/catalog';
import { narrow, nextQuestion } from '../src/lib/parse-order';

let row = 0;
const mk = (bahan: string, varian: string, jumlah: number, price: number, jenis = 'Hand Bouquet'): CatalogProduct => ({
  id: `${bahan}-${varian}-${jumlah}`, name: `${jenis} ${bahan} ${varian} ${jumlah}`, price, active: true,
  catalog: { list: '2611', group: `${jenis} · ${bahan}`, jenis, bahan, varian, jumlah, satuan: 'kuntum', wajib: [], opsional: [], plastik: 0, row: ++row },
});
const items = [
  mk('Cello', 'Bunga Biasa', 3, 50000), mk('Cello', 'Bunga Thumbelina', 10, 200000), mk('Cello', 'Bunga Thumbelina', 5, 135000), mk('Cello', 'Kriwil · Bunga Thumbelina', 8, 150000),
  mk('Cello', 'Bunga Thumbelina', 15, 250000), mk('Jute', 'Thumbelina', 10, 180000), mk('Jute', 'Mawar', 12, 190000),
];
const titles = (sel: string[]) => cascade(items, sel).steps.filter((s) => s.show).map((s) => s.title);
const opts = (sel: string[], k: number) => cascade(items, sel).steps[k].options.map((o) => o.value);

test('Cello punya varian Kriwil: Bahan › Bentuk buket › Jenis buket › Jumlah kuntum', () => {
  assert.deepEqual(titles(['Cello']), ['Bahan', 'Bentuk buket']);
  assert.deepEqual(opts(['Cello'], 1), ['Biasa', 'Kriwil']);
  assert.deepEqual(opts(['Cello', 'Biasa'], 2), ['Bunga Biasa', 'Bunga Thumbelina']);
  assert.deepEqual(titles(['Cello', 'Biasa', 'Bunga Thumbelina']), ['Bahan', 'Bentuk buket', 'Jenis buket', 'Jumlah kuntum']);
  const k = cascade(items, ['Cello', 'Kriwil']);
  assert.equal(k.product?.id, 'Cello-Kriwil · Bunga Thumbelina-8');
  assert.deepEqual(k.steps.filter((s) => s.show).map((s) => s.title), ['Bahan', 'Bentuk buket', 'Jenis buket'], 'jenis tetap ditampilkan setelah bentuk');
});

test('bahan tanpa varian Kriwil tidak menanyakan bentuk', () => {
  assert.deepEqual(titles(['Jute']), ['Bahan', 'Jenis buket']);
});

test('jumlah kuntum urut dari kecil ke besar', () => {
  assert.deepEqual(opts(['Cello', 'Biasa', 'Bunga Thumbelina'], 3), ['5 kuntum', '10 kuntum', '15 kuntum']);
});

test('setiap SKU dapat dibuka lagi lewat jalurnya (ubah item di keranjang)', () => {
  for (const p of items) assert.equal(cascade(items, pathOf(p, items)).product?.id, p.id);
});

test('Round Bouquet yang sudah berawalan Biasa/Kriwil tidak berubah', () => {
  const r = [mk('Cello', 'Biasa · Bunga', 8, 1, 'Round Bouquet'), mk('Cello', 'Kriwil · Satin', 10, 1, 'Round Bouquet')];
  assert.deepEqual(cascade(r, []).steps[0].options.map((o) => o.value), ['Biasa', 'Kriwil']);
  assert.deepEqual(pathOf(r[0], r), ['Biasa', 'Bunga', '8 kuntum', '']);
});

test('/pesan: bentuk ditanyakan sebelum jenis', () => {
  const cello = items.filter((p) => p.catalog!.bahan === 'Cello');
  const q = nextQuestion(cello)!;
  assert.deepEqual(q, { level: 0, options: ['Biasa', 'Kriwil'] });
  assert.equal(stepTitle(cello[0], 0, q.options, cello), 'Bentuk buket');
  const biasa = narrow(cello, 0, 'Biasa');
  assert.equal(biasa.length, 4);
  const q2 = nextQuestion(biasa)!;
  assert.deepEqual(q2.options, ['Bunga Biasa', 'Bunga Thumbelina']);
  assert.equal(stepTitle(biasa[0], q2.level, q2.options, biasa), 'Jenis buket');
  assert.equal(narrow(cello, 0, 'Kriwil').length, 1);
});
