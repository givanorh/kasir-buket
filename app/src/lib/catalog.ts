// v1.12: katalog varian (daftar harga dari Excel) dan aturan harga. Murni (tanpa Dexie/React) agar dipakai juga oleh
// halaman pelanggan `/pesan` dan diuji langsung.
//
// Aturan harga satu baris (per unit):
//   harga = dasar + add-on pembeda + Σ add-on opsional dipilih + plastik + uang dari toko + sewa
//   add-on wajib (v1.19.3): TIDAK ditagih. Satu-satunya pengecualian = pembeda varian kembar (Jute 10 kuntum tanpa /
//   dengan Lace): kasir memilih "Lace" dengan sadar, harganya tampil di tombol, rincian, dan struk.
//   Komponen bernilai uang tidak boleh disembunyikan dari struk (`visibleParts`).
//   plastik: harga dasar ≤ Rp 300.000 → gratis (tidak ditagih, tidak ditulis); > Rp 300.000 → ditagih & ditulis.
//   tanpa bunga (v1.26, buket uang): − potongan per ukuran; harga dasar (`base_price`) tidak berubah.
//   uang dari toko (Money Flower / Uang): + jumlah lembar × pecahan (uang titipan, HPP = nominal) + Rp 15.000 per buket.
//   sewa akrilik (v1.20): tarif per 24 jam × jumlah hari. Tujuan tetap (v1.28: `delivery.tujuan`, mis. Almaksum,
//   Stabat Kota) = tarif (`sewa_kampus` bila tujuan bertarif khusus) + antar-jemput tujuan itu sekali, ongkir Rp 0; tujuan lain = harga dasar, ongkir 2 × sekali jalan dihitung di checkout.
import { compositionSpec, type Ingredient } from './composition';
import { DENDA_BAWAAN, type Denda } from './produksi';
import type { ItemPart, OrderItem } from './types';

/** `kasir` (v1.21, khusus add-on opsional): dipilih di pemilih varian Kasir, harga & modal (`cost`) khusus SKU itu, mis. Edelweiss per ukuran. */
export interface Addon { name: string; price: number; kasir?: boolean; cost?: number }
export interface CatalogInfo {
  list: string; // versi daftar harga, mis. "2612"
  group: string; // "Round Bouquet · Cello"
  jenis: string;
  bahan: string;
  varian: string;
  jumlah?: number; // kuntum/lembar; 0/kosong = tidak ditampilkan
  satuan?: 'kuntum' | 'lembar'; // data sebelum v1.24.3 berisi 'tangkai' = kuntum
  wajib: Addon[];
  opsional: Addon[];
  plastik: number; // nilai plastik (0 = tanpa plastik)
  plastik_opsional?: boolean; // pelanggan boleh memilih pakai/tidak (mis. Jilbab)
  uang?: boolean; // buket uang: uang dari pelanggan atau toko
  tanpa_bunga?: number; // v1.26, buket uang: potongan bila pelanggan memilih tanpa bunga (0 = harga tetap); kosong = pilihan tidak ditawarkan
  sewa?: boolean; // sewa papan akrilik per 24 jam
  sewa_kampus?: number; // v1.20: tarif per 24 jam untuk tujuan bertarif khusus (kampus); kosong = harga dasar
  antar_kampus?: number; // data lama; sejak v1.28 antar-jemput diatur per tujuan di setelan ongkir
  deskripsi?: string;
  row?: number; // baris di Excel
  pembeda?: boolean; // v1.35: hitungan (`tandaiPembeda` / server), tidak pernah disimpan: add-on wajib ditagih walau kembarannya tidak ikut di daftar
}

export interface Choice {
  opsional?: string[];
  plastik?: boolean; // hanya untuk plastik_opsional
  uang?: { sumber: 'pelanggan' | 'toko'; pecahan?: number };
  tanpa_bunga?: boolean; // hanya untuk SKU dengan `tanpa_bunga`
  sewa?: { hari: number; kampus?: string | null; antar?: number; khusus?: boolean; tarif?: number }; // `kampus` = nama tujuan tetap; harganya disalin dari setelan (`sewaKe`)
}

export const PLASTIK_FREE_MAX = 300000;
export const UANG_TOKO_FEE = 15000;
export const PECAHAN = [1000, 2000, 5000, 10000, 20000, 50000, 100000];
/**
 * Tujuan sewa dengan harga tetap. `antar` = antar + jemput sekali per papan; `sewa` = harga sewa per 24 jam per varian (kunci `skuKey`).
 * Varian yang belum diisi memakai tarif khusus varian (`sewa_kampus`) bila `khusus`, selain itu harga dasar.
 */
export interface TujuanSewa { nama: string; antar: number; khusus: boolean; sewa?: Record<string, number> }
export const TUJUAN_SEWA: TujuanSewa[] = ['Almaksum', 'Akbid', 'Unipal', 'Stabat Kota'].map((nama) => ({ nama, antar: 30000, khusus: true }));
type BarangSewa = Pick<CatalogProduct, 'id' | 'price' | 'catalog'>;
export const tarifSewa = (t: TujuanSewa, p: BarangSewa) => t.sewa?.[skuKey(p.id)] ?? (t.khusus ? p.catalog?.sewa_kampus ?? p.price : p.price);
export function sewaKe(hari: number, nama: string | null | undefined, daftar: TujuanSewa[] = TUJUAN_SEWA, p?: BarangSewa): NonNullable<Choice['sewa']> {
  const t = daftar.find((x) => x.nama === nama);
  return t ? { hari, kampus: t.nama, antar: t.antar, khusus: t.khusus, ...(p ? { tarif: tarifSewa(t, p) } : {}) } : { hari, kampus: null };
}
/** Isian setelan: nama dirapikan, baris kosong dan nama kembar dibuang. */
export const rapikanTujuan = (xs: TujuanSewa[]) => xs.map((x) => ({ nama: x.nama.replace(/\s+/g, ' ').trim().slice(0, 40), antar: Math.max(0, Math.round(x.antar || 0)), khusus: !!x.khusus,
  ...(x.sewa ? { sewa: Object.fromEntries(Object.entries(x.sewa).map(([k, v]) => [k, Math.max(0, Math.round(v || 0))])) } : {}) }))
  .filter((x, i, all) => x.nama && all.findIndex((y) => y.nama.toLowerCase() === x.nama.toLowerCase()) === i);

const rpN = (n: number) => Math.round(n).toLocaleString('id-ID');

export interface Priced { unit: number; base: number; parts: ItemPart[]; spec: string[]; cost: number }

/** Add-on opsional yang dipilih langsung di pemilih varian Kasir (v1.21). */
export const kasirAddons = (c: CatalogInfo) => c.opsional.filter((a) => a.kasir);

/** Harga satu unit berikut rincian (parts, untuk struk/gambar) dan spesifikasi tanpa harga (spec, untuk tiket produksi). */
export interface PriceOpts {
  /** Kasir: plastik & add-on opsional per varian tidak dipakai (diganti add-on toko di checkout, `lib/addons.ts`), kecuali opsional bertanda `kasir`. */
  kasir?: boolean;
  /** v1.19.3: add-on wajib SKU ini membedakannya dari varian kembar (`isPembeda`) → ditagih & ditampilkan. */
  pembeda?: boolean;
}
export function priceItem(c: CatalogInfo, price: number, ch: Choice = {}, opts: PriceOpts = {}): Priced {
  const base = c.sewa && ch.sewa?.kampus ? ch.sewa.tarif ?? (ch.sewa.khusus !== false ? c.sewa_kampus ?? price : price) : price;
  const parts: ItemPart[] = [];
  const spec: string[] = [];
  let cost = 0;
  const tanpaBunga = c.uang && c.tanpa_bunga !== undefined && !!ch.tanpa_bunga;
  if (tanpaBunga) {
    parts.push({ label: 'Tanpa bunga', amount: 0 - Math.min(c.tanpa_bunga!, base), kind: 'kurang' });
    spec.push('TANPA BUNGA');
  }
  for (const a of c.wajib) {
    if (tanpaBunga && /bunga|kuntum/i.test(a.name)) continue; // perangkai tidak boleh membaca "+ Bunga 3 kuntum"
    if (opts.pembeda) parts.push({ label: a.name, amount: a.price, kind: 'wajib' });
    if (opts.pembeda || !a.price) spec.push(`+ ${a.name}`); // isi gratis (Bunga 8 Kuntum) tetap petunjuk perangkai
  }
  for (const a of opts.kasir ? kasirAddons(c) : c.opsional) {
    if (!ch.opsional?.includes(a.name)) continue;
    cost += a.cost || 0;
    parts.push({ label: a.name, amount: a.price, kind: 'opsional' });
    spec.push(`+ ${a.name}`);
  }
  if (c.plastik > 0 && !opts.kasir) {
    const pakai = c.plastik_opsional ? !!ch.plastik : true;
    if (pakai) {
      const charged = base > PLASTIK_FREE_MAX;
      parts.push({ label: 'Plastik', amount: charged ? c.plastik : 0, kind: 'plastik', show: charged });
      if (c.plastik_opsional) spec.push('+ Plastik');
    } else if (c.plastik_opsional) spec.push('Tanpa plastik');
  }
  if (c.uang) {
    const n = c.jumlah || 0;
    if (ch.uang?.sumber === 'toko' && ch.uang.pecahan) {
      const nominal = n * ch.uang.pecahan;
      parts.push({ label: `Uang ${n} lembar x ${rpN(ch.uang.pecahan)}`, amount: nominal, kind: 'uang' });
      parts.push({ label: 'Penyediaan pecahan uang', amount: UANG_TOKO_FEE, kind: 'uang' });
      spec.push(`Uang dari toko: ${n} lembar pecahan ${rpN(ch.uang.pecahan)}`);
      cost += nominal; // uang titipan: masuk HPP agar laba tidak membengkak
    } else spec.push(`Uang dari pelanggan: ${n} lembar`);
  }
  if (c.sewa) {
    const hari = Math.max(1, Math.round(ch.sewa?.hari || 1));
    if (hari > 1) parts.push({ label: `Tambahan ${hari - 1} × 24 jam`, amount: base * (hari - 1), kind: 'sewa' });
    if (ch.sewa?.kampus) parts.push({ label: `Antar + jemput ${ch.sewa.kampus}`, amount: ch.sewa.antar ?? c.antar_kampus ?? 30000, kind: 'sewa' });
    spec.push(`SEWA ${hari} x 24 jam${ch.sewa?.kampus ? ` (${ch.sewa.kampus})` : ''}`);
  }
  const unit = base + parts.reduce((s, p) => s + p.amount, 0);
  return { unit, base, parts, spec, cost };
}

/** Nama komponen harga dasar di struk, pemilih varian, dan /pesan: buket uang = Jasa, sewa = Sewa 24 jam. */
export const baseLabel = (x: { uang?: unknown; sewa?: unknown } | undefined, lain = 'Harga dasar') => (x?.uang ? 'Jasa' : x?.sewa ? 'Sewa 24 jam' : lain);

/** Rincian yang wajib terlihat: semua komponen bernilai uang, plus komponen gratis yang tidak ditandai sembunyi. */
export const visibleParts = (parts?: ItemPart[]): ItemPart[] => (parts || []).filter((p) => p.show !== false || p.amount > 0);

/** Teks satu baris rincian harga. Pengurang (Tanpa bunga) ditulis tanpa tanda "+" dan tidak pernah berbunyi "gratis". */
export const partRow = (p: ItemPart): { label: string; value: string } =>
  p.kind === 'kurang' ? { label: p.label, value: p.amount ? rpN(p.amount) : '0' } : { label: `+ ${p.label}`, value: p.amount ? rpN(p.amount) : 'gratis' };

const variantKey = (c: CatalogInfo) => [c.jenis, c.bahan, c.varian, c.jumlah || 0].join('|');
const wajibKey = (c: CatalogInfo) => c.wajib.map((w) => w.name).join('+');
/** SKU punya kembaran (jenis, bahan, varian, jumlah sama) yang add-on wajibnya berbeda, mis. tanpa/dengan Lace. */
export function isPembeda(c: CatalogInfo, items: CatalogProduct[]): boolean {
  return c.wajib.length > 0 && (!!c.pembeda || items.some((x) => x.catalog && isSellable(x) && variantKey(x.catalog) === variantKey(c) && wajibKey(x.catalog) !== wajibKey(c)));
}
/** Tandai SKU pembeda dari daftar lengkap, sehingga harganya tetap sama setelah kembarannya disaring dari tampilan. */
export const tandaiPembeda = <T extends CatalogProduct>(items: T[]): T[] =>
  items.map((p) => (p.catalog && isPembeda(p.catalog, items) ? { ...p, catalog: { ...p.catalog, pembeda: true } } : p));
/** v1.35: sakelar "Tampil di katalog" di halaman Produk, berlaku untuk layar Kasir dan halaman pelanggan. Kosong = tampil. */
export const diKatalog = (p: { katalog?: boolean | null }): boolean => p.katalog !== false;
/** Sakelar itu hanya berarti untuk produk yang masih atau akan dijual; arsip, nonaktif, dan bahan baku tidak pernah tampil. */
export const adaSakelar = (p: Pick<CatalogProduct, 'type' | 'active' | 'deleted' | 'valid_until'>): boolean =>
  p.type !== 'bahan' && p.active !== false && !p.deleted && !(p.valid_until && p.valid_until <= new Date().toISOString());
/** Harga jual satu SKU sebelum pilihan: harga dasar + pembeda. Dipakai tombol varian agar sama dengan harga akhir. */
export const skuPrice = (p: CatalogProduct, items: CatalogProduct[]): number =>
  p.price + (p.catalog && isPembeda(p.catalog, items) ? p.catalog.wajib.reduce((s, a) => s + a.price, 0) : 0);

export interface CatalogProduct { composition?: Ingredient[]; id: string; name: string; price: number; cost?: number; catalog?: CatalogInfo; active?: boolean; deleted?: boolean; valid_from?: string | null; valid_until?: string | null; type?: string; sku?: string; photo?: string; description?: string; public?: boolean; katalog?: boolean | null }

/** Baris keranjang dari produk katalog + pilihan. */
export function catalogItem(p: CatalogProduct, ch: Choice = {}, qty = 1, opts: PriceOpts = {}): OrderItem {
  const c = p.catalog!;
  const r = priceItem(c, p.price, ch, opts);
  return {
    product_id: p.id, name: p.name, sku: p.sku, qty, price: r.unit, base_price: r.base, cost: (p.cost || 0) + r.cost, discount: 0,
    type: 'buket', parts: r.parts, spec: [...compositionSpec(p.composition), ...r.spec], choice: ch,
  };
}

/** Bisa dijual pada saat `now`: aktif, tidak dihapus, dalam rentang berlaku daftar harga. */
export function isSellable(p: Pick<CatalogProduct, 'active' | 'deleted' | 'valid_from' | 'valid_until'>, now = new Date().toISOString()): boolean {
  if (p.active === false || p.deleted) return false;
  if (p.valid_from && now < p.valid_from) return false;
  if (p.valid_until && now >= p.valid_until) return false;
  return true;
}

/** Satuan isi buket. Istilah lama "tangkai" (data & perangkat sebelum v1.24.3) dibaca sebagai kuntum. */
export const unitOf = (c: { satuan?: string }): 'kuntum' | 'lembar' => (c.satuan === 'lembar' ? 'lembar' : 'kuntum');
export const unitLabel = (c: Pick<CatalogInfo, 'jumlah' | 'satuan'>) => (c.jumlah ? `${c.jumlah} ${unitOf(c)}` : '');
/** Teks cari huruf kecil; "tangkai" dan "kuntum" dianggap kata yang sama. */
export const searchText = (s: string) => s.toLowerCase().replace(/tangkai/g, 'kuntum');

/**
 * Kelompok untuk kartu Kasir & halaman pelanggan, urut sesuai baris Excel.
 * v1.25: jenis buket dengan lebih dari satu bahan (Hand Bouquet: Cello, Jute, Karton, Doff) = satu kartu; bahan dipilih sesudahnya.
 * v1.28: Papan Ucapan (Bloombox, beli, sewa) ikut disatukan. Jenis lain tetap satu kartu per bahan. `catalog.group` pada data tidak berubah.
 */
export function groupsOf<T extends CatalogProduct>(products: T[]): { group: string; jenis: string; items: T[]; min: number }[] {
  const bahan = new Map<string, Set<string>>();
  for (const { catalog: c } of products) if (/bouquet|buket|papan/i.test(c!.jenis)) bahan.set(c!.jenis, (bahan.get(c!.jenis) || new Set()).add(c!.group));
  const m = new Map<string, T[]>();
  for (const p of [...products].sort((a, b) => (a.catalog!.row || 0) - (b.catalog!.row || 0))) {
    const g = (bahan.get(p.catalog!.jenis)?.size || 0) > 1 ? p.catalog!.jenis : p.catalog!.group;
    if (!m.has(g)) m.set(g, []);
    m.get(g)!.push(p);
  }
  return [...m.entries()].map(([group, items]) => ({ group, jenis: items[0].catalog!.jenis, items, min: Math.min(...items.map((x) => x.price)) }));
}

// ---------------- pemilih varian bertingkat ----------------
/** Tingkat pilihan: bagian varian (" · ") › jumlah kuntum/lembar › pembeda add-on wajib (mis. tanpa/dengan Lace). */
export const levelsOf = (p: CatalogProduct): string[] => [...p.catalog!.varian.split(' · '), unitLabel(p.catalog!), p.catalog!.wajib.map((w) => w.name).join(' + ')];

/** Kartu gabungan (v1.25): isinya lebih dari satu bahan, jadi bahan menjadi tingkat pertama. */
export const isMixed = (items: CatalogProduct[]) => new Set(items.map((p) => p.catalog!.bahan)).size > 1;
/** Jalur pilihan satu SKU di kartunya: [bahan ›] tingkat `levelsIn`. */
export const pathOf = (p: CatalogProduct, items: CatalogProduct[]): string[] =>
  (isMixed(items) ? [p.catalog!.bahan, ...levelsIn(p, items.filter((x) => x.catalog!.bahan === p.catalog!.bahan))] : levelsIn(p, items));

/** Grup dengan bentuk buket sebagai tingkat pertama (Round Bouquet Cello: Biasa / Kriwil). */
const hasShape = (items: CatalogProduct[]) => items.some((p) => /^kriwil$/i.test(levelsOf(p)[0]));
/**
 * Tingkat pilihan satu SKU di antara `items` (satu bahan). v1.25.1: begitu ada varian Kriwil, varian yang tidak menyebut bentuk
 * dibaca sebagai Biasa, jadi bentuk selalu dipilih di awal tanpa harus menulis ulang nama varian lain.
 */
export const levelsIn = (p: CatalogProduct, items: CatalogProduct[]): string[] => {
  const l = levelsOf(p);
  return hasShape(items) && !/^(biasa|kriwil)$/i.test(l[0]) ? ['Biasa', ...l] : l;
};
/** Judul satu tingkat pilihan (v1.21): Bentuk buket › Jenis buket › Jumlah kuntum/lembar. */
export function stepTitle(p: CatalogProduct, level: number, options: string[], items: CatalogProduct[]): string {
  const c = p.catalog!, n = levelsIn(p, items).length - 2, shape = hasShape(items); // n = tingkat jumlah
  if (level === n) return c.satuan === 'lembar' ? 'Jumlah lembar uang' : 'Jumlah kuntum';
  if (level > n) return 'Pelengkap';
  if (shape && level === 0) return 'Bentuk buket';
  if (options.every((o) => /^(\d|uk\.)/i.test(o))) return 'Ukuran';
  return level === (shape ? 1 : 0) ? (/bouquet|buket/i.test(c.jenis) ? 'Jenis buket' : 'Jenis') : 'Varian';
}

/** Pilihan tingkat berikutnya (murni, diuji). `show`: tingkat ditampilkan (lebih dari satu pilihan, atau jenis buket setelah bentuk). */
export function cascade(items: CatalogProduct[], sel: string[]) {
  const off = isMixed(items) ? 1 : 0; // tingkat 0 = bahan
  const paths = new Map(items.map((p) => [p, pathOf(p, items)]));
  const path = (p: CatalogProduct) => paths.get(p)!;
  const steps: { level: number; title: string; show: boolean; options: { value: string; min: number }[]; value: string }[] = [];
  let pool = items;
  let scope = items; // SKU dalam bahan yang dipilih: penentu judul dan bentuk (Biasa/Kriwil)
  for (let k = 0; k < Math.max(0, ...pool.map((p) => path(p).length)); k++) {
    // urutan pilihan mengikuti baris Excel (8, 15, 20 … kuntum), harga = termurah di pilihan itu
    const vals = new Map<string, { min: number; row: number }>();
    for (const p of pool) {
      const v = path(p)[k] ?? '';
      const cur = vals.get(v);
      vals.set(v, { min: Math.min(cur?.min ?? Infinity, skuPrice(p, items)), row: Math.min(cur?.row ?? Infinity, p.catalog!.row ?? 0) });
    }
    // tingkat jumlah: urut angka (5, 8, 10 …), ukuran yang ditambah belakangan tidak lagi di ujung
    const n = pool.every((p) => path(p).length - 2 === k) ? (v: string) => parseInt(v, 10) || 0 : () => 0;
    const options = [...vals.entries()].sort((a, b) => n(a[0]) - n(b[0]) || a[1].row - b[1].row).map(([value, x]) => ({ value, min: x.min }));
    const value = options.length === 1 ? options[0].value : sel[k] !== undefined && vals.has(sel[k]) ? sel[k] : null;
    steps.push({ level: k, title: off && !k ? (/papan/i.test(pool[0].catalog!.jenis) ? 'Beli atau sewa' : 'Bahan') : stepTitle(pool[0], k - off, options.map((o) => o.value), scope), show: options.length > 1 || (k - off === 1 && hasShape(scope) && !!value), options, value: value ?? '' });
    if (value === null) return { steps, product: null as CatalogProduct | null };
    pool = pool.filter((p) => (path(p)[k] ?? '') === value);
    if (off && !k) scope = pool;
  }
  return { steps, product: pool[0] || null };
}

/** Label tombol pilihan: kosong pada tingkat pembeda add-on = "Tanpa <add-on>" (mis. Tanpa Lace). */
export function optionLabel(value: string, options: { value: string }[]): string {
  if (value) return value.replace(/^\((beli|sewa)\)\s*(\S+)$/i, '$1 papan akrilik'); // "(Sewa) Acrylic" di daftar harga
  const other = options.map((o) => o.value).filter(Boolean);
  return other.length === 1 ? `Tanpa ${other[0]}` : 'Standar';
}

// ---------------- pembaca daftar harga (Excel) ----------------
export interface PriceRow { row: number; jenis: string; bahan: string; varian: string; jumlah: number; satuan: 'kuntum' | 'lembar'; harga: number; wajib: Addon[]; opsional: Addon[]; plastik: number; plastik_opsional?: boolean; deskripsi?: string; uang?: boolean; sewa?: boolean; sewa_kampus?: number; antar_kampus?: number; publik?: false }

/** "Lace=20000; Pita=5000" → [{Lace, 20000}, {Pita, 5000}]; "Edelweiss=Gratis" → harga 0; "Edelweiss=50000 [kasir, modal 15000]" → dipilih di Kasir. */
export function parseAddons(s: string): Addon[] {
  return String(s || '').split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const tag = x.match(/\[([^\]]*)\]\s*$/)?.[1] || '';
    const m = x.replace(/\s*\[[^\]]*\]\s*$/, '').match(/^(.*?)\s*[=:]\s*([^=:]*)$/);
    const cost = money(tag.match(/modal\s*([\d.]+)/i)?.[1]);
    return { ...(m ? { name: m[1].trim(), price: money(m[2]) ?? 0 } : { name: x, price: 0 }), ...(/kasir/i.test(tag) ? { kasir: true } : {}), ...(cost ? { cost } : {}) };
  }).filter((a) => a.name);
}
export const formatAddons = (a: Addon[]) => a.map((x) => {
  const tag = [x.kasir && 'kasir', x.cost && `modal ${x.cost}`].filter(Boolean).join(', ');
  return `${x.name}=${x.price}${tag ? ` [${tag}]` : ''}`;
}).join('; ');

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const money = (v: unknown): number | null => {
  const s = clean(v);
  if (!s) return null;
  if (/^gratis$/i.test(s)) return 0;
  const n = Number(s.replace(/[^\d]/g, ''));
  return /\d/.test(s) && Number.isFinite(n) ? n : null;
};
const isMoneyVarian = (s: string) => /\b(uang|money)\b/i.test(s);

/**
 * Baca lembar daftar harga. `grid[r][c]` = teks sel (baris & kolom mulai 0, sel gabungan sudah diisi semua).
 * Tabel 1 (judul: No | Jenis | Bahan | Varian | Tangkai | Harga | Add-On Wajib | Harga | Add-On Opsional | Harga | Plastik)
 * dan tabel 2 (judul: Nama Produk | Ukuran | Jenis Sticker | Varian | Tangkai Bunga | Harga | Deskripsi) dikenali dari judulnya.
 * Sel kosong Jenis/Bahan/Varian mengikuti baris di atasnya; baris tanpa harga dilewati; "Gratis" = 0.
 */
export function parsePriceList(grid: string[][]): { rows: PriceRow[]; warnings: string[] } {
  const rows: PriceRow[] = [];
  const warnings: string[] = [];
  let mode: 0 | 1 | 2 | 3 = 0;
  let col: Record<string, number> = {};
  let ctx: Record<string, string> = {};
  let lembar = false;
  const get = (r: string[], k: string) => (col[k] === undefined ? '' : clean(r[col[k]]));
  for (let i = 0; i < grid.length; i++) {
    const r = grid[i] || [];
    const cells = r.map(clean);
    const low = cells.map((x) => x.toLowerCase());
    // v1.13: format datar (template "Contoh template"): satu baris = satu SKU, judul kolom "Harga Dasar"
    if (low.includes('jenis') && low.includes('harga dasar')) {
      mode = 3; ctx = {};
      const f = (re: RegExp) => low.findIndex((x) => re.test(x));
      col = { jenis: low.indexOf('jenis'), bahan: low.indexOf('bahan'), varian: low.indexOf('varian'), jumlah: f(/^jumlah$|tangkai|kuntum|lembar/), satuan: low.indexOf('satuan'), harga: low.indexOf('harga dasar'),
        wajib: f(/add-?on wajib/), opsional: f(/add-?on opsional/), plastik: low.indexOf('plastik'), plastikOps: f(/plastik opsional/), sewa: f(/^sewa/), sewaKampus: low.indexOf('tarif kampus'), antarKampus: low.indexOf('antar jemput kampus'), publik: low.indexOf('publik'), deskripsi: low.indexOf('deskripsi') };
      continue;
    }
    if (low.includes('jenis') && low.includes('harga') && low.includes('varian')) {
      mode = 1; ctx = {}; lembar = false;
      const hargaIdx = low.map((x, k) => (x === 'harga' ? k : -1)).filter((k) => k >= 0);
      col = { jenis: low.indexOf('jenis'), bahan: low.indexOf('bahan'), varian: low.indexOf('varian'), jumlah: low.findIndex((x) => /tangkai|kuntum/.test(x)), harga: hargaIdx[0], wajib: low.findIndex((x) => /add-?on wajib/.test(x)), wajibHarga: hargaIdx[1], opsional: low.findIndex((x) => /add-?on opsional/.test(x)), opsionalHarga: hargaIdx[2], plastik: low.indexOf('plastik') };
      continue;
    }
    if (low.includes('nama produk')) {
      mode = 2; ctx = { jenis: ctx.jenis || '' };
      col = { jenis: low.indexOf('nama produk') - 1, bahan: low.indexOf('nama produk'), ukuran: low.indexOf('ukuran'), sticker: low.indexOf('jenis sticker'), varian: low.indexOf('varian'), jumlah: low.findIndex((x) => /tangkai|kuntum/.test(x)), harga: low.indexOf('harga'), deskripsi: low.indexOf('deskripsi') };
      continue;
    }
    if (!mode) continue;
    if (mode === 3) {
      const j = get(r, 'jenis'), b = get(r, 'bahan');
      if (j) { ctx = { jenis: j }; }
      if (b || j) ctx.bahan = b;
      const harga = money(get(r, 'harga'));
      if (harga === null) continue;
      const varian = get(r, 'varian').split(/\s*(?:>|·)\s*/).filter(Boolean).join(' · ');
      if (!ctx.jenis) { warnings.push(`Baris ${i + 1}: Jenis kosong, dilewati`); continue; }
      const satuan = /lembar/i.test(get(r, 'satuan')) ? 'lembar' as const : 'kuntum' as const;
      const yes = (k: string) => /^(ya|y|yes|1|true|✓|v)$/i.test(get(r, k));
      rows.push({
        row: i + 1, jenis: ctx.jenis, bahan: ctx.bahan || '', varian, jumlah: Number(get(r, 'jumlah').replace(/[^\d]/g, '')) || 0, satuan, harga,
        wajib: parseAddons(get(r, 'wajib')), opsional: parseAddons(get(r, 'opsional')), plastik: money(get(r, 'plastik')) ?? 0,
        plastik_opsional: yes('plastikOps') || undefined, uang: satuan === 'lembar' || undefined, sewa: yes('sewa') || undefined,
        sewa_kampus: (yes('sewa') && money(get(r, 'sewaKampus'))) || undefined, antar_kampus: yes('sewa') ? money(get(r, 'antarKampus')) ?? undefined : undefined,
        deskripsi: get(r, 'deskripsi') || undefined, publik: col.publik >= 0 && /^(tidak|no|n|0|false)$/i.test(get(r, 'publik')) ? false : undefined,
      });
      continue;
    }
    if (low.some((x) => /jumlah lembar uang/.test(x))) { lembar = true; continue; }
    if (mode === 1) {
      const j = get(r, 'jenis'), b = get(r, 'bahan'), v = get(r, 'varian');
      if (j) { ctx = { jenis: j }; lembar = false; }
      if (b) { ctx.bahan = b; delete ctx.varian; }
      if (v) { if (v !== ctx.varian && !isMoneyVarian(v)) lembar = false; ctx.varian = v; }
      const harga = money(get(r, 'harga'));
      if (harga === null) continue;
      if (!ctx.jenis || !ctx.varian) { warnings.push(`Baris ${i + 1}: jenis/varian kosong, dilewati`); continue; }
      const wn = get(r, 'wajib'), wp = money(get(r, 'wajibHarga'));
      const on = get(r, 'opsional'), op = money(get(r, 'opsionalHarga'));
      const varian = ctx.varian;
      rows.push({
        row: i + 1, jenis: ctx.jenis, bahan: ctx.bahan || '', varian, jumlah: Number(get(r, 'jumlah').replace(/[^\d]/g, '')) || 0,
        satuan: lembar || isMoneyVarian(varian) ? 'lembar' : 'kuntum', harga,
        wajib: wn ? [{ name: wn, price: wp ?? 0 }] : [], opsional: on ? [{ name: on, price: op ?? 0 }] : [],
        plastik: money(get(r, 'plastik')) ?? 0, uang: isMoneyVarian(varian),
      });
    } else {
      for (const k of ['jenis', 'bahan', 'ukuran', 'sticker', 'varian', 'deskripsi']) { const x = get(r, k); if (x) ctx[k] = x; }
      const harga = money(get(r, 'harga'));
      if (harga === null) continue;
      rows.push({
        row: i + 1, jenis: ctx.jenis || 'Papan Ucapan', bahan: ctx.bahan || '', varian: [ctx.ukuran, ctx.sticker, ctx.varian].filter(Boolean).join(' · '),
        jumlah: Number(get(r, 'jumlah').replace(/[^\d]/g, '')) || 0, satuan: 'kuntum', harga, wajib: [], opsional: [], plastik: 0,
        deskripsi: ctx.deskripsi, sewa: /sewa/i.test(ctx.bahan || ''),
      });
    }
  }
  // plastik kosong pada varian yang boleh memakai plastik (Jilbab): jadi opsi pelanggan dengan nilai plastik umum
  const vals = rows.map((r) => r.plastik).filter((x) => x > 0);
  const common = vals.sort((a, b) => vals.filter((v) => v === b).length - vals.filter((v) => v === a).length)[0] || 0;
  for (const r of rows) if (mode !== 3 && !r.plastik && /jilbab|hijab/i.test(r.varian) && common) { r.plastik = common; r.plastik_opsional = true; }
  if (!rows.length) warnings.push('Tidak ada baris harga yang terbaca. Pastikan judul kolom "Jenis", "Varian", "Harga" ada.');
  return { rows, warnings };
}

/** FNV-1a 32 bit, base36: ID deterministik agar impor ulang daftar yang sama tidak menggandakan produk. */
export function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'x';

/** Produk & kategori dari baris daftar harga. Baris kembar (beda add-on wajib saja) diberi akhiran "+ add-on". */
export function productsFromRows(rows: PriceRow[], list: string) {
  const key = (r: PriceRow) => [r.jenis, r.bahan, r.varian, r.jumlah].join('|');
  const count = new Map<string, number>();
  for (const r of rows) count.set(key(r), (count.get(key(r)) || 0) + 1);
  const cats = new Map<string, { id: string; name: string; sort: number }>();
  const products = rows.map((r) => {
    const group = r.bahan ? `${r.jenis} · ${r.bahan}` : r.jenis;
    if (!cats.has(r.jenis)) cats.set(r.jenis, { id: `cat-pl-${slug(r.jenis)}`, name: r.jenis, sort: 100 + cats.size });
    const dup = (count.get(key(r)) || 0) > 1 && r.wajib.length;
    // v1.20: harga (jasa) buket uang sudah termasuk bunganya: harga add-on wajib dilebur, namanya tetap jadi petunjuk perangkai
    const incl = r.uang ? r.wajib.reduce((s, w) => s + w.price, 0) : 0;
    const wajib = r.uang ? r.wajib.map((w) => ({ ...w, price: 0 })) : r.wajib;
    const c: CatalogInfo = {
      list, group, jenis: r.jenis, bahan: r.bahan, varian: r.varian, jumlah: r.jumlah || undefined, satuan: r.jumlah ? r.satuan : undefined,
      wajib, opsional: r.opsional, plastik: r.plastik, plastik_opsional: r.plastik_opsional, uang: r.uang || undefined, sewa: r.sewa || undefined,
      sewa_kampus: r.sewa_kampus, antar_kampus: r.antar_kampus, deskripsi: r.deskripsi, row: r.row,
    };
    const name = [r.jenis, r.bahan, r.varian.replace(/ · /g, ' '), unitLabel(c), dup ? `+ ${r.wajib.map((w) => w.name).join(' + ')}` : ''].filter(Boolean).join(' ');
    const id = `pl${list}-${fnv(key(r) + '|' + r.wajib.map((w) => w.name).join('+'))}`;
    return { id, name, price: r.harga + incl, cost: 0, type: 'buket' as const, category_id: cats.get(r.jenis)!.id, active: true, public: r.publik !== false, catalog: c };
  });
  return { products, categories: [...cats.values()] };
}

// ---------------- sewa papan akrilik ----------------
/** Batas kembali = mulai + (hari maksimum di keranjang) × 24 jam. */
export function rentalDueBack(startIso: string, items: Pick<OrderItem, 'choice'>[]): { days: number; due: string } | null {
  const days = Math.max(0, ...items.map((i) => (i.choice?.sewa ? Math.max(1, i.choice.sewa.hari || 1) : 0)));
  if (!days) return null;
  return { days, due: new Date(new Date(startIso).getTime() + days * 24 * 3600e3).toISOString() };
}

/** Nama tujuan tetap bila ada baris sewa ke tujuan itu (antar + jemput sudah di dalam harga item). */
export const rentalKampus = (items: Pick<OrderItem, 'choice'>[]) => items.find((i) => i.choice?.sewa?.kampus)?.choice?.sewa?.kampus || null;

/** Ongkir sewa = antar + jemput (pulang pergi) = 2 × ongkir sekali jalan; tujuan tetap = 0 (sudah di dalam harga item). */
export const rentalFee = (oneWay: number, kampus: string | null) => (kampus ? 0 : 2 * oneWay);

export interface FineInput { flowersLost: number; tripodLost: boolean; boardLost: boolean; lateMs: number; perDay: number }
/**
 * Denda pengembalian sewa. Tarif diatur owner (v1.32, `Denda`): bunga hilang per kuntum, tripod hilang, papan akrilik rusak/hilang
 * beserta bunga (menggantikan denda bunga), terlambat = ⌈jam terlambat ÷ 24⌉ × persen tarif sewa per 24 jam. Tarif 0 = tidak ditagih.
 */
export function rentalFines(f: FineInput, d: Denda = DENDA_BAWAAN) {
  const lines: { label: string; amount: number }[] = [];
  if (f.boardLost) lines.push({ label: 'Papan akrilik rusak/hilang beserta bunga', amount: d.papan });
  else if (f.flowersLost > 0) lines.push({ label: `Bunga hilang ${f.flowersLost} kuntum × ${rpN(d.bunga)}`, amount: f.flowersLost * d.bunga });
  if (f.tripodLost) lines.push({ label: 'Tripod hilang', amount: d.tripod });
  const periods = f.lateMs > 0 ? Math.ceil(f.lateMs / (24 * 3600e3)) : 0, tarif = Math.round((f.perDay * d.telat) / 100);
  if (periods) lines.push({ label: `Terlambat ${periods} × 24 jam × ${rpN(tarif)}`, amount: periods * tarif });
  const ditagih = lines.filter((l) => l.amount > 0);
  return { lines: ditagih, total: ditagih.reduce((s, l) => s + l.amount, 0), periods };
}

// ---------------- v1.13: foto varian, thumbnail grup, filter Kasir, template daftar harga ----------------
/** Kunci SKU lintas versi daftar harga: "pl2612-abc" dan "pl2701-abc" adalah SKU yang sama. */
export const skuKey = (id: string) => id.replace(/^pl\d{4}-/, '');
const sameMoney = (a: CatalogProduct, b: CatalogProduct) => !!a.catalog?.uang && !!b.catalog?.uang && a.catalog.group === b.catalog.group && a.catalog.varian === b.catalog.varian;
const byRow = <T extends CatalogProduct>(xs: T[]) => [...xs].sort((a, b) => (a.catalog?.row ?? 0) - (b.catalog?.row ?? 0));

/**
 * Foto satu SKU. v1.25.2: setiap ukuran menyimpan fotonya sendiri. Buket uang yang belum berfoto meminjam foto ukuran lain pada
 * varian yang sama (`from` = pemilik foto); pinjaman hanya untuk tampilan, ditandai di layar, dan tidak pernah ditulis ke data.
 */
export function photoFrom<T extends CatalogProduct>(p: T, items: T[]): { photo?: string; from?: T } {
  if (p.photo) return { photo: p.photo };
  const from = p.catalog?.uang ? byRow(items.filter((x) => sameMoney(x, p))).find((x) => x.photo) : undefined;
  return from ? { photo: from.photo, from } : {};
}
export const photoOf = (p: CatalogProduct, items: CatalogProduct[]): string | undefined => photoFrom(p, items).photo;
/** Thumbnail kartu grup: SKU pilihan owner (cocok lintas versi daftar harga), atau foto SKU pertama yang punya foto. */
export function groupThumb(items: CatalogProduct[], thumbId?: string): { photo?: string; productId?: string } {
  const pick = thumbId ? items.find((p) => p.id === thumbId) || items.find((p) => skuKey(p.id) === skuKey(thumbId)) : undefined;
  const ph = pick && photoOf(pick, items);
  if (pick && ph) return { photo: ph, productId: pick.id };
  const first = byRow(items).find((p) => photoOf(p, items));
  return first ? { photo: photoOf(first, items), productId: first.id } : {};
}
/** Impor versi baru: foto, deskripsi, komposisi, dan HPP (bila berkas tidak memuatnya) ikut dari SKU yang sama di versi sebelumnya. */
export function carryOver<T extends { id: string; photo?: string; description?: string; cost?: number }>(fresh: T[], existing: (CatalogProduct & { updated_at?: string })[]): T[] {
  const prev = new Map<string, CatalogProduct>();
  for (const p of [...existing].filter((x) => x.catalog && !x.deleted).sort((a, b) => (a.catalog!.list || '').localeCompare(b.catalog!.list || ''))) {
    // kunci = ID SKU dan isi katalog (SKU yang diubah manual di halaman Produk tetap cocok dengan baris impor berikutnya)
    for (const k of new Set([skuKey(p.id), skuKey(catalogId('0000', { ...p.catalog!, jumlah: p.catalog!.jumlah || 0 }))])) {
      const cur = prev.get(k);
      prev.set(k, { ...cur, ...p, katalog: p.katalog, photo: p.photo || cur?.photo, description: p.description || cur?.description });
    }
  }
  const ids = new Set(existing.map((p) => p.id));
  return fresh.map((x) => {
    const o = prev.get(skuKey(x.id));
    // potongan "tanpa bunga" tidak ada di berkas daftar harga: selalu ikut dari SKU lama
    const c = (x as { catalog?: CatalogInfo }).catalog, tb = o?.catalog?.tanpa_bunga;
    const p = c?.uang && c.tanpa_bunga === undefined && tb !== undefined ? { ...x, catalog: { ...c, tanpa_bunga: tb } } : x;
    if (ids.has(p.id)) return p; // ID sama = versi sama: data lama tidak disentuh (patch tanpa foto)
    return o ? { ...p, ...(o.composition?.length && !('composition' in p) ? {composition: o.composition} : {}), ...(o.cost && !p.cost ? { cost: o.cost } : {}), ...(o.photo && !p.photo ? { photo: o.photo } : {}), ...(o.description && !p.description ? { description: o.description } : {}), ...(diKatalog(o) ? {} : { katalog: false }) } : p;
  });
}

/** Filter Kasir buatan owner: kata kunci (semua kata harus cocok) atau terlaris N hari. */
export interface KasirFilter { id: string; label: string; kind: 'kata' | 'terlaris'; query?: string; days?: number; limit?: number }
export const DEFAULT_FILTERS: KasirFilter[] = [{ id: 'f-thumbelina', label: 'Thumbelina', kind: 'kata', query: 'thumbelina' }];
export function filterHit(p: CatalogProduct, query: string): boolean {
  const hay = `${p.name} ${p.sku || ''} ${p.catalog?.group || ''} ${p.catalog?.varian || ''}`;
  const words = searchText(query).split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => searchText(hay).includes(w));
}
/** SKU terlaris: Σ qty per SKU (lintas versi daftar harga) dari pesanan tidak batal sejak `sinceIso`, dipetakan ke produk yang dijual sekarang. */
export function bestSellers<T extends CatalogProduct>(orders: { created_at?: string; void?: boolean; items: { product_id?: string; qty: number }[] }[], sellable: T[], sinceIso: string, limit = 12): { product: T; qty: number }[] {
  const qty = new Map<string, number>();
  for (const o of orders) {
    if (o.void || !o.created_at || o.created_at < sinceIso) continue;
    for (const it of o.items || []) if (it.product_id) qty.set(skuKey(it.product_id), (qty.get(skuKey(it.product_id)) || 0) + it.qty);
  }
  return sellable.map((product) => ({ product, qty: qty.get(skuKey(product.id)) || 0 })).filter((x) => x.qty > 0)
    .sort((a, b) => b.qty - a.qty || (a.product.catalog?.row ?? 0) - (b.product.catalog?.row ?? 0)).slice(0, limit);
}

/** Thumbnail kartu: pilihan owner untuk kartu itu; kartu gabungan tanpa pilihan = foto kartu bahan pertama yang punya foto. */
export function cardThumb(items: CatalogProduct[], thumbs: Record<string, string>, card: string) {
  if (!thumbs[card] && isMixed(items)) for (const g of new Set(byRow(items).map((p) => p.catalog!.group))) {
    const t = groupThumb(items.filter((p) => p.catalog!.group === g), thumbs[g]);
    if (t.photo) return t;
  }
  return groupThumb(items, thumbs[card]);
}

/** Judul kolom template daftar harga ideal (format datar, satu baris = satu SKU). */
export const TEMPLATE_HEADER = ['Jenis', 'Bahan', 'Varian', 'Jumlah', 'Satuan', 'Harga Dasar', 'Add-On Wajib', 'Add-On Opsional', 'Plastik', 'Plastik Opsional', 'Sewa 24 Jam', 'Publik', 'Deskripsi', 'Tarif Kampus'];
export const TEMPLATE_GUIDE: string[][] = [
  ['Kolom', 'Isi', 'Contoh'],
  ['Jenis', 'Wajib. Jenis produk; menjadi kategori di Kasir.', 'Hand Bouquet'],
  ['Bahan', 'Bahan pembungkus. Jenis + Bahan = satu kartu grup di Kasir.', 'Cello'],
  ['Varian', 'Pilihan bertingkat dipisah tanda >. Kosongkan bila tidak ada.', '25 cm > Cutting Sticker XL > Full Bunga; Kriwil > Satin'],
  ['Jumlah', 'Angka kuntum bunga atau lembar uang.', '10'],
  ['Satuan', 'kuntum, atau lembar untuk buket uang (pelanggan memilih uang sendiri / dari toko).', 'kuntum'],
  ['Harga Dasar', 'Wajib. Angka tanpa titik/Rp. Patokan DP 50% (≥ 300.000) dan plastik gratis (≤ 300.000).', '150000'],
  ['Add-On Wajib', 'Pembeda varian kembar (mis. tanpa/dengan Lace): harganya ditambahkan pada varian itu. Tanpa varian kembar tidak ditagih; masukkan ke Harga Dasar. Nama=harga, beberapa dipisah ;', 'Lace=20000; Pita=5000'],
  ['Add-On Opsional', 'Dipilih pelanggan. Nama=harga, beberapa dipisah ; Tambahkan [kasir, modal 15000] bila juga dipilih di Kasir.', 'Edelweiss + Tile=50000'],
  ['Plastik', 'Harga plastik. Gratis & tidak ditulis bila harga dasar ≤ 300.000. Kosong = tanpa plastik.', '5000'],
  ['Plastik Opsional', 'Ya bila pelanggan boleh memilih tanpa plastik (mis. Jilbab).', 'Ya'],
  ['Sewa 24 Jam', 'Ya untuk produk sewa: Harga Dasar = tarif per 24 jam di luar kampus (ongkir × 2 dihitung di checkout).', 'Ya'],
  ['Publik', 'Tidak = disembunyikan dari halaman pemesanan pelanggan /pesan. Kosong = tampil.', 'Tidak'],
  ['Deskripsi', 'Keterangan yang tampil di panel Kasir dan halaman /pesan.', 'Bunga segar, wrapping 2 lapis'],
  ['Tarif Kampus', 'Khusus sewa: harga awal per 24 jam untuk tujuan tetap, sebelum diubah di Pengaturan › Promo, poin & ongkir. Kosong = Harga Dasar.', '50000'],
  ['', '', ''],
  ['Aturan', 'Satu baris = satu SKU (kombinasi varian + jumlah + add-on wajib). Jenis/Bahan kosong mengikuti baris di atasnya.', ''],
  ['', 'Impor ulang dengan tanggal berlaku baru membuat versi baru; versi lama diarsipkan, histori transaksi tetap, foto & deskripsi ikut pindah.', ''],
];
const EXAMPLE_ROWS: (string | number)[][] = [
  ['Hand Bouquet', 'Cello', 'Bunga Biasa', 3, 'kuntum', 35000, '', '', 3000, '', '', '', 'Contoh baris'],
  ['Hand Bouquet', 'Jute', 'Thumbelina', 10, 'kuntum', 120000, 'Lace=20000', '', 3000, '', '', '', ''],
  ['Hand Bouquet', 'Cello', 'Uang', 20, 'lembar', 90000, 'Bunga 3 kuntum=15000', '', 3000, '', '', '', ''],
  ['Papan Ucapan', '(Sewa) Acrylic', '50 x 80cm 2mm > Biasa > Full Bunga', 10, 'kuntum', 65000, '', '', '', '', 'Ya', '', 'Wajib meninggalkan kartu identitas', 50000],
];
/** Isi lembar "Daftar Harga": katalog yang sedang dijual (urut baris), atau contoh bila belum ada. */
export function templateGrid(items: CatalogProduct[]): (string | number)[][] {
  const rows = byRow(items.filter((p) => p.catalog)).map((p) => {
    const c = p.catalog!;
    return [c.jenis, c.bahan, c.varian.split(' · ').join(' > '), c.jumlah || '', c.jumlah ? unitOf(c) : '', p.price, formatAddons(c.wajib), formatAddons(c.opsional),
      c.plastik || '', c.plastik_opsional ? 'Ya' : '', c.sewa ? 'Ya' : '', p.public === false ? 'Tidak' : '', p.description || c.deskripsi || '',
      c.sewa_kampus ?? ''];
  });
  return [TEMPLATE_HEADER, ...(rows.length ? rows : EXAMPLE_ROWS)];
}

// ---------------- v1.14: tambah/ubah SKU daftar harga dari halaman Produk ----------------
export interface CatalogDraft {
  jenis: string; bahan: string; levels: string[]; // levels = varian › sub varian › sub varian 2 (kosong diabaikan)
  jumlah: number; satuan: 'kuntum' | 'lembar'; harga: number;
  wajib: Addon[]; opsional: Addon[]; plastik: number; plastik_opsional?: boolean; tanpa_bunga?: number; sewa?: boolean; sewa_kampus?: number; antar_kampus?: number; publik?: boolean; deskripsi?: string;
}
const trimAll = (a: Addon[]) => a.map((x) => ({ name: clean(x.name), price: Math.max(0, Math.round(Number(x.price) || 0)), ...(x.kasir ? { kasir: true } : {}), ...(x.cost ? { cost: Math.max(0, Math.round(x.cost)) } : {}) })).filter((x) => x.name);
/** ID SKU = rumus impor (productsFromRows): pl<list>-fnv(jenis|bahan|varian|jumlah|nama add-on wajib). */
export const catalogId = (list: string, c: Pick<CatalogInfo, 'jenis' | 'bahan' | 'varian' | 'wajib'> & { jumlah?: number }) =>
  `pl${list}-${fnv([c.jenis, c.bahan, c.varian, c.jumlah || 0].join('|') + '|' + c.wajib.map((w) => w.name).join('+'))}`;
/** Versi daftar harga yang sedang berlaku (terbaru di antara SKU yang dijual); tanpa SKU = YYMM bulan ini. */
export function currentList(products: CatalogProduct[], now = new Date()): string {
  const lists = products.filter((p) => p.catalog && isSellable(p, now.toISOString())).map((p) => p.catalog!.list).sort();
  return lists.pop() || `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
}
/** Pilihan isian bertingkat dari katalog yang ada (untuk dropdown): jenis → bahan → varian › sub varian, nama add-on + harga tersering. */
export function catalogOptions(products: CatalogProduct[], d: Pick<CatalogDraft, 'jenis' | 'bahan' | 'levels'>) {
  const cat = products.filter((p) => p.catalog && !p.deleted).map((p) => p.catalog!);
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const sameJ = cat.filter((c) => c.jenis === d.jenis);
  const sameB = sameJ.filter((c) => c.bahan === d.bahan);
  const lv = (c: CatalogInfo) => c.varian.split(' · ');
  const levels = [0, 1, 2].map((k) => uniq((sameB.length ? sameB : sameJ).filter((c) => lv(c).slice(0, k).join(' · ') === d.levels.slice(0, k).join(' · ')).map((c) => lv(c)[k] || '')));
  const priceOf = new Map<string, Map<number, number>>();
  for (const c of cat) for (const a of [...c.wajib, ...c.opsional]) {
    const m = priceOf.get(a.name) || new Map<number, number>();
    m.set(a.price, (m.get(a.price) || 0) + 1);
    priceOf.set(a.name, m);
  }
  const addons = [...priceOf.entries()].map(([name, m]) => ({ name, price: [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] })).sort((a, b) => a.name.localeCompare(b.name));
  return { jenis: uniq(cat.map((c) => c.jenis)), bahan: uniq(sameJ.map((c) => c.bahan)), levels, addons, plastik: uniq(cat.map((c) => String(c.plastik || ''))).map(Number).filter(Boolean) };
}
/** Rancangan → produk siap simpan (murni, diuji). `editing` = produk yang diubah (ID, versi, baris dipertahankan). */
export function buildCatalogProduct(d: CatalogDraft, all: (CatalogProduct & { category_id?: string })[], editing?: CatalogProduct, now = new Date()) {
  const errors: string[] = [];
  const jenis = clean(d.jenis), bahan = clean(d.bahan);
  const varian = d.levels.map(clean).filter(Boolean).join(' · ');
  if (!jenis) errors.push('Jenis buket wajib diisi');
  if (!(d.harga > 0)) errors.push('Harga dasar wajib diisi');
  const wajib = trimAll(d.wajib), opsional = trimAll(d.opsional);
  const list = editing?.catalog?.list || currentList(all, now);
  const group = bahan ? `${jenis} · ${bahan}` : jenis;
  const jumlah = Math.max(0, Math.round(d.jumlah || 0));
  // v1.30: ID dibentuk dari isi saat dibuat dan tidak ikut berubah. SKU yang pernah diganti namanya masih memegang ID isi lamanya,
  // jadi SKU baru berisi nama lama itu memakai ID lain agar tidak menimpanya.
  let id = editing?.id || catalogId(list, { jenis, bahan, varian, jumlah, wajib });
  for (let n = 2; !editing && all.some((p) => p.id === id && !p.deleted); n++) id = catalogId(list, { jenis, bahan, varian: `${varian}#${n}`, jumlah, wajib });
  const sameKey = all.filter((p) => p.id !== editing?.id && p.catalog?.list === list && !p.deleted && p.catalog.jenis === jenis && p.catalog.bahan === bahan && p.catalog.varian === varian && (p.catalog.jumlah || 0) === jumlah);
  const clash = sameKey.find((p) => p.catalog!.wajib.map((w) => w.name).join('+') === wajib.map((w) => w.name).join('+'));
  if (clash) errors.push(`Kombinasi ini sudah ada: ${clash.name}`);
  const inList = all.filter((p) => p.catalog?.list === list && !p.deleted);
  const inGroup = inList.filter((p) => p.catalog!.group === group && p.id !== editing?.id);
  const maxRow = (xs: CatalogProduct[]) => Math.max(0, ...xs.map((p) => p.catalog!.row || 0));
  // baris baru: setelah SKU terakhir di grupnya (+0,01), atau setelah seluruh daftar bila grup baru
  const row = editing?.catalog?.row ?? (inGroup.length ? Math.round((maxRow(inGroup) + 0.01) * 100) / 100 : Math.floor(maxRow(inList)) + 1);
  const satuan = d.satuan === 'lembar' ? 'lembar' as const : 'kuntum' as const;
  const catalog: CatalogInfo = {
    list, group, jenis, bahan, varian, jumlah: jumlah || undefined, satuan: jumlah ? satuan : undefined, wajib, opsional,
    plastik: Math.max(0, Math.round(d.plastik || 0)), plastik_opsional: d.plastik_opsional || undefined, uang: satuan === 'lembar' || undefined, sewa: d.sewa || undefined,
    ...(satuan === 'lembar' && d.tanpa_bunga !== undefined ? { tanpa_bunga: Math.max(0, Math.round(d.tanpa_bunga)) } : {}),
    sewa_kampus: (d.sewa && Math.round(d.sewa_kampus || 0)) || undefined, antar_kampus: d.sewa && d.antar_kampus !== undefined ? Math.max(0, Math.round(d.antar_kampus)) : undefined,
    deskripsi: editing?.catalog?.deskripsi, row,
  };
  const dup = sameKey.length > 0 && wajib.length > 0;
  const name = [jenis, bahan, varian.replace(/ · /g, ' '), unitLabel(catalog), dup ? `+ ${wajib.map((w) => w.name).join(' + ')}` : ''].filter(Boolean).join(' ');
  return {
    errors, id, isNew: !editing, category: { id: `cat-pl-${slug(jenis || 'x')}`, name: jenis },
    product: { name, price: Math.round(d.harga), type: 'buket' as const, catalog, public: d.publik !== false, ...(d.deskripsi !== undefined ? { description: d.deskripsi } : {}) },
  };
}
/** Rancangan dari produk yang ada (untuk mengubah). */
export function draftOf(p?: CatalogProduct): CatalogDraft {
  const c = p?.catalog;
  return {
    jenis: c?.jenis || '', bahan: c?.bahan || '', levels: ((v) => [...v, '', '', ''].slice(0, Math.max(3, v.length)))(c?.varian ? c.varian.split(' · ') : []),
    jumlah: c?.jumlah || 0, satuan: c?.satuan === 'lembar' || c?.uang ? 'lembar' : 'kuntum', harga: p?.price || 0,
    wajib: c?.wajib.map((a) => ({ ...a })) || [], opsional: c?.opsional.map((a) => ({ ...a })) || [], plastik: c?.plastik || 0,
    plastik_opsional: c?.plastik_opsional, tanpa_bunga: c?.tanpa_bunga, sewa: c?.sewa, sewa_kampus: c?.sewa_kampus, antar_kampus: c?.antar_kampus, publik: p?.public !== false, deskripsi: (p as { description?: string } | undefined)?.description,
  };
}
