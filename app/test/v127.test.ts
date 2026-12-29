// v1.27: add-on bisa dibeli satuan lewat satu kartu "Add-on" di Kasir, dan tetap ada di pembayaran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonOptions, addonPrices, defaultPlastikQty, inCheckout, inKatalog, satuanLines } from '../src/lib/addons';
import { cartTotals } from '../src/lib/calc';
import { minDownPayment } from '../src/lib/dp';

const stiker = { id: 'pr-stiker', name: 'Pita + Cutting Sticker', price: 15000, cost: 4000, unit: undefined };
const opsi = addonOptions(addonPrices({ kartu: 5000 }), [stiker]);
const satu = (id: string) => opsi.find((o) => o.id === id);

test('isi kartu Add-on: bawaan berharga + buatan owner; harga 0 dan tingkat kedua kain tile tidak dijual satuan', () => {
  assert.equal(satu('pr-stiker')?.price, 15000);
  assert.equal(satu('addon-tile')?.price, 25000);
  assert.ok(satu('addon-plastik') && satu('addon-kartu') && satu('addon-bonekaWisuda'));
  for (const id of ['addon-pita', 'addon-edelweiss', 'addon-tileAtas']) assert.equal(satu(id), undefined, id);
  assert.ok(opsi.every((o) => o.price > 0 && o.group));
  assert.equal(new Set(opsi.map((o) => o.id)).size, opsi.length);
});

test('beli satuan: cutting sticker 2 × 15.000 + kupu-kupu kecil 3 × 1.000 (tanpa jatah gratis) = 33.000', () => {
  const l = satuanLines(opsi, { 'pr-stiker': 2, 'addon-kupu': 3, 'addon-tile': 0 });
  assert.deepEqual(l.map((x) => [x.product_id, x.qty, x.price, x.cost, x.type]), [['pr-stiker', 2, 15000, 4000, 'addon'], ['addon-kupu', 3, 1000, 0, 'addon']]);
  assert.equal(cartTotals(l).total, 33000);
  assert.equal(minDownPayment(l).min, 0, 'add-on tidak memicu DP wajib');
});

test('plastik satuan di keranjang tidak ditagih dua kali oleh plastik otomatis', () => {
  const buket = { product_id: 'b', qty: 2, price: 380000, base_price: 380000, type: 'buket' as const };
  const plastik = { product_id: 'addon-plastik', qty: 1, price: 5000, type: 'addon' as const };
  assert.equal(defaultPlastikQty([buket]), 2);
  assert.equal(defaultPlastikQty([buket, plastik]), 1);
  assert.equal(defaultPlastikQty([buket, { ...plastik, qty: 5 }]), 0);
});

test('add-on checkout & keduanya masuk kartu Add-on, tidak lagi menjadi kartu sendiri', () => {
  const f = (tampil?: 'checkout' | 'katalog' | 'keduanya') => [inCheckout({ type: 'addon', tampil }), inKatalog({ type: 'addon', tampil })];
  assert.deepEqual([f(), f('katalog'), f('checkout'), f('keduanya')], [[false, true], [false, true], [true, false], [true, false]]);
});
