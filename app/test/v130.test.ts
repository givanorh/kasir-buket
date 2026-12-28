// v1.30: pohon produk (Hierarki): susun, ubah nama, pindah, urutkan, tambah, urungkan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseXlsxGrid } from '../src/lib/sheet.ts';
import { buildCatalogProduct, cascade, draftOf, groupsOf, parsePriceList, pathOf, productsFromRows, type CatalogProduct } from '../src/lib/catalog.ts';
import { aktifkan, bolehPindah, bukaUlang, geser, hapus, kebalikan, masihSama, pindah, rantai, setelah, susun, tambah, ubahJumlah, ubahNama, type Data, type Hasil, type Simpul, type Tulis } from '../src/lib/pohon.ts';
import type { Category, Product } from '../src/lib/types.ts';

const buf = readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
const plan = productsFromRows(parsePriceList(await parseXlsxGrid(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)).rows, '2612');
let n = 0;
const sku = (jenis: string, bahan: string, varian: string, jumlah: number, price: number, x: Partial<Product> = {}, k: object = {}): Product => {
  const c = { list: '2612', group: bahan ? `${jenis} · ${bahan}` : jenis, jenis, bahan, varian, jumlah, satuan: 'kuntum' as const, wajib: [], opsional: [], plastik: 5000, row: ++n, ...k };
  const p = { id: `pl2612-t${n}`, name: '', type: 'buket', price, cost: 0, active: true, category_id: `cat-pl-${jenis.toLowerCase().replace(/ /g, '-')}`, catalog: c, ...x } as Product;
  return { ...p, name: x.name || buildCatalogProduct(draftOf(p as CatalogProduct), [], p as CatalogProduct).product.name };
};
const toko = (): Data => (n = 0, {
  products: [
    sku('Round Bouquet', 'Cello', 'Biasa · Bunga', 8, 110000), sku('Round Bouquet', 'Cello', 'Biasa · Bunga', 15, 200000),
    sku('Round Bouquet', 'Cello', 'Biasa · Money Flower', 10, 80000, { cost: 45000, photo: 'f' }, { satuan: 'lembar', uang: true }), sku('Round Bouquet', 'Cello', 'Biasa · Money Flower', 20, 140000, {}, { satuan: 'lembar', uang: true }),
    sku('Round Bouquet', 'Cello', 'Kriwil · Satin', 10, 160000),
    sku('Hand Bouquet', 'Cello', 'Bunga', 3, 50000), sku('Hand Bouquet', 'Cello', 'Thumbelina', 5, 135000), sku('Hand Bouquet', 'Cello', 'Thumbelina', 10, 200000, { active: false }),
    sku('Hand Bouquet', 'Cello', 'Kriwil · Thumbelina', 8, 150000), sku('Hand Bouquet', 'Jute', 'Mawar', 12, 190000, { name: 'Jute Mawar Spesial' }),
    sku('Hampers Piring', '', 'Kecil', 0, 120000),
    { id: 'pr-rose1', name: 'Single Rose', type: 'buket', price: 10000, cost: 0, category_id: 'cat-a' } as Product,
  ],
  categories: [{ id: 'cat-pl-round-bouquet', name: 'Round Bouquet', sort: 1 }, { id: 'cat-pl-hand-bouquet', name: 'Hand Bouquet', sort: 2 }, { id: 'cat-pl-hampers-piring', name: 'Hampers Piring', sort: 3 }, { id: 'cat-a', name: 'Satuan', sort: 9 }] as Category[],
  thumbs: { 'Round Bouquet · Cello': 'pl2612-t1', 'Hand Bouquet': 'pl2612-t6' },
});
const aktif = (d: Data) => new Set(d.products.filter((p) => p.active !== false && !p.deleted).map((p) => p.id));
const pohon = (d: Data) => susun(d, aktif(d));
const cari = (xs: Simpul[], ...label: string[]): Simpul => { let n: Simpul | undefined; for (const l of label) { n = xs.find((x) => x.label === l); assert.ok(n, `${l} tidak ada di ${xs.map((x) => x.label)}`); xs = n!.anak; } return n!; };
const gambar = (xs: Simpul[], t = ''): string[] => xs.flatMap((x) => [`${t}${x.label}${x.daun.length ? ': ' + x.daun.map((p) => p.catalog?.jumlah ?? p.name).join(',') : ''}`, ...gambar(x.anak, t + '  ')]);
const rekam = (d: Data) => (t: Tulis) => (t.c === 'settings' ? { group_thumbs: d.thumbs } : d[t.c].find((x) => x.id === t.id)) as Record<string, unknown> | undefined;
function tulis(d: Data, t: Tulis[]): Data {
  const r = { products: [...d.products], categories: [...d.categories], thumbs: d.thumbs };
  for (const x of t) {
    if (x.c === 'settings') { r.thumbs = x.patch.group_thumbs as Record<string, string>; continue; }
    const xs = r[x.c] as { id: string }[], i = xs.findIndex((y) => y.id === x.id);
    if (i < 0) xs.push({ id: x.id, ...x.patch }); else xs[i] = { ...xs[i], ...x.patch };
  }
  return r;
}
const pakai = (d: Data, h: Hasil) => { assert.equal(h.galat, undefined); return tulis(d, h.tulis); };

test('pohon sama dengan urutan pilihan Kasir; bentuk Biasa tersirat ikut tampil; produk satuan di bawah', () => {
  assert.deepEqual(gambar(pohon(toko())), [
    'Round Bouquet', '  Cello', '    Biasa', '      Bunga: 8,15', '      Money Flower: 10,20', '    Kriwil', '      Satin: 10',
    'Hand Bouquet', '  Cello', '    Biasa', '      Bunga: 3', '      Thumbelina: 5', '    Kriwil', '      Thumbelina: 8', '  Jute', '    Mawar: 12',
    'Hampers Piring', '  Kecil: 0', 'Produk satuan & add-on', '  Satuan: Single Rose',
  ]);
  // daftar harga asli toko: setiap SKU tepat satu kali, jalurnya = jalur Kasir
  const d: Data = { products: plan.products as unknown as Product[], categories: [] };
  const daun: { p: Product; label: string[] }[] = [];
  const jalan = (xs: Simpul[], l: string[]) => xs.forEach((x) => { x.daun.forEach((p) => daun.push({ p, label: [...l, x.label] })); jalan(x.anak, [...l, x.label]); });
  jalan(susun(d, new Set(d.products.map((p) => p.id))), []);
  assert.equal(daun.length, 69);
  assert.equal(new Set(daun.map((x) => x.p.id)).size, 69);
  for (const g of groupsOf(d.products as unknown as CatalogProduct[])) for (const p of g.items) {
    const kasir = pathOf(p, g.items).slice(0, -2).filter(Boolean), kita = daun.find((x) => x.p.id === p.id)!.label;
    assert.deepEqual(kita.slice(-kasir.length || kita.length), kasir.length ? kasir : kita, p.name);
  }
});

test('pindah cabang: Money Flower dari Biasa ke Kriwil; ID, harga, HPP, foto, baris tetap; nama otomatis ikut', () => {
  const d = toko(), t = pohon(d), mf = cari(t, 'Round Bouquet', 'Cello', 'Biasa', 'Money Flower'), kr = cari(t, 'Round Bouquet', 'Cello', 'Kriwil');
  assert.ok(bolehPindah(mf, cari(t, 'Round Bouquet', 'Cello', 'Biasa'), kr));
  const h = pindah(d, mf, kr), e = pakai(d, h);
  assert.deepEqual(h.tulis.map((x) => Object.keys(x.patch).sort()), [['catalog', 'name'], ['catalog', 'name']]);
  const p = e.products[2], a = d.products[2];
  assert.equal(p.name, 'Round Bouquet Cello Kriwil Money Flower 10 lembar');
  assert.deepEqual([p.id, p.price, p.cost, p.photo], [a.id, a.price, a.cost, a.photo]);
  assert.deepEqual({ ...p.catalog, varian: '' }, { ...a.catalog, varian: '' });
  assert.deepEqual(gambar(pohon(e)).slice(2, 7), ['    Biasa', '      Bunga: 8,15', '    Kriwil', '      Money Flower: 10,20', '      Satin: 10']);
  const g = groupsOf(e.products.filter((x) => x.catalog) as CatalogProduct[])[0].items;
  assert.equal(cascade(g, ['Kriwil', 'Money Flower', '20 lembar']).product?.price, 140000);
});

test('pindah ke Biasa yang tersirat memakai penulisan yang sama, ke bahan tanpa Kriwil awalan Biasa dibuang', () => {
  const d = toko(), t = pohon(d);
  const e = pakai(d, pindah(d, cari(t, 'Round Bouquet', 'Cello', 'Biasa', 'Money Flower'), cari(t, 'Hand Bouquet', 'Cello', 'Biasa')));
  assert.equal(e.products[2].catalog!.varian, 'Money Flower');
  assert.deepEqual([e.products[2].catalog!.group, e.products[2].category_id], ['Hand Bouquet · Cello', 'cat-pl-hand-bouquet']);
  const f = pakai(d, pindah(d, cari(t, 'Round Bouquet', 'Cello', 'Biasa'), cari(t, 'Hand Bouquet', 'Jute')));
  assert.equal(f.products[0].catalog!.varian, 'Bunga');
  assert.deepEqual(gambar(pohon(f)).filter((x) => /Jute|Mawar|Money/.test(x)), ['  Jute', '    Money Flower: 10,20', '    Mawar: 12']);
});

test('kembar ditolak walau yang kembar sedang nonaktif, dan tidak ada yang ditulis', () => {
  const d = toko(), t = pohon(d);
  const gabung = ubahNama(d, cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Bunga'), 'Thumbelina'); // 3 bergabung dengan 5 & 10
  assert.match(gabung.catatan!, /Digabung dengan Thumbelina/);
  assert.deepEqual(cari(pohon(pakai(d, gabung)), 'Hand Bouquet', 'Cello', 'Biasa', 'Thumbelina').semua.map((p) => p.catalog!.jumlah), [3, 5, 10]);
  const p8 = d.products[8]; // Kriwil Thumbelina 8
  const h = pindah({ ...d, products: d.products.map((p) => (p.id === p8.id ? { ...p, catalog: { ...p.catalog!, jumlah: 10 } } : p)) }, p8, cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Thumbelina'));
  assert.equal(h.tulis.length, 0);
  assert.match(h.galat!, /1 ukuran sudah ada di sana, mis\. Thumbelina › 10/);
  assert.match(ubahJumlah(d, d.products[0], 15).galat!, /sudah ada/);
  assert.equal(pakai(d, ubahJumlah(d, d.products[0], 12)).products[0].name, 'Round Bouquet Cello Biasa Bunga 12 kuntum');
});

test('ganti nama: ukuran nonaktif ikut, nama tulisan sendiri dipertahankan, Biasa/Kriwil terkunci, ">" menambah tingkat', () => {
  const d = toko(), t = pohon(d);
  const e = pakai(d, ubahNama(d, cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Thumbelina'), 'Thumbelina  Mini'));
  assert.deepEqual(e.products.slice(6, 9).map((p) => p.catalog!.varian), ['Thumbelina Mini', 'Thumbelina Mini', 'Kriwil · Thumbelina']);
  assert.equal(e.products[7].name, 'Hand Bouquet Cello Thumbelina Mini 10 kuntum');
  const m = ubahNama(d, cari(t, 'Hand Bouquet', 'Jute', 'Mawar'), 'Kriwil > Mawar Merah');
  assert.match(m.catatan!, /1 nama yang pernah Anda tulis sendiri/);
  assert.deepEqual([pakai(d, m).products[9].name, pakai(d, m).products[9].catalog!.varian], ['Jute Mawar Spesial', 'Kriwil · Mawar Merah']);
  assert.match(ubahNama(d, cari(t, 'Round Bouquet', 'Cello', 'Kriwil'), 'Keriting').galat!, /dikenali khusus/);
  assert.match(ubahNama(d, cari(t, 'Hand Bouquet'), ' · ').galat!, /tidak boleh kosong/);
  assert.equal(ubahNama(d, cari(t, 'Hand Bouquet'), 'Hand Bouquet ').tulis.length, 0);
  // ejaan mengikuti saudara agar tidak pecah menjadi dua cabang
  assert.equal(pakai(d, ubahNama(d, cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Bunga'), 'thumbelina')).products[5].catalog!.varian, 'Thumbelina');
});

test('ganti nama jenis & bahan: grup, kategori, dan thumbnail pilihan owner ikut; urungkan mengembalikan semuanya', () => {
  const d = toko(), t = pohon(d);
  const h = ubahNama(d, cari(t, 'Hand Bouquet'), 'Buket Tangan'), e = pakai(d, h);
  assert.deepEqual(e.products[9].catalog!.group, 'Buket Tangan · Jute');
  assert.deepEqual(e.categories.filter((c) => !c.deleted).map((c) => [c.id, c.sort]), [['cat-pl-round-bouquet', 1], ['cat-pl-hampers-piring', 3], ['cat-a', 9], ['cat-pl-buket-tangan', 2]]);
  assert.deepEqual(e.thumbs, { 'Round Bouquet · Cello': 'pl2612-t1', 'Buket Tangan': 'pl2612-t6' });
  assert.equal(h.catatan, '1 nama yang pernah Anda tulis sendiri tidak ikut diganti.');
  assert.match(ubahNama(d, cari(t, 'Hand Bouquet'), 'Rangkaian').catatan!, /satu kartu per bahan/);
  const b = pakai(d, ubahNama(d, cari(t, 'Round Bouquet', 'Cello'), 'Plastik'));
  assert.deepEqual([b.products[0].catalog!.group, b.thumbs!['Round Bouquet · Plastik']], ['Round Bouquet · Plastik', 'pl2612-t1']);

  const balik = kebalikan(h.tulis, rekam(d)), f = tulis(e, balik);
  assert.ok(masihSama(h.tulis, rekam(e)));
  assert.deepEqual(f.products, d.products);
  assert.deepEqual(f.thumbs, d.thumbs);
  assert.deepEqual(gambar(pohon(f)), gambar(pohon(d)));
  assert.equal(f.categories.find((c) => c.id === 'cat-pl-buket-tangan')!.deleted, true);
  // sudah diubah lagi di tempat lain: tidak boleh ditimpa
  assert.equal(masihSama(h.tulis, rekam(tulis(e, [{ c: 'products', id: 'pl2612-t6', patch: { name: 'Lain' } }]))), false);
});

test('tambah ukuran & cabang: mewarisi plastik, uang, sewa; nama lama yang dipakai lagi tidak menimpa SKU yang sudah berganti nama', () => {
  const d = toko(), t = pohon(d), NOW = new Date('2026-12-28T05:00:00Z');
  const isian = { nama: '', jumlah: 30, satuan: 'kuntum' as const, harga: 200000, modal: 90000 };
  const u = pakai(d, tambah(d, cari(t, 'Round Bouquet', 'Cello', 'Biasa', 'Money Flower'), isian, NOW)), p = u.products.at(-1)!;
  assert.deepEqual([p.name, p.price, p.cost, p.catalog!.uang, p.catalog!.plastik, p.category_id], ['Round Bouquet Cello Biasa Money Flower 30 lembar', 200000, 90000, true, 5000, 'cat-pl-round-bouquet']);
  assert.match(tambah(d, cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Thumbelina'), { ...isian, jumlah: 10 }, NOW).galat!, /sudah ada/);
  assert.match(tambah(d, cari(t, 'Hand Bouquet', 'Jute', 'Mawar'), { ...isian, jumlah: 0 }, NOW).galat!, /Jumlah wajib/);
  const c = pakai(d, tambah(d, cari(t, 'Hand Bouquet', 'Jute'), { ...isian, nama: 'Kriwil > Lily' }, NOW));
  assert.deepEqual(gambar(pohon(c)).filter((x, i, a) => a.indexOf('  Jute') <= i && i < a.indexOf('Hampers Piring')), ['  Jute', '    Biasa', '      Mawar: 12', '    Kriwil', '      Lily: 30']);
  assert.equal(pakai(d, tambah(d, cari(t, 'Hand Bouquet'), { ...isian, nama: 'Doff > Lily' }, NOW)).products.at(-1)!.catalog!.group, 'Hand Bouquet · Doff');
  assert.equal(pakai(d, tambah(d, cari(t, 'Hampers Piring'), { ...isian, nama: 'Besar', jumlah: 0 }, NOW)).products.at(-1)!.catalog!.bahan, '');

  // ID dibentuk dari isi: buat "Lily", ganti namanya, lalu buat "Lily" lagi
  const jute = (x: Data) => cari(pohon(x), 'Hand Bouquet', 'Jute');
  const a1 = pakai(d, tambah(d, jute(d), { ...isian, nama: 'Lily' }, NOW)), id1 = a1.products.at(-1)!.id;
  const a2 = pakai(a1, ubahNama(a1, cari(pohon(a1), 'Hand Bouquet', 'Jute', 'Lily'), 'Tulip'));
  const a3 = pakai(a2, tambah(a2, jute(a2), { ...isian, nama: 'Lily', harga: 1000 }, NOW));
  assert.equal(a3.products.length, a2.products.length + 1);
  assert.deepEqual([a3.products.find((x) => x.id === id1)!.catalog!.varian, a3.products.find((x) => x.id === id1)!.price], ['Tulip', 200000]);
  assert.match(a3.products.at(-1)!.id, /^pl2612-[a-z0-9]+$/);
  // yang sudah dihapus boleh dipakai lagi (ID sama, tanda hapus dicabut)
  const a4 = pakai(a1, hapus([a1.products.at(-1)!])), a5 = pakai(a4, tambah(a4, jute(a4), { ...isian, nama: 'Lily' }, NOW));
  assert.deepEqual([a5.products.length, a5.products.at(-1)!.deleted], [a1.products.length, false]);
});

test('urutkan: cabang bertukar tempat di pohon dan di Kasir; nomor baris hanya dibagikan ulang', () => {
  const d = toko(), t = pohon(d);
  const e = pakai(d, geser(cari(t, 'Round Bouquet', 'Cello', 'Biasa').anak, 1, -1));
  assert.deepEqual(gambar(pohon(e)).slice(3, 5), ['      Money Flower: 10,20', '      Bunga: 8,15']);
  const baris = (x: Data) => x.products.filter((p) => p.catalog).map((p) => p.catalog!.row!).sort((a, b) => a - b);
  assert.deepEqual(baris(e), baris(d));
  const g = pakai(d, geser(t, 0, 1));
  assert.deepEqual(groupsOf(g.products.filter((x) => x.catalog) as CatalogProduct[]).map((x) => x.jenis), ['Hand Bouquet', 'Round Bouquet', 'Hampers Piring']);
  assert.equal(geser(t, 0, -1).tulis.length, 0);
  assert.equal(geser(t, 2, 1).tulis.length, 0, 'tidak bertukar dengan produk satuan');
});

test('aturan tempat pindah dan nonaktif', () => {
  const d = toko(), t = pohon(d), rb = cari(t, 'Round Bouquet'), cello = cari(t, 'Round Bouquet', 'Cello'), biasa = cari(t, 'Round Bouquet', 'Cello', 'Biasa'), mf = cari(t, 'Round Bouquet', 'Cello', 'Biasa', 'Money Flower');
  assert.equal(bolehPindah(biasa, cello, mf), false, 'tidak ke dalam dirinya sendiri');
  assert.equal(bolehPindah(mf, biasa, biasa), false, 'sudah di sana');
  assert.equal(bolehPindah(mf, biasa, cari(t, 'Hand Bouquet')), false, 'jenis berbahan: pilih bahannya');
  assert.equal(bolehPindah(mf, biasa, cari(t, 'Hampers Piring')), true, 'jenis tanpa bahan langsung menerima varian');
  assert.equal(bolehPindah(cello, rb, cari(t, 'Hand Bouquet')), true);
  assert.equal(bolehPindah(rb, undefined, cari(t, 'Hand Bouquet')), false);
  const rose = d.products.at(-1)!, kat = cari(t, 'Produk satuan & add-on', 'Satuan');
  assert.equal(bolehPindah(rose, kat, cello), false);
  assert.equal(bolehPindah(d.products[0], cari(t, 'Round Bouquet', 'Cello', 'Biasa', 'Bunga'), kat), false);
  assert.deepEqual(aktifkan(cari(t, 'Hand Bouquet', 'Cello', 'Biasa', 'Thumbelina').semua, true).tulis.map((x) => x.id), ['pl2612-t8']);
});

test('cabang yang terbuka mengikuti isinya ke letak baru', () => {
  const d = toko(), t = pohon(d), jute = ['2612', 'Hand Bouquet', 'Jute'], buka = new Set(rantai([...jute, 'Mawar']));
  assert.equal(buka.size, 3);
  const pindahan = setelah(d.products, ubahNama(d, cari(t, 'Hand Bouquet', 'Jute'), 'Goni').tulis);
  assert.deepEqual([...bukaUlang(buka, d.products, pindahan)], rantai(['2612', 'Hand Bouquet', 'Goni', 'Mawar']));
  assert.deepEqual(bukaUlang(rantaiSet(['2612', 'Hand Bouquet', 'Goni', 'Mawar']), pindahan, d.products), buka, 'juga saat diurungkan');
  // varian Kriwil pertama membuat tingkat Biasa di atas cabang yang sedang terbuka
  const h = tambah(d, cari(t, 'Hand Bouquet', 'Jute'), { nama: 'Kriwil > Lily', jumlah: 5, satuan: 'kuntum', harga: 1000, modal: 0 }, new Date('2026-12-28T05:00:00Z'));
  assert.deepEqual(h.jalur, [...jute, 'Kriwil', 'Lily']);
  assert.deepEqual([...bukaUlang(buka, d.products, setelah(d.products, h.tulis))], rantai([...jute, 'Biasa', 'Mawar']));
});
const rantaiSet = (j: string[]) => new Set(rantai(j));
