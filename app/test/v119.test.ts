import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonHigh, addonLines, addonPrices, defaultPlastikQty, EMPTY_PICK } from '../src/lib/addons';
import fs from 'node:fs';
import { cascade, catalogItem, isPembeda, parsePriceList, priceItem, productsFromRows, skuPrice, visibleParts, type CatalogInfo, type CatalogProduct } from '../src/lib/catalog';
import { parseXlsxGrid } from '../src/lib/sheet';
import { cartTotals } from '../src/lib/calc';

const jute: CatalogInfo = { list: '2612', group: 'Hand Bouquet · Jute', jenis: 'Hand Bouquet', bahan: 'Jute', varian: 'Thumbelina', jumlah: 10, satuan: 'tangkai',
  wajib: [{ name: 'Lace', price: 20000 }], opsional: [{ name: 'Edelweiss + Tile', price: 50000 }], plastik: 5000 };

test('v1.19.3: add-on wajib tidak ditagih; hanya pembeda varian kembar yang ditagih dan selalu terlihat', () => {
  const k = priceItem({ ...jute }, 380000, { opsional: ['Edelweiss + Tile'] }, { kasir: true });
  assert.equal(k.unit, 380000, 'harga = harga dasar; wajib, opsional & plastik per varian tidak ikut');
  assert.deepEqual([k.parts, k.spec], [[], []]);
  const l = priceItem({ ...jute }, 380000, {}, { kasir: true, pembeda: true });
  assert.equal(l.unit, 400000);
  assert.deepEqual(l.parts.map((p) => [p.label, p.amount, p.show !== false]), [['Lace', 20000, true]], 'pembeda ditagih dan ditulis');
  assert.deepEqual(l.spec, ['+ Lace']);
  const gratis = priceItem({ ...jute, wajib: [{ name: 'Bunga 8 Kuntum', price: 0 }] }, 250000, {}, { kasir: true });
  assert.deepEqual([gratis.unit, gratis.spec], [250000, ['+ Bunga 8 Kuntum']], 'isi gratis tetap petunjuk perangkai');
  const it = catalogItem({ id: 'x', name: 'Jute', price: 380000, catalog: jute }, {}, 2, { kasir: true });
  assert.deepEqual([it.price, it.base_price, it.qty], [380000, 380000, 2]);
});

test('v1.19.3: 69 SKU daftar harga asli: harga tombol = harga dasar = harga struk, kecuali 2 varian Lace', async () => {
  const buf = fs.readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
  const { rows } = parsePriceList(await parseXlsxGrid(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
  const all = productsFromRows(rows, '2612').products as CatalogProduct[];
  assert.equal(all.length, 69);
  const beda: [string, number, number][] = [];
  for (const p of all) {
    const pembeda = isPembeda(p.catalog!, all);
    const it = catalogItem(p, {}, 1, { kasir: true, pembeda });
    assert.equal(it.price, skuPrice(p, all), `${p.name}: tombol = harga satuan`);
    assert.equal(it.price, it.base_price! + visibleParts(it.parts).reduce((s, x) => s + x.amount, 0), `${p.name}: setiap rupiah terlihat`);
    if (it.price !== p.price) beda.push([p.name, p.price, it.price]);
  }
  assert.deepEqual(beda, [['Hand Bouquet Jute Thumbelina 10 tangkai + Lace', 180000, 200000], ['Hand Bouquet Karton ◯ Thumbelina 10 tangkai + Lace', 180000, 200000]]);
  // kasus struk 261224-TK3001: 14 tangkai tertagih 225.000 karena Printilan 25.000 tersembunyi
  const th = all.find((p) => p.name === 'Hand Bouquet Cello Bunga Thumbelina 14 tangkai')!;
  assert.equal(skuPrice(th, all), 200000);
  assert.deepEqual(visibleParts([{ label: 'Printilan', amount: 25000, kind: 'wajib', show: false }, { label: 'Plastik', amount: 0, kind: 'plastik', show: false }]).map((x) => x.label), ['Printilan'],
    'cetak ulang transaksi lama menulis Printilan 25.000; plastik gratis tetap tidak ditulis');
  const step = cascade(all.filter((p) => p.catalog!.group === 'Hand Bouquet · Jute'), []).steps.at(-1)!;
  assert.deepEqual(step.options.map((o) => o.min), [180000, 200000], 'tombol Tanpa Lace 180.000, Lace 200.000');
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
  assert.deepEqual([pr.tile, pr.tileAtas, pr.bunga, pr.bungaL, pr.kupu, pr.kupuB], [25000, 50000, 25000, 50000, 1000, 2500]);
  assert.deepEqual([pr.bonekaPolos, pr.bonekaTentara, pr.bonekaPerawat, pr.bonekaWisuda], [30000, 85000, 50000, 45000]);
  const low = [{ price: 300000, base_price: 300000, type: 'buket' as const }];
  const high = [{ price: 300001, base_price: 300001, type: 'buket' as const }];
  assert.equal(addonHigh(low), false, 'tepat 300.000 termasuk tingkat bawah ("di bawah 300k")');
  assert.equal(addonHigh(high), true);
  const pick = { ...EMPTY_PICK, tile: 1, bunga: 2, bungaL: 1, kupu: 5, kupuB: 2, glitter: 10, bungaPremium: 3, bonekaTentara: 1 };
  const a = addonLines(pick, pr, false).map((l) => [l.name, l.qty, l.price]);
  assert.deepEqual(a, [['Bunga premium', 3, 15000], ['Glitter', 10, 1000], ['Kain tile', 1, 25000], ['Bunga tempel S', 2, 25000], ['Bunga tempel L', 1, 50000], ['Kupu-kupu kecil (gratis)', 2, 0], ['Kupu-kupu kecil', 3, 1000], ['Kupu-kupu besar', 2, 2500], ['Boneka tentara', 1, 85000]]);
  const h = addonLines(pick, pr, true).map((l) => [l.name, l.price]);
  assert.deepEqual(h.filter((x) => /tile|tempel/i.test(String(x[0]))), [['Kain tile', 50000], ['Bunga tempel S', 25000], ['Bunga tempel L', 50000]], 'v1.20: bunga tempel S/L tidak mengikuti harga buket');
  const t = cartTotals(addonLines(pick, pr, false));
  // 3×15.000 + 10×1.000 + 25.000 + 2×25.000 + 50.000 + 0 + 3×1.000 + 2×2.500 + 85.000
  assert.equal(t.total, 45000 + 10000 + 25000 + 50000 + 50000 + 3000 + 5000 + 85000);
  assert.deepEqual(addonLines({ ...EMPTY_PICK, satin: 3 }, pr, true).map((l) => [l.name, l.qty, l.price]), [['Bunga satin', 3, 10000]], 'v1.20: satin 10.000 per tangkai');
  assert.deepEqual(addonLines({ ...EMPTY_PICK, kupu: 2 }, pr).map((l) => [l.qty, l.price]), [[2, 0]], 'kupu-kupu kecil 2 pcs gratis seluruhnya');
});
