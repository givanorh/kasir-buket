import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonLines, addonPrices, EMPTY_PICK, inCheckout, inKatalog } from '../src/lib/addons';
import { cartTotals } from '../src/lib/calc';

const selip = { id: 'pr-selip', name: 'Selip Uang', price: 1000, cost: 300, unit: 'lembar' };

test('v1.23: add-on buatan owner ikut ke baris transaksi dengan ID, harga, dan HPP produknya', () => {
  const pick = { ...EMPTY_PICK, kartu: true, lain: { 'pr-selip': 20, 'pr-hapus': 3 } };
  const lines = addonLines(pick, addonPrices(), false, [selip]);
  assert.deepEqual(lines.map((l) => [l.product_id, l.name, l.qty, l.price, l.cost, l.type]), [['addon-kartu', 'Kartu ucapan', 1, 5000, 0, 'addon'], ['pr-selip', 'Selip Uang', 20, 1000, 300, 'addon']], 'add-on yang sudah dihapus tidak ditagih');
  assert.equal(cartTotals(lines).total, 25000);
  assert.deepEqual(addonLines({ ...EMPTY_PICK, lain: { 'pr-selip': 0 } }, addonPrices(), false, [selip]), []);
  assert.deepEqual(EMPTY_PICK.lain, {}, 'pilihan kosong tidak ikut berubah');
});

test('v1.23: tempat tampil add-on; data lama (kosong) tetap di katalog', () => {
  const f = (type: 'addon' | 'buket', tampil?: 'checkout' | 'katalog' | 'keduanya') => [inCheckout({ type, tampil }), inKatalog({ type, tampil })];
  assert.deepEqual([f('addon'), f('addon', 'katalog'), f('addon', 'checkout'), f('addon', 'keduanya')], [[false, true], [false, true], [true, false], [true, false]], 'v1.27: keduanya = kartu Add-on, bukan kartu sendiri');
  assert.deepEqual([f('buket'), f('buket', 'checkout')], [[false, true], [false, true]], 'hanya berlaku untuk produk jenis add-on');
});
