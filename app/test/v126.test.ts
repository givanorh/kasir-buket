// v1.26: buket uang bisa dipesan tanpa bunga: harga berkurang sesuai potongan per ukuran, bawaan tetap dengan bunga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogProduct, carryOver, catalogItem, draftOf, type CatalogProduct } from '../src/lib/catalog';
import { buildStruk, buildTiket } from '../src/lib/print/receipts';
import { rowsFromItems } from '../src/lib/share';

const uang = (jumlah: number, price: number, tanpa_bunga?: number, bunga = 'Bunga 3 kuntum'): CatalogProduct => ({
  id: `pl2611-u${jumlah}`, name: `Hand Bouquet Cello Uang ${jumlah} lembar`, price, active: true,
  catalog: { list: '2611', group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet', bahan: 'Cello', varian: 'Uang', jumlah, satuan: 'lembar', uang: true, wajib: [{ name: bunga, price: 0 }], opsional: [], plastik: 0, row: jumlah, ...(tanpa_bunga === undefined ? {} : { tanpa_bunga }) },
});
const K = { kasir: true };
const pel = { sumber: 'pelanggan' as const };
const order = (items: any[]): any => ({ id: 'o', no: 'TK1', created_at: '2026-12-27T10:00:00.000Z', due_at: '2026-12-27T12:00:00.000Z', items, subtotal: items.reduce((s, i) => s + i.price * i.qty, 0), item_discount: 0, discount: 0, total: items.reduce((s, i) => s + i.price * i.qty, 0), paid: 0, fulfillment: 'ambil', customer: {} });

test('15 lembar tanpa bunga: 80.000 − 15.000 = 65.000; bawaan tetap 80.000', () => {
  const p = uang(15, 80000, 15000);
  const biasa = catalogItem(p, { uang: pel }, 1, K);
  assert.equal(biasa.price, 80000);
  assert.deepEqual(biasa.spec, ['+ Bunga 3 kuntum', 'Uang dari pelanggan: 15 lembar']);
  const t = catalogItem(p, { uang: pel, tanpa_bunga: true }, 2, K);
  assert.equal(t.price, 65000);
  assert.equal(t.base_price, 80000, 'harga dasar tetap untuk aturan DP');
  assert.equal(t.base_price! + t.parts!.reduce((s, x) => s + x.amount, 0), t.price);
  assert.deepEqual(t.spec, ['TANPA BUNGA', 'Uang dari pelanggan: 15 lembar'], 'tiket perangkai tidak lagi menyebut bunga');
});

test('digabung dengan uang dari toko: 80.000 − 15.000 + 15 × 10.000 + 15.000 = 230.000', () => {
  assert.equal(catalogItem(uang(15, 80000, 15000), { uang: { sumber: 'toko', pecahan: 10000 }, tanpa_bunga: true }, 1, K).price, 230000);
});

test('bunga gratis (50 & 100 lembar): harga tetap, tiket tetap TANPA BUNGA', () => {
  const t = catalogItem(uang(50, 250000, 0, 'Bunga 8 Kuntum'), { uang: pel, tanpa_bunga: true }, 1, K);
  assert.equal(t.price, 250000);
  assert.deepEqual(t.spec, ['TANPA BUNGA', 'Uang dari pelanggan: 50 lembar']);
});

test('ukuran tanpa pengaturan potongan mengabaikan pilihan; potongan tidak membuat harga minus', () => {
  const t = catalogItem(uang(15, 80000), { uang: pel, tanpa_bunga: true }, 1, K);
  assert.equal(t.price, 80000);
  assert.ok(t.spec!.includes('+ Bunga 3 kuntum'));
  assert.equal(catalogItem(uang(15, 10000, 15000), { uang: pel, tanpa_bunga: true }, 1, K).price, 0);
});

test('struk, tiket, dan gambar: "Tanpa bunga -15.000", bukan "+ Tanpa bunga gratis"', () => {
  const o = order([catalogItem(uang(15, 80000, 15000), { uang: pel, tanpa_bunga: true }, 1, K), catalogItem(uang(50, 250000, 0), { uang: pel, tanpa_bunga: true }, 1, K)]);
  const st = JSON.stringify(buildStruk(o, [], undefined));
  assert.match(st, /"left":"  Tanpa bunga","right":"-15\.000"/);
  assert.doesNotMatch(st, /\+ Tanpa bunga|gratis/);
  assert.match(JSON.stringify(buildTiket(o, undefined)), /TANPA BUNGA/);
  assert.deepEqual(rowsFromItems(o.items).map((r) => r.subs), [['Tanpa bunga -15.000'], ['Tanpa bunga']]);
});

test('potongan bertahan saat produk diubah dan saat daftar harga diimpor ulang', () => {
  const p = uang(50, 250000, 0);
  const d = draftOf(p);
  assert.equal(d.tanpa_bunga, 0);
  assert.equal(buildCatalogProduct({ ...d, harga: 260000 }, [p], p).product.catalog.tanpa_bunga, 0);
  assert.equal('tanpa_bunga' in JSON.parse(JSON.stringify(buildCatalogProduct({ ...d, tanpa_bunga: undefined }, [p], p).product.catalog)), false);
  for (const id of ['pl2611-u50', 'pl2701-u50']) assert.equal((carryOver([{ ...uang(50, 270000), id }], [p])[0] as CatalogProduct).catalog!.tanpa_bunga, 0, id);
});
