import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonHigh, addonLines, addonPrices, defaultPlastikQty, EMPTY_PICK } from '../src/lib/addons';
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
  assert.equal(pr.kartu, 3000); assert.equal(pr.pita, 5000); assert.equal(pr.bunga, 25000, 'nilai tidak sah (negatif) memakai bawaan');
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

test('v1.19.1: daftar harga add-on toko (bawaan), tingkat harga 300 rb, kupu-kupu kecil 2 pcs gratis', () => {
  const pr = addonPrices();
  assert.deepEqual([pr.bungaPremium, pr.bungaBiasa, pr.kartu, pr.hologram, pr.mahkotaK, pr.mahkotaB, pr.glitter], [15000, 10000, 5000, 10000, 30000, 50000, 1000]);
  assert.deepEqual([pr.tile, pr.tileAtas, pr.bunga, pr.bungaAtas, pr.kupu, pr.kupuB, pr.celloKilat, pr.celloBening], [25000, 50000, 25000, 50000, 1000, 2500, 7000, 6000]);
  assert.deepEqual([pr.bonekaPolos, pr.bonekaTentara, pr.bonekaPerawat, pr.bonekaWisuda], [30000, 85000, 50000, 45000]);
  const low = [{ price: 300000, base_price: 300000, type: 'buket' as const }];
  const high = [{ price: 300001, base_price: 300001, type: 'buket' as const }];
  assert.equal(addonHigh(low), false, 'tepat 300.000 termasuk tingkat bawah ("di bawah 300k")');
  assert.equal(addonHigh(high), true);
  const pick = { ...EMPTY_PICK, tile: 1, bunga: 2, kupu: 5, kupuB: 2, glitter: 10, bungaPremium: 3, bonekaTentara: 1 };
  const a = addonLines(pick, pr, false).map((l) => [l.name, l.qty, l.price]);
  assert.deepEqual(a, [['Bunga premium', 3, 15000], ['Glitter', 10, 1000], ['Kain tile', 1, 25000], ['Bunga tempel', 2, 25000], ['Kupu-kupu kecil (gratis)', 2, 0], ['Kupu-kupu kecil', 3, 1000], ['Kupu-kupu besar', 2, 2500], ['Boneka tentara', 1, 85000]]);
  const h = addonLines(pick, pr, true).map((l) => [l.name, l.price]);
  assert.deepEqual(h.filter((x) => /tile|tempel/i.test(String(x[0]))), [['Kain tile', 50000], ['Bunga tempel', 50000]]);
  const t = cartTotals(addonLines(pick, pr, false));
  // 3×15.000 + 10×1.000 + 25.000 + 2×25.000 + 0 + 3×1.000 + 2×2.500 + 85.000
  assert.equal(t.total, 45000 + 10000 + 25000 + 50000 + 3000 + 5000 + 85000);
  assert.deepEqual(addonLines({ ...EMPTY_PICK, kupu: 2 }, pr).map((l) => [l.qty, l.price]), [[2, 0]], 'kupu-kupu kecil 2 pcs gratis seluruhnya');
});
