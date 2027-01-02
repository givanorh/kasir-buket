// v1.35: satu daftar add-on untuk pembayaran dan katalog, sakelar "Tampil di katalog" per produk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonOptions, addonPrices, isAddon } from '../src/lib/addons';
import { carryOver, diKatalog, groupsOf, isPembeda, skuPrice, tandaiPembeda, type CatalogProduct } from '../src/lib/catalog';
import { katalogkan, kebalikan, masihSama } from '../src/lib/pohon';
import type { Product } from '../src/lib/types';

const sku = (id: string, jumlah: number, wajib: { name: string; price: number }[] = [], lain: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id, name: id, price: 150000, type: 'buket', active: true, ...lain,
  catalog: { list: '2701', group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet', bahan: 'Cello', varian: 'Bunga', jumlah, satuan: 'kuntum', wajib, opsional: [], plastik: 0, row: jumlah },
});

test('tanpa pengaturan produk tetap tampil; hanya nilai false yang menyembunyikan', () => {
  assert.deepEqual([{}, { katalog: null }, { katalog: true }, { katalog: false }].map((p) => diKatalog(p)), [true, true, true, false]);
});

test('menyembunyikan satu varian tidak mengubah harga kembarannya', () => {
  const polos = sku('sku-polos', 10, [], { katalog: false }), lace = sku('sku-lace', 10, [{ name: 'Lace', price: 25000 }]), lain = sku('sku-lain', 20, [{ name: 'Lace', price: 25000 }]);
  const semua = [polos, lace, lain];
  assert.equal(skuPrice(lace, semua), 175000);
  const pajang = tandaiPembeda(semua).filter(diKatalog);
  assert.deepEqual(pajang.map((p) => p.id), ['sku-lace', 'sku-lain']);
  assert.equal(skuPrice(pajang[0], pajang), 175000, 'Lace tetap ditagih walau varian tanpa Lace disembunyikan');
  assert.equal(skuPrice(pajang[1], pajang), 150000, 'varian tanpa kembaran tidak ikut bertambah');
  assert.equal(isPembeda(lace.catalog!, [lace]), false, 'tanpa tanda, kembaran yang hilang membuat harganya turun 25.000');
  assert.equal(groupsOf(pajang as Required<CatalogProduct>[])[0].items.length, 2);
  assert.equal(lace.catalog!.pembeda, undefined, 'produk asli tidak ikut berubah');
});

test('semua add-on satu kelompok, apa pun isian tempat tampil yang lama', () => {
  assert.deepEqual([{ type: 'addon' }, { type: 'addon', tampil: 'katalog' }, { type: 'addon', tampil: 'checkout' }, { type: 'buket' }, { type: 'bahan' }].map((p) => isAddon(p as Product)), [true, true, true, false, false]);
});

test('kartu Add-on di Kasir mengikuti sakelar, baik add-on buatan sendiri maupun bawaan', () => {
  const x = (id: string, katalog?: boolean | null) => ({ id, name: id, price: 10000, cost: 0, katalog });
  const ada = (ops: { id: string }[], id: string) => ops.some((o) => o.id === id);
  const ops = addonOptions(addonPrices(), [x('coklat'), x('balon', false), x('caspea', null)], { glitter: false, satin: true });
  assert.deepEqual([ada(ops, 'coklat'), ada(ops, 'balon'), ada(ops, 'caspea'), ada(ops, 'addon-glitter'), ada(ops, 'addon-satin'), ada(ops, 'addon-tile')], [true, false, true, false, true, true]);
});

test('sakelar di Hierarki: hanya produk yang berubah ditulis, dan bisa diurungkan', () => {
  const ps = [sku('sku-a', 10), sku('sku-b', 20, [], { katalog: false }), sku('sku-c', 30, [], { katalog: true })] as unknown as Product[];
  const h = katalogkan(ps, false);
  assert.deepEqual(h.tulis, [{ c: 'products', id: 'sku-a', patch: { katalog: false } }, { c: 'products', id: 'sku-c', patch: { katalog: false } }]);
  const asal = (t: { id: string }) => ps.find((p) => p.id === t.id) as unknown as Record<string, unknown>;
  const balik = kebalikan(h.tulis, asal);
  assert.deepEqual(balik.map((t) => diKatalog(t.patch as { katalog?: boolean })), [true, true]);
  assert.ok(masihSama(h.tulis, (t) => ({ ...asal(t), katalog: false })));
  assert.deepEqual(katalogkan(ps, true).tulis.map((t) => t.id), ['sku-b']);
});

test('daftar harga baru: varian yang disembunyikan tetap tersembunyi, yang tampil tetap tampil', () => {
  const lama = (list: string, katalog?: boolean) => ({ ...sku(`pl${list}-abc`, 10, [], { katalog }), catalog: { ...sku('x', 10).catalog!, list } });
  const baru = { ...sku('pl2702-abc', 10), catalog: { ...sku('x', 10).catalog!, list: '2702' } };
  assert.equal(carryOver([baru], [lama('2701', false)])[0].katalog, false);
  assert.equal(diKatalog(carryOver([baru], [lama('2612', false), lama('2701')])[0]), true, 'yang dipakai keadaan daftar harga terakhir');
});
