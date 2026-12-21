import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonLines, addonPrices, defaultPlastikQty, EMPTY_PICK } from '../src/lib/addons';
import { catalogItem, priceItem, type CatalogInfo } from '../src/lib/catalog';
import { cartTotals } from '../src/lib/calc';

const jute: CatalogInfo = { list: '2612', group: 'Hand Bouquet · Jute', jenis: 'Hand Bouquet', bahan: 'Jute', varian: 'Thumbelina', jumlah: 10, satuan: 'tangkai',
  wajib: [{ name: 'Lace', price: 20000 }], opsional: [{ name: 'Edelweiss + Tile', price: 50000 }], plastik: 5000 };

test('v1.19: mode Kasir — add-on wajib tetap masuk harga tetapi disembunyikan; opsional & plastik per varian tidak dipakai', () => {
  const k = priceItem({ ...jute }, 380000, { opsional: ['Edelweiss + Tile'] }, { kasir: true });
  assert.equal(k.unit, 400000, '380.000 + Lace 20.000; opsional & plastik tidak ikut');
  assert.deepEqual(k.parts.map((p) => [p.label, p.show]), [['Lace', false]]);
  assert.deepEqual(k.spec, ['+ Lace'], 'tiket produksi tetap menulis Lace');
  const old = priceItem({ ...jute }, 380000, { opsional: ['Edelweiss + Tile'] });
  assert.equal(old.unit, 380000 + 20000 + 50000 + 5000, 'halaman pelanggan /pesan tetap aturan lama');
  const it = catalogItem({ id: 'x', name: 'Jute', price: 380000, catalog: jute }, {}, 2, { kasir: true });
  assert.deepEqual([it.price, it.base_price, it.qty], [400000, 380000, 2]);
});

test('v1.19: harga add-on toko, plastik otomatis untuk buket berharga dasar > 300.000, baris add-on masuk total', () => {
  const pr = addonPrices({ kartu: 3000, pita: 5000, tile: 25000, bunga: -1 as any });
  assert.deepEqual(pr, { plastik: 5000, kartu: 3000, pita: 5000, kupu: 0, tile: 25000, bunga: 0 }, 'nilai tidak sah (negatif) memakai bawaan');
  const items = [
    { qty: 2, price: 400000, base_price: 380000, type: 'buket' as const },
    { qty: 1, price: 250000, base_price: 250000, type: 'buket' as const },
    { qty: 1, price: 350000, type: 'jasa' as const },
  ];
  assert.equal(defaultPlastikQty(items), 2, 'hanya buket dengan harga dasar > 300.000 (2 × 380.000)');
  const lines = addonLines({ ...EMPTY_PICK, plastik: 2, kartu: true, pita: 1, pitaWarna: ' merah ', tile: 1 }, pr);
  assert.deepEqual(lines.map((l) => [l.name, l.qty, l.price, l.type]), [['Plastik', 2, 5000, 'addon'], ['Kartu ucapan', 1, 3000, 'addon'], ['Pita merah', 1, 5000, 'addon'], ['Kain tile', 1, 25000, 'addon']]);
  const t = cartTotals([{ name: 'Jute', qty: 2, price: 400000, cost: 0, discount: 0 }, ...lines]);
  assert.equal(t.total, 800000 + 10000 + 3000 + 5000 + 25000);
  assert.deepEqual(addonLines(EMPTY_PICK, pr), [], 'tanpa pilihan = tanpa baris');
});
