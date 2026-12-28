// v1.13: template daftar harga (penulis .xlsx + format datar, uji bolak-balik), foto varian & thumbnail, filter Kasir, pelapor galat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crc32, parseXlsxGrid, unzip, writeXlsx } from '../src/lib/sheet.ts';
import {
  bestSellers, carryOver, filterHit, groupThumb, groupsOf, parseAddons, parsePriceList, photoFrom, photoOf, productsFromRows, skuKey,
  TEMPLATE_GUIDE, TEMPLATE_HEADER, templateGrid,
} from '../src/lib/catalog.ts';
import { errorKey, seenRecently } from '../src/lib/errlog.ts';

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const buf = fs.readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
const { rows } = parsePriceList(await parseXlsxGrid(ab(buf)));
const { products } = productsFromRows(rows, '2612');

test('CRC-32 sesuai nilai baku ("123456789" = CBF43926)', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926');
});

test('template daftar harga: .xlsx tertulis terbaca ulang, format datar menghasilkan 69 SKU identik (ID, harga, add-on, plastik, uang, sewa)', async () => {
  const x = writeXlsx([{ name: 'Daftar Harga', rows: templateGrid(products) }, { name: 'Petunjuk', rows: TEMPLATE_GUIDE }]);
  const files = await unzip(ab(x), () => true);
  assert.ok(files.has('xl/worksheets/sheet1.xml') && files.has('xl/worksheets/sheet2.xml') && files.has('[Content_Types].xml'));
  const grid = await parseXlsxGrid(ab(x));
  assert.deepEqual(grid[0], TEMPLATE_HEADER);
  const back = parsePriceList(grid);
  assert.deepEqual(back.warnings, []);
  const again = productsFromRows(back.rows, '2612').products;
  assert.equal(again.length, 69);
  const strip = (p: (typeof products)[number]) => ({ id: p.id, name: p.name, price: p.price, cat: { ...p.catalog, row: 0, deskripsi: p.catalog.deskripsi || undefined } });
  assert.deepEqual(again.map(strip), products.map(strip));
});

test('format datar: tingkat varian ">", banyak add-on "Nama=harga; …", Gratis, Publik Tidak, Jenis/Bahan kosong ikut baris atas', () => {
  assert.deepEqual(parseAddons('Lace=20000; Pita = 5.000 ;Edelweiss=Gratis'), [{ name: 'Lace', price: 20000 }, { name: 'Pita', price: 5000 }, { name: 'Edelweiss', price: 0 }]);
  const g = [
    ['Daftar harga Desember'],
    TEMPLATE_HEADER,
    ['Hand Bouquet', 'Jute', 'Thumbelina', '10', 'tangkai', '120.000', 'Lace=20000; Pita=5000', 'Edelweiss + Tile=50000', '3000', '', '', '', 'Favorit'],
    ['', '', 'Thumbelina', '15', '', '170000', '', '', '3000', '', '', 'Tidak', ''],
    ['Papan Ucapan', 'Bloombox', '25 cm > Biasa XL > Full Bunga', '18', '', 'Rp 250.000', '', '', '', '', '', '', ''],
    ['Hand Bouquet', 'Cello', 'Uang', '20', 'lembar', '90000', 'Bunga 3 kuntum=15000', '', '3000', '', '', '', ''],
    ['Papan Ucapan', '(Sewa) Acrylic', '50 x 80cm 2mm > Biasa', '10', '', '50000', '', '', '', '', 'Ya', '', ''],
    ['Hand Bouquet', 'Cello', 'Jilbab', '', '', '85000', '', '', '3000', 'Ya', '', '', ''],
  ];
  const { rows: r, warnings } = parsePriceList(g);
  assert.deepEqual(warnings, []);
  assert.equal(r.length, 6);
  assert.deepEqual([r[0].wajib.length, r[0].opsional[0].price, r[0].harga, r[0].deskripsi], [2, 50000, 120000, 'Favorit']);
  assert.deepEqual([r[1].jenis, r[1].bahan, r[1].publik], ['Hand Bouquet', 'Jute', false]);
  assert.equal(r[2].varian, '25 cm · Biasa XL · Full Bunga');
  assert.equal(r[2].harga, 250000);
  assert.deepEqual([r[3].uang, r[3].satuan], [true, 'lembar']);
  assert.equal(r[4].sewa, true);
  assert.equal(r[5].plastik_opsional, true);
  const ps = productsFromRows(r, '2701').products;
  assert.equal(ps[1].public, false, 'Publik "Tidak" menyembunyikan SKU dari /pesan');
  assert.equal(ps[0].public, true);
});

test('foto varian: buket uang tanpa foto meminjam foto ukuran lain, yang berfoto memakai miliknya; SKU lain berfoto sendiri', () => {
  const uang = products.filter((p) => p.catalog.group === 'Hand Bouquet · Cello' && p.catalog.uang);
  assert.equal(uang.length, 7);
  const top = [...uang].sort((a, b) => a.catalog.row! - b.catalog.row!)[0];
  const withPhoto = uang.map((p) => (p.id === top.id ? { ...p, photo: 'data:uang' } : p));
  assert.ok(withPhoto.every((p) => photoOf(p, withPhoto) === 'data:uang'), '6 SKU uang tanpa foto meminjam foto 10 lembar');
  const dua = withPhoto.map((p) => (p.id === uang[4].id ? { ...p, photo: 'data:sendiri' } : p));
  assert.deepEqual(photoFrom(dua.find((p) => p.id === uang[4].id)!, dua), { photo: 'data:sendiri' }, 'foto sendiri mengalahkan pinjaman');
  assert.equal(photoFrom(dua.find((p) => p.id === uang[2].id)!, dua).from?.id, top.id);
  const jute = products.filter((p) => p.catalog.group === 'Hand Bouquet · Jute');
  assert.equal(photoOf(jute[1], jute), undefined, 'SKU biasa tidak meminjam foto SKU lain');
});

test('thumbnail grup: pilihan owner (cocok lintas versi daftar harga), selain itu foto SKU pertama yang berfoto', () => {
  const items = products.filter((p) => p.catalog.group === 'Hand Bouquet · Jute').map((p, i) => ({ ...p, photo: `data:${i}` }));
  assert.deepEqual(groupThumb(items), { photo: 'data:0', productId: items[0].id });
  assert.equal(groupThumb(items, items[1].id).photo, 'data:1');
  const oldId = items[1].id.replace(/^pl2612-/, 'pl2512-');
  assert.equal(skuKey(oldId), skuKey(items[1].id));
  assert.equal(groupThumb(items, oldId).photo, 'data:1', 'thumbnail tetap setelah impor versi baru');
  assert.deepEqual(groupThumb(items.map((p) => ({ ...p, photo: undefined }))), {});
});

test('impor versi baru: foto & deskripsi ikut dari SKU yang sama di versi lama; ID sama tidak disentuh', () => {
  const old = products.slice(0, 3).map((p, i) => ({ ...p, photo: `data:${i}`, description: i === 0 ? 'Deskripsi lama' : undefined }));
  const next = productsFromRows(rows, '2701').products;
  const moved = carryOver(next, old);
  assert.equal(moved[0].photo, 'data:0');
  assert.equal(moved[0].description, 'Deskripsi lama');
  assert.equal(moved[2].photo, 'data:2');
  assert.equal(moved[5].photo, undefined);
  const same = carryOver(products.slice(0, 1), old);
  assert.equal(same[0].photo, undefined, 'versi sama: patch tanpa foto agar foto di server tidak tertimpa');
});

test('filter Kasir: Thumbelina = 8 SKU lintas grup; terlaris 30 hari lintas versi daftar harga', () => {
  const th = products.filter((p) => filterHit(p, 'thumbelina'));
  assert.equal(th.length, 8);
  assert.equal(new Set(th.map((p) => p.catalog.group)).size, 6);
  assert.equal(products.filter((p) => filterHit(p, 'thumbelina jute')).length, 2);
  assert.equal(products.filter((p) => filterHit(p, '')).length, 0);
  const a = th[0], b = th[1];
  const now = '2026-11-29T00:00:00.000Z';
  const orders = [
    { created_at: '2026-11-20T03:00:00.000Z', items: [{ product_id: a.id.replace('pl2612-', 'pl2512-'), qty: 3 }, { product_id: b.id, qty: 1 }] },
    { created_at: '2026-11-25T03:00:00.000Z', items: [{ product_id: b.id, qty: 1 }] },
    { created_at: '2026-11-26T03:00:00.000Z', void: true, items: [{ product_id: b.id, qty: 9 }] },
    { created_at: '2026-10-01T03:00:00.000Z', items: [{ product_id: b.id, qty: 50 }] },
  ];
  const since = new Date(Date.parse(now) - 30 * 86400e3).toISOString();
  const top = bestSellers(orders, products, since, 5);
  assert.deepEqual(top.map((x) => [x.product.id, x.qty]), [[a.id, 3], [b.id, 2]], 'Σ qty: A = 3 (versi lama), B = 1 + 1 (batal & > 30 hari tidak dihitung)');
});

test('kelompok Kasir 6 kartu (v1.25: lima bahan Hand Bouquet = satu kartu; v1.28: tiga Papan Ucapan = satu kartu); pelapor galat mengirim pesan sama sekali per 60 detik', () => {
  assert.equal(groupsOf(products).length, 6);
  const k = errorKey('TypeError: x', 'at A\nat B\nat C');
  assert.equal(seenRecently(k, 1000), false);
  assert.equal(seenRecently(k, 30_000), true);
  assert.equal(seenRecently(k, 61_001), false);
});
