// v1.14: kartu ucapan 55 × 91 mm (tata letak teks, template), isian SKU daftar harga dari halaman Produk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseXlsxGrid } from '../src/lib/sheet.ts';
import { buildCatalogProduct, carryOver, catalogId, catalogOptions, currentList, draftOf, isPembeda, parsePriceList, productsFromRows, skuPrice, type CatalogProduct } from '../src/lib/catalog.ts';
import { cardSizeMm, cardTemplates, layoutCardText, meanLuminance, mmToPx, ptToPx, textColorFor } from '../src/lib/card.ts';

const buf = fs.readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
const { rows } = parsePriceList(await parseXlsxGrid(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
const all = productsFromRows(rows, '2612').products.map((p) => ({ ...p, active: true }));
const NOW = new Date('2026-12-05T03:00:00Z');

test('ukuran kartu 300 DPI: 55 mm = 650 px, 91 mm = 1075 px; 12 pt = 50 px; mendatar = 91 × 55', () => {
  assert.deepEqual([mmToPx(55), mmToPx(91)], [650, 1075]);
  assert.equal(Math.round(ptToPx(12)), 50);
  assert.deepEqual(cardSizeMm({ orientation: 'mendatar' }), { w: 91, h: 55 });
  const t = cardTemplates({ templates: [{ id: 't2', name: 'Pink Saya', image: 'data:x', box: { top: 30, bottom: 30, side: 10 } }] });
  assert.deepEqual(t.map((x) => x.name), ['Klasik', 'Pink Saya', 'Elegan'], '3 slot: bawaan ditimpa isian owner per slot');
  assert.equal(t[1].font, 'italic', 'kolom yang tidak diisi owner tetap bawaan');
  assert.deepEqual(cardTemplates(null).map((x) => x.id), ['t1', 't2', 't3']);
});

test('teks kartu: dibungkus per kata, baris baru dipertahankan, huruf diperkecil sampai muat; kata panjang dipecah', () => {
  const measure = (px: number, s: string) => s.length * px * 0.5; // huruf selebar 0,5 em
  const short = layoutCardText('Selamat ulang tahun!', 500, 600, measure, { maxPx: 50, minPx: 25 });
  assert.deepEqual([short.px, short.lines], [50, ['Selamat ulang tahun!']], '20 huruf × 25 px = 500 px: muat satu baris pada ukuran maksimal');
  const two = layoutCardText('Happy graduation, Rina!\nDari: Ibu', 500, 600, measure, { maxPx: 50, minPx: 25 });
  assert.deepEqual(two.lines, ['Happy graduation,', 'Rina!', 'Dari: Ibu']);
  const long = layoutCardText('kata '.repeat(120).trim(), 500, 600, measure, { maxPx: 50, minPx: 10 });
  assert.ok(long.fits && long.px < 50, `120 kata diperkecil ke ${long.px} px`);
  assert.ok(long.lines.length * long.lineHeight <= 600, 'Σ baris × tinggi baris ≤ tinggi area');
  assert.ok(long.lines.every((l) => measure(long.px, l) <= 500));
  const word = layoutCardText('x'.repeat(80), 500, 600, measure, { maxPx: 50, minPx: 25 });
  assert.ok(word.lines.length > 1 && word.lines.every((l) => measure(word.px, l) <= 500), 'kata 80 huruf dipecah per huruf');
});

test('produk baru dari halaman Produk: ID & nama sama dengan rumus impor, baris setelah SKU terakhir grupnya', () => {
  assert.equal(currentList(all, NOW), '2612');
  const d = { ...draftOf(), jenis: 'Hand Bouquet', bahan: 'Jute', levels: ['Mawar', '', ''], jumlah: 12, harga: 150000, wajib: [{ name: 'Lace', price: 20000 }], opsional: [{ name: 'Kartu premium', price: 10000 }], plastik: 3000 };
  const r = buildCatalogProduct(d, all, undefined, NOW);
  assert.deepEqual(r.errors, []);
  assert.equal(r.id, catalogId('2612', { jenis: 'Hand Bouquet', bahan: 'Jute', varian: 'Mawar', jumlah: 12, wajib: [{ name: 'Lace', price: 20000 }] }));
  assert.equal(r.product.name, 'Hand Bouquet Jute Mawar 12 tangkai');
  assert.equal(r.product.catalog.group, 'Hand Bouquet · Jute');
  const jute = all.filter((p) => p.catalog.group === 'Hand Bouquet · Jute');
  assert.equal(r.product.catalog.row, Math.max(...jute.map((p) => p.catalog.row!)) + 0.01);
  assert.equal(r.category.id, 'cat-pl-hand-bouquet');
  assert.equal(isPembeda(r.product.catalog, all), false, 'Mawar 12 tidak punya varian kembar');
  assert.equal(skuPrice(r.product as CatalogProduct, all), 150000, 'Lace tanpa varian kembar tidak ditagih: harga = harga dasar 150.000');
  // kombinasi yang sudah ada ditolak; Thumbelina 10 + Lace sudah ada
  const dup = buildCatalogProduct({ ...d, levels: ['Thumbelina', '', ''], jumlah: 10, wajib: [{ name: 'Lace', price: 20000 }] }, all, undefined, NOW);
  assert.match(dup.errors[0], /sudah ada: Hand Bouquet Jute Thumbelina 10 tangkai \+ Lace/);
  // tanpa add-on wajib dengan kunci sama: nama SKU ber-add-on lain tetap, SKU baru tanpa akhiran
  assert.match(buildCatalogProduct({ ...d, levels: ['Thumbelina', '', ''], jumlah: 10, wajib: [] }, all, undefined, NOW).errors[0], /sudah ada: Hand Bouquet Jute Thumbelina 10 tangkai$/);
  // grup baru: baris setelah seluruh daftar; jenis wajib; harga wajib
  const fresh = buildCatalogProduct({ ...d, jenis: 'Buket Snack', bahan: 'Box', levels: ['Coklat', '', ''] }, all, undefined, NOW);
  assert.equal(fresh.product.catalog.row, Math.floor(Math.max(...all.map((p) => p.catalog.row!))) + 1);
  assert.deepEqual(buildCatalogProduct({ ...d, jenis: '', harga: 0 }, all, undefined, NOW).errors, ['Jenis buket wajib diisi', 'Harga dasar wajib diisi']);
  // satuan lembar = buket uang
  assert.equal(buildCatalogProduct({ ...d, levels: ['Uang Baru', '', ''], satuan: 'lembar' }, all, undefined, NOW).product.catalog.uang, true);
});

test('ubah SKU: ID, versi & baris tetap; isian bolak-balik draftOf → buildCatalogProduct identik; impor berikutnya tetap membawa foto', () => {
  const p = all.find((x) => x.name === 'Papan Ucapan Bloombox 25 cm Cutting Sticker XL Full Bunga 18 tangkai')!;
  const same = buildCatalogProduct(draftOf(p), all, p, NOW);
  assert.deepEqual(same.errors, []);
  assert.equal(same.id, p.id);
  assert.equal(same.product.name, p.name);
  assert.deepEqual({ ...same.product.catalog }, { ...p.catalog });
  assert.deepEqual(draftOf(p).levels, ['25 cm', 'Cutting Sticker XL', 'Full Bunga']);
  const up = buildCatalogProduct({ ...draftOf(p), harga: 999000, levels: ['25 cm', 'Cutting Sticker XL', 'Full Bunga Premium'] }, all, p, NOW);
  assert.equal(up.id, p.id);
  assert.equal(up.product.catalog.row, p.catalog.row);
  // impor template berikutnya: ID dihitung dari isi baru, foto SKU yang diubah tetap ikut
  const edited = { ...p, ...up.product, photo: 'data:foto' };
  const next = productsFromRows([{ row: 1, jenis: 'Papan Ucapan', bahan: 'Bloombox', varian: '25 cm · Cutting Sticker XL · Full Bunga Premium', jumlah: 18, satuan: 'tangkai', harga: 999000, wajib: [], opsional: [], plastik: 0 }], '2701').products;
  assert.notEqual(next[0].id.slice(7), p.id.slice(7));
  assert.equal(carryOver(next, [edited])[0].photo, 'data:foto');
});

test('pilihan dropdown bertingkat: jenis → bahan → varian › sub varian; add-on dengan harga tersering', () => {
  const o0 = catalogOptions(all, { jenis: '', bahan: '', levels: ['', '', ''] });
  assert.ok(o0.jenis.includes('Hand Bouquet') && o0.jenis.includes('Round Bouquet') && o0.jenis.length === 6);
  const o1 = catalogOptions(all, { jenis: 'Hand Bouquet', bahan: '', levels: ['', '', ''] });
  assert.deepEqual(o1.bahan, ['Cello', 'Jute', 'Karton △ Butterfly', 'Karton ◯', 'Doff Texture']);
  const o2 = catalogOptions(all, { jenis: 'Papan Ucapan', bahan: 'Bloombox', levels: ['25 cm', 'Biasa XL', ''] });
  assert.deepEqual(o2.levels[0], ['25 cm', '15cm']);
  assert.deepEqual(o2.levels[1], ['Cutting Sticker XL', 'Cutting Sticker L', 'Biasa XL', 'Biasa L']);
  assert.deepEqual(o2.levels[2], ['Full Bunga', 'Plus Edelweiss']);
  const lace = o2.addons.find((a) => a.name === 'Lace');
  assert.equal(lace?.price, 20000);
  assert.equal(o2.addons.find((a) => a.name === 'Bunga 3 kuntum')?.price, 0, 'v1.20: bunga buket uang sudah termasuk harga');
});

test('warna teks otomatis dari latar unggahan: L = 0,2126 R + 0,7152 G + 0,0722 B; L ≥ 0,5 → teks gelap', () => {
  const px = (r: number, g: number, b: number) => Array.from({ length: 64 }, (_, i) => [r, g, b, 255][i % 4]);
  const krem = meanLuminance(px(233, 216, 196)); // (0,2126×233 + 0,7152×216 + 0,0722×196) ÷ 255 = 218,17 ÷ 255 = 0,856
  assert.ok(Math.abs(krem - 0.8556) < 0.0005, `krem L = ${krem.toFixed(3)}`);
  assert.equal(textColorFor(krem), '#3b1f36');
  assert.equal(textColorFor(meanLuminance(px(74, 37, 69))), '#fdf6e8', 'ungu tua L = 0,185 → teks terang');
});
