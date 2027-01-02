// v1.30: pohon katalog untuk halaman Produk › Hierarki. Murni (tanpa Dexie/React), diuji.
// Tingkat = pemilih varian Kasir: jenis › bahan › varian (bentuk › jenis buket › …) › ukuran. Cabang bukan data tersendiri:
// ia dibaca dari `catalog` setiap SKU, jadi mengubah cabang = mengubah semua SKU di dalamnya (juga yang nonaktif atau tersaring).
import { buildCatalogProduct, currentList, diKatalog, draftOf, groupsOf, isSellable, type CatalogInfo, type CatalogProduct } from './catalog';
import type { Category, Product } from './types';

type Sku = Product & { catalog: CatalogInfo };

export interface Simpul {
  key: string;
  macam: 'jenis' | 'bahan' | 'varian' | 'satuan' | 'kategori';
  label: string;
  jalur: string[]; // [versi daftar, jenis, bahan, ...bagian varian]
  semua: Product[]; // seluruh isi cabang, termasuk yang tidak lolos saringan
  tampil: Product[]; // yang lolos saringan (tab Aktif/Arsip, pencarian)
  anak: Simpul[];
  daun: Product[]; // ukuran langsung di cabang ini, lolos saringan
  tetap?: boolean; // nama tidak bisa diubah: "Biasa"/"Kriwil" dikenali khusus oleh Kasir
}
export interface Tulis { c: 'products' | 'categories' | 'settings'; id: string; patch: Record<string, unknown> }
export interface Data { products: Product[]; categories: Category[]; thumbs?: Record<string, string> }
/** `jalur` = letak cabang yang baru ditambah; `galat` = tidak ada yang ditulis. */
export interface Hasil { tulis: Tulis[]; galat?: string; catatan?: string; jalur?: string[] }

const kunci = (jalur: string[]) => JSON.stringify(jalur);
const rapi = (s: string) => s.replace(/[·]/g, ' ').replace(/\s+/g, ' ').trim();
const pecah = (s: string) => s.split('>').map(rapi).filter(Boolean);
const isi = (c: CatalogInfo) => c.varian.split(' · ').filter(Boolean);
const rumah = (c: Pick<CatalogInfo, 'list' | 'jenis' | 'bahan'>) => kunci([c.list, c.jenis, c.bahan]);
const row = (p: Product) => p.catalog?.row ?? 1e6;
const katalog = (products: Product[]) => products.filter((p): p is Sku => !!p.catalog && !p.deleted);

/** Bahan yang punya bentuk Kriwil: varian lain di situ dibaca Kasir sebagai Biasa (`levelsIn`). */
const berbentuk = (products: Product[]) => new Set(katalog(products).filter((p) => /^kriwil$/i.test(isi(p.catalog)[0] || '')).map((p) => rumah(p.catalog)));
const tersirat = (c: CatalogInfo, bentuk: Set<string>) => bentuk.has(rumah(c)) && !/^(biasa|kriwil)$/i.test(isi(c)[0] || '');
const bagian = (c: CatalogInfo, bentuk: Set<string>) => (tersirat(c, bentuk) ? ['Biasa', ...isi(c)] : isi(c));
const jalurOf = (c: CatalogInfo, bentuk: Set<string>) => [c.list, c.jenis, c.bahan, ...bagian(c, bentuk)];

export function susun({ products, categories }: Data, lolos: Set<string>): Simpul[] {
  const akar: Simpul[] = [];
  const peta = new Map<string, Simpul>();
  const ambil = (induk: Simpul | null, macam: Simpul['macam'], label: string, jalur: string[], tetap?: boolean) => {
    const key = kunci(jalur);
    let n = peta.get(key);
    if (!n) { n = { key, macam, label, jalur, semua: [], tampil: [], anak: [], daun: [], tetap }; peta.set(key, n); (induk ? induk.anak : akar).push(n); }
    return n;
  };
  const masuk = (rantai: Simpul[], p: Product) => {
    for (const n of rantai) { n.semua.push(p); if (lolos.has(p.id)) n.tampil.push(p); }
    if (lolos.has(p.id)) rantai[rantai.length - 1].daun.push(p);
  };
  const bentuk = berbentuk(products);
  for (const p of katalog(products).sort((a, b) => row(a) - row(b))) {
    const c = p.catalog, lv = bagian(c, bentuk);
    const rantai = [ambil(null, 'jenis', c.jenis, [c.list, c.jenis])];
    if (c.bahan) rantai.push(ambil(rantai[0], 'bahan', c.bahan, [c.list, c.jenis, c.bahan]));
    lv.forEach((v, k) => rantai.push(ambil(rantai[rantai.length - 1], 'varian', v, [c.list, c.jenis, c.bahan, ...lv.slice(0, k + 1)], !k && bentuk.has(rumah(c)))));
    masuk(rantai, p);
  }
  const kat = new Map(categories.filter((c) => !c.deleted).map((c) => [c.id, c]));
  for (const p of products.filter((x) => !x.catalog && !x.deleted).sort((a, b) => a.name.localeCompare(b.name))) {
    const c = kat.get(p.category_id || ''), s = ambil(null, 'satuan', 'Produk satuan & add-on', ['satuan']);
    masuk([s, ambil(s, 'kategori', c?.name || 'Tanpa kategori', ['satuan', c?.id || ''], !c)], p);
  }
  // urutan = Kasir: baris terkecil di antara yang tampil; ukuran urut angka; versi yang sedang dijual lebih dulu
  const awal = (n: Simpul) => Math.min(...n.tampil.map(row));
  const jual = new Map<Simpul, number>();
  const bersih = (xs: Simpul[]): Simpul[] => xs.filter((n) => n.tampil.length).map((n) => {
    n.anak = bersih(n.anak);
    if (n.macam !== 'kategori') n.daun.sort((a, b) => (a.catalog!.jumlah || 0) - (b.catalog!.jumlah || 0) || row(a) - row(b));
    return n;
  }).sort((a, b) => (a.macam === 'kategori' ? (kat.get(a.jalur[1])?.sort ?? 1e6) - (kat.get(b.jalur[1])?.sort ?? 1e6) || a.label.localeCompare(b.label) : awal(a) - awal(b)));
  const hasil = bersih(akar);
  for (const n of hasil) jual.set(n, n.macam === 'satuan' ? 2 : n.tampil.some((p) => isSellable(p)) ? 0 : 1);
  return hasil.sort((a, b) => jual.get(a)! - jual.get(b)! || (a.macam === 'satuan' ? 0 : b.jalur[0].localeCompare(a.jalur[0])) || awal(a) - awal(b));
}

/** Terapkan perubahan isi katalog: tolak kembar, bentuk ulang nama otomatis, dan bawa kategori serta thumbnail grup. */
function terapkan({ products, categories, thumbs }: Data, ubah: Map<string, Partial<CatalogInfo>>, cabang?: Simpul): Hasil {
  const lama = katalog(products), asal = lama.filter((p) => ubah.has(p.id));
  if (!asal.length) return { tulis: [] };
  const list = asal[0].catalog.list, versi = lama.filter((p) => p.catalog.list === list);
  const baru = versi.map((p) => {
    if (!ubah.has(p.id)) return p;
    const c = { ...p.catalog, ...ubah.get(p.id) };
    return { ...p, catalog: { ...c, group: c.bahan ? `${c.jenis} · ${c.bahan}` : c.jenis } };
  });
  const bentuk = berbentuk(baru);
  const sidik = (p: Sku) => kunci([...jalurOf(p.catalog, bentuk), '#', String(p.catalog.jumlah || 0), p.catalog.wajib.map((w) => w.name).join('+')]);
  const hitung = new Map<string, number>();
  for (const p of baru) hitung.set(sidik(p), (hitung.get(sidik(p)) || 0) + 1);
  const kembar = baru.filter((p) => ubah.has(p.id) && hitung.get(sidik(p))! > 1);
  if (kembar.length) return { tulis: [], galat: `${kembar.length} ukuran sudah ada di sana, mis. ${[...bagian(kembar[0].catalog, bentuk), kembar[0].catalog.jumlah || ''].filter(Boolean).join(' › ')}. Ubah atau hapus salah satunya dulu.` };

  const bentukNama = (p: CatalogProduct, all: CatalogProduct[]) => buildCatalogProduct(draftOf(p), all, p);
  const lamaOf = new Map(versi.map((p) => [p.id, p]));
  const tulis: Tulis[] = [], kategori = new Map<string, Tulis>();
  let manual = 0;
  for (const p of baru) {
    if (!ubah.has(p.id)) continue;
    const l = lamaOf.get(p.id)!, b = bentukNama(p, baru);
    // nama yang pernah ditulis sendiri oleh owner tidak diganti
    const name = l.name === bentukNama(l, versi).product.name ? b.product.name : l.name;
    if (name === l.name && b.product.name !== l.name) manual++;
    const pindahJenis = p.catalog.jenis !== l.catalog.jenis;
    tulis.push({ c: 'products', id: p.id, patch: { catalog: p.catalog, ...(name !== l.name ? { name } : {}), ...(pindahJenis ? { category_id: b.category.id } : {}) } });
    if (pindahJenis) {
      const k = categories.find((c) => c.id === b.category.id);
      if (!k || k.deleted || k.name !== b.category.name) kategori.set(b.category.id, { c: 'categories', id: b.category.id, patch: { name: b.category.name, sort: categories.find((c) => c.id === l.category_id)?.sort ?? 100 + categories.length, deleted: false } });
    }
  }
  // kategori otomatis yang tidak dipakai lagi ikut ditutup
  const pakai = new Set([...tulis.map((t) => t.patch.category_id), ...products.filter((p) => !p.deleted && !tulis.some((t) => t.id === p.id && t.patch.category_id)).map((p) => p.category_id)]);
  for (const id of new Set(asal.map((p) => p.category_id))) if (id?.startsWith('cat-pl-') && !pakai.has(id)) kategori.set(id, { c: 'categories', id, patch: { deleted: true } });
  tulis.push(...kategori.values());
  // thumbnail pilihan owner disimpan menurut nama grup / nama kartu
  const t = { ...(thumbs || {}) }, masih = new Set(baru.flatMap((p) => [p.catalog.group, p.catalog.jenis]));
  let ganti = false;
  for (const p of baru) {
    const l = lamaOf.get(p.id)!.catalog, c = p.catalog;
    for (const [dari, ke] of [[l.group, c.group], [l.jenis, c.jenis]]) if (dari !== ke && t[dari] && !masih.has(dari)) { t[ke] ??= t[dari]; delete t[dari]; ganti = true; }
  }
  if (ganti) tulis.push({ c: 'settings', id: 'toko', patch: { group_thumbs: t } });

  const kartu = (xs: Product[]) => groupsOf(xs.filter((p) => isSellable(p)) as CatalogProduct[]).length;
  const catatan = [
    manual ? `${manual} nama yang pernah Anda tulis sendiri tidak ikut diganti.` : '',
    cabang?.macam === 'jenis' && kartu(baru) > kartu(versi) ? 'Di Kasir jenis ini kini tampil satu kartu per bahan, karena namanya tidak memuat kata Bouquet, Buket, atau Papan.' : '',
  ].filter(Boolean).join(' ');
  return { tulis, ...(catatan ? { catatan } : {}) };
}

/** Ganti nama cabang. Pada varian, tanda ">" menambah tingkat: "Kriwil > Satin". */
export function ubahNama(data: Data, n: Simpul, nama: string): Hasil {
  if (n.tetap) return { tulis: [], galat: `Nama "${n.label}" tetap, karena dikenali khusus oleh Kasir. Pindahkan isinya bila perlu.` };
  const satu = rapi(nama);
  if (!satu) return { tulis: [], galat: 'Nama tidak boleh kosong' };
  if (satu === n.label) return { tulis: [] };
  if (n.macam === 'kategori') return { tulis: [{ c: 'categories', id: n.jalur[1], patch: { name: satu } }] };
  const lama = katalog(data.products), bentuk = berbentuk(lama), k = n.jalur.length - 1;
  // ejaan mengikuti saudara yang sudah ada ("bunga" → "Bunga") agar tidak menjadi dua cabang
  const saudara = lama.map((p) => jalurOf(p.catalog, bentuk)).filter((j) => kunci(j.slice(0, k)) === kunci(n.jalur.slice(0, k)) && j[k] && j[k] !== n.label).map((j) => j[k]);
  const eja = (s: string) => saudara.find((x) => x.toLowerCase() === s.toLowerCase()) || s;
  const nama2 = n.macam === 'varian' ? pecah(nama) : [satu];
  if (!nama2.length) return { tulis: [], galat: 'Nama tidak boleh kosong' };
  nama2[0] = eja(nama2[0]);
  const h = terapkan(data, new Map(n.semua.map((p) => {
    const c = p.catalog!;
    if (n.macam !== 'varian') return [p.id, { [n.macam]: nama2[0] }];
    const lv = bagian(c, bentuk);
    lv.splice(k - 3, 1, ...nama2);
    return [p.id, { varian: (tersirat(c, bentuk) ? lv.slice(1) : lv).join(' · ') }];
  })), n);
  return !h.galat && saudara.includes(nama2[0]) ? { ...h, catatan: [`Digabung dengan ${nama2[0]} yang sudah ada.`, h.catatan].filter(Boolean).join(' ') } : h;
}

/** Isi varian untuk ditaruh di dalam cabang tujuan; "Biasa" ditulis hanya bila isi cabang itu juga menulisnya. */
function awalan(tujuan: Simpul, bentuk: Set<string>): { jenis: string; bahan: string; varian: string[] } {
  const c = tujuan.semua[0].catalog!;
  if (tujuan.macam !== 'varian') return { jenis: c.jenis, bahan: tujuan.macam === 'bahan' ? c.bahan : '', varian: [] };
  const lv = tujuan.jalur.slice(3);
  return { jenis: c.jenis, bahan: c.bahan, varian: lv[0] === 'Biasa' && tujuan.semua.some((p) => tersirat(p.catalog!, bentuk)) ? lv.slice(1) : lv };
}
const tanpaBahan = (n: Simpul) => n.macam === 'jenis' && n.semua.every((p) => !p.catalog!.bahan);
const diDalam = (n: Simpul, luar: Simpul) => luar.jalur.every((x, i) => n.jalur[i] === x);

/** Boleh dipindah ke sana? `apa` = cabang, atau produk (satu ukuran) dengan cabang induknya. */
export function bolehPindah(apa: Simpul | Product, induk: Simpul | undefined, ke: Simpul): boolean {
  if (induk?.key === ke.key || ke.macam === 'satuan') return false;
  const cabang = 'jalur' in apa ? apa : null;
  if (cabang ? cabang.macam === 'jenis' || cabang.macam === 'kategori' || cabang.macam === 'satuan' : !(apa as Product).catalog) return !cabang && ke.macam === 'kategori' && !ke.tetap;
  if (ke.macam === 'kategori' || ke.jalur[0] !== (cabang ? cabang.jalur[0] : (apa as Product).catalog!.list)) return false;
  if (cabang && diDalam(ke, cabang)) return false;
  return cabang?.macam === 'bahan' ? ke.macam === 'jenis' : ke.macam !== 'jenis' || tanpaBahan(ke);
}
export function pindah(data: Data, apa: Simpul | Product, ke: Simpul): Hasil {
  if (ke.macam === 'kategori') return { tulis: [{ c: 'products', id: (apa as Product).id, patch: { category_id: ke.jalur[1] } }] };
  const bentuk = berbentuk(data.products), cabang = 'jalur' in apa ? apa : undefined;
  if (cabang?.macam === 'bahan') return terapkan(data, new Map(cabang.semua.map((p) => [p.id, { jenis: ke.label }])), cabang);
  const a = awalan(ke, bentuk), items = cabang ? cabang.semua : [apa as Product];
  return terapkan(data, new Map(items.map((p) => {
    const sisa = cabang ? bagian(p.catalog!, bentuk).slice(cabang.jalur.length - 4) : [];
    if (!a.varian.length && /^biasa$/i.test(sisa[0] || '') && !bentuk.has(rumah({ list: ke.jalur[0], ...a }))) sisa.shift();
    return [p.id, { jenis: a.jenis, bahan: a.bahan, varian: [...a.varian, ...sisa].join(' · ') }];
  })), cabang);
}

/** Tukar urutan dua cabang bersebelahan: nomor baris yang sudah ada dibagikan ulang, tidak ada nomor baru di luar kelompok ini. */
export function geser(saudara: Simpul[], i: number, arah: -1 | 1): Hasil {
  const j = i + arah;
  if (!saudara[j] || saudara[j].macam === 'satuan' || saudara[j].jalur[0] !== saudara[i].jalur[0]) return { tulis: [] };
  const urut = [...saudara].filter((n) => n.jalur[0] === saudara[i].jalur[0] && n.macam !== 'satuan');
  const a = urut.indexOf(saudara[i]), b = urut.indexOf(saudara[j]);
  [urut[a], urut[b]] = [urut[b], urut[a]];
  const items = urut.flatMap((n) => [...n.semua].sort((x, y) => row(x) - row(y)));
  const nomor = items.map(row).sort((x, y) => x - y);
  for (let k = 1; k < nomor.length; k++) if (nomor[k] <= nomor[k - 1]) nomor[k] = Math.round((nomor[k - 1] + 0.0001) * 1e4) / 1e4;
  return { tulis: items.flatMap((p, k) => (p.catalog!.row === nomor[k] ? [] : [{ c: 'products' as const, id: p.id, patch: { catalog: { ...p.catalog!, row: nomor[k] } } }])) };
}

export function ubahJumlah(data: Data, p: Product, jumlah: number): Hasil {
  if (!Number.isSafeInteger(jumlah) || jumlah < 1) return { tulis: [], galat: 'Jumlah harus angka bulat lebih dari 0' };
  return jumlah === p.catalog!.jumlah ? { tulis: [] } : terapkan(data, new Map([[p.id, { jumlah, satuan: p.catalog!.satuan || 'kuntum' }]]));
}

export interface Isian { nama: string; jumlah: number; satuan: 'kuntum' | 'lembar'; harga: number; modal: number }
/** Nama tingkat berikutnya di bawah cabang ini. */
export const anakBaru = (n: Simpul): 'bahan' | 'varian' => (n.macam === 'jenis' && !tanpaBahan(n) ? 'bahan' : 'varian');
/** Tambah ukuran (nama kosong) atau cabang baru beserta ukuran pertamanya. Harga, HPP, add-on, dan foto tidak diwariskan. */
export function tambah(data: Data, induk: Simpul, x: Isian, now = new Date()): Hasil {
  const all = data.products as (Product & CatalogProduct)[], bentuk = berbentuk(all);
  if (induk.jalur[0] !== currentList(all, now)) return { tulis: [], galat: 'Tambah hanya pada daftar harga yang sedang berlaku' };
  const nama = pecah(x.nama), a = awalan(induk, bentuk);
  const d = draftOf((induk.daun.length ? induk.daun : induk.semua)[0] as Sku);
  const bahan = anakBaru(induk) === 'bahan' ? nama.shift() || '' : a.bahan;
  if (induk.macam === 'jenis' && anakBaru(induk) === 'bahan' && !bahan) return { tulis: [], galat: 'Nama bahan wajib diisi' };
  const ukuran = !x.nama.trim();
  const sewa = induk.semua.every((p) => p.catalog!.sewa) || undefined;
  const b = buildCatalogProduct({
    ...(ukuran ? { ...d, opsional: [], tanpa_bunga: undefined, deskripsi: undefined } : { ...draftOf(), plastik: d.plastik, plastik_opsional: d.plastik_opsional, sewa, publik: d.publik }),
    jenis: a.jenis, bahan, levels: [...a.varian, ...nama], jumlah: x.jumlah, satuan: ukuran ? d.satuan : x.satuan, harga: x.harga,
  }, all, undefined, now);
  if (ukuran && !(x.jumlah > 0)) return { tulis: [], galat: 'Jumlah wajib diisi' };
  if (b.errors.length) return { tulis: [], galat: b.errors[0] };
  const c = b.product.catalog, baru = [...katalog(all), { id: b.id, catalog: c } as Product], bn = berbentuk(baru);
  const sama = (p: Sku) => p.id !== b.id && p.catalog.list === c.list && kunci(jalurOf(p.catalog, bn)) === kunci(jalurOf(c, bn)) && (p.catalog.jumlah || 0) === (c.jumlah || 0) && p.catalog.wajib.map((w) => w.name).join('+') === c.wajib.map((w) => w.name).join('+');
  const ada = katalog(all).find(sama);
  if (ada) return { tulis: [], galat: `Ukuran ini sudah ada: ${ada.name}` };
  const tulis: Tulis[] = [];
  if (!data.categories.some((k) => k.id === b.category.id && !k.deleted)) tulis.push({ c: 'categories', id: b.category.id, patch: { name: b.category.name, sort: 100 + data.categories.length, deleted: false } });
  tulis.push({ c: 'products', id: b.id, patch: { ...b.product, composition: [], cost: Math.max(0, Math.round(x.modal || 0)), active: true, category_id: b.category.id, track_stock: false, min_stock: 0, deleted: false, valid_from: null, valid_until: null, katalog: null, created_at: now.toISOString() } });
  return { tulis, jalur: jalurOf(c, bn) };
}

export const hapus = (items: Product[]): Hasil => ({ tulis: items.map((p) => ({ c: 'products', id: p.id, patch: { deleted: true, active: false } })) });
export const aktifkan = (items: Product[], active: boolean): Hasil => ({ tulis: items.filter((p) => (p.active !== false) !== active).map((p) => ({ c: 'products', id: p.id, patch: { active } })) });
/** v1.35: sakelar "Tampil di katalog". */
export const katalogkan = (items: Product[], katalog: boolean): Hasil => ({ tulis: items.filter((p) => diKatalog(p) !== katalog).map((p) => ({ c: 'products', id: p.id, patch: { katalog } })) });

// ---------------- urungkan ----------------
const KOSONG: Record<string, unknown> = { deleted: false, active: true, cost: 0 };
type Rekam = Record<string, unknown> | undefined;
/** Tulisan yang mengembalikan keadaan sebelum `tulis`. Rekaman yang baru dibuat = dihapus lagi. */
export const kebalikan = (tulis: Tulis[], sebelum: (t: Tulis) => Rekam): Tulis[] => tulis.map((t) => {
  const r = sebelum(t);
  return { ...t, patch: r ? Object.fromEntries(Object.keys(t.patch).map((k) => [k, r[k] ?? KOSONG[k] ?? null])) : { deleted: true, ...(t.c === 'products' ? { active: false } : {}) } };
});
/** Masih sama dengan hasil tulisan itu? Salah satu berubah (perangkat lain atau langkah lain) = jangan ditimpa. */
export const masihSama = (tulis: Tulis[], kini: (t: Tulis) => Rekam) => tulis.every((t) => Object.entries(t.patch).every(([k, v]) => JSON.stringify(kini(t)?.[k] ?? null) === JSON.stringify(v ?? null)));

/** Isi produk setelah `tulis` diterapkan. */
export function setelah(products: Product[], tulis: Tulis[]): Product[] {
  const t = new Map(tulis.filter((x) => x.c === 'products').map((x) => [x.id, x.patch]));
  return [...products.map((p) => (t.has(p.id) ? ({ ...p, ...t.get(p.id) } as Product) : p)), ...[...t].filter(([id]) => !products.some((p) => p.id === id)).map(([id, x]) => ({ id, ...x }) as unknown as Product)];
}
/** Kunci sebuah cabang beserta semua induknya. */
export const rantai = (jalur: string[]) => jalur.slice(1).map((_, i) => kunci(jalur.slice(0, i + 2)));
/**
 * Cabang yang terbuka mengikuti isinya ke letak baru: setelah ganti nama, pindah, diurungkan, atau saat tingkat Biasa/Kriwil
 * muncul maupun hilang di atasnya.
 */
export function bukaUlang(buka: Set<string>, sebelum: Product[], sesudah: Product[]): Set<string> {
  const dulu = new Map(katalog(sebelum).map((p) => [p.id, p])), a = berbentuk(sebelum), b = berbentuk(sesudah);
  const ganti = new Map<string, string[]>(), masih = new Set<string>();
  for (const p of katalog(sesudah)) {
    const baru = jalurOf(p.catalog, b), l = dulu.get(p.id), lama = l && jalurOf(l.catalog, a);
    for (const k of rantai(baru)) masih.add(k);
    if (lama && kunci(lama) !== kunci(baru)) for (let k = 0; lama.length - k > 1 && baru.length - k > 1; k++) {
      const x = kunci(lama.slice(0, lama.length - k));
      if (!ganti.has(x)) ganti.set(x, baru.slice(0, baru.length - k));
    }
  }
  return new Set([...buka].flatMap((k) => { const g = masih.has(k) ? undefined : ganti.get(k); return g ? rantai(g) : [k]; }));
}
