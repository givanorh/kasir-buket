// v1.12: katalog varian (daftar harga dari Excel) dan aturan harga. Murni (tanpa Dexie/React) agar dipakai juga oleh
// halaman pelanggan `/pesan` dan diuji langsung.
//
// Aturan harga satu baris (per unit):
//   harga = dasar + Σ add-on wajib + Σ add-on opsional dipilih + plastik + uang dari toko + sewa
//   plastik: harga dasar ≤ Rp 300.000 → gratis (tidak ditagih, tidak ditulis); > Rp 300.000 → ditagih & ditulis.
//   uang dari toko (Money Flower / Uang): + jumlah lembar × pecahan (uang titipan, HPP = nominal) + Rp 15.000 per buket.
//   sewa akrilik: dasar per 24 jam × jumlah hari; kampus (Almaksum, Akbid, Unipal) + Rp 5.000 sekali, gratis antar-jemput.
import type { ItemPart, OrderItem } from './types';

export interface Addon { name: string; price: number }
export interface CatalogInfo {
  list: string; // versi daftar harga, mis. "2612"
  group: string; // "Round Bouquet · Cello"
  jenis: string;
  bahan: string;
  varian: string;
  jumlah?: number; // tangkai/lembar; 0/kosong = tidak ditampilkan
  satuan?: 'tangkai' | 'lembar';
  wajib: Addon[];
  opsional: Addon[];
  plastik: number; // nilai plastik (0 = tanpa plastik)
  plastik_opsional?: boolean; // pelanggan boleh memilih pakai/tidak (mis. Jilbab)
  uang?: boolean; // buket uang: uang dari pelanggan atau toko
  sewa?: boolean; // sewa papan akrilik per 24 jam
  deskripsi?: string;
  row?: number; // baris di Excel
}

export interface Choice {
  opsional?: string[];
  plastik?: boolean; // hanya untuk plastik_opsional
  uang?: { sumber: 'pelanggan' | 'toko'; pecahan?: number };
  sewa?: { hari: number; kampus?: string | null };
}

export const PLASTIK_FREE_MAX = 300000;
export const UANG_TOKO_FEE = 15000;
export const PECAHAN = [1000, 2000, 5000, 10000, 20000, 50000, 100000];
export const RENTAL = { kampus: ['Almaksum', 'Akbid', 'Unipal'], kampusSurcharge: 5000, flowerFine: 10000, tripodFine: 100000, boardFine: 400000 };

const rpN = (n: number) => Math.round(n).toLocaleString('id-ID');

export interface Priced { unit: number; base: number; parts: ItemPart[]; spec: string[]; cost: number }

/** Harga satu unit berikut rincian (parts, untuk struk/gambar) dan spesifikasi tanpa harga (spec, untuk tiket produksi). */
export function priceItem(c: CatalogInfo, base: number, ch: Choice = {}): Priced {
  const parts: ItemPart[] = [];
  const spec: string[] = [];
  let cost = 0;
  for (const a of c.wajib) { parts.push({ label: a.name, amount: a.price, kind: 'wajib' }); spec.push(`+ ${a.name}`); }
  for (const a of c.opsional) {
    if (!ch.opsional?.includes(a.name)) continue;
    parts.push({ label: a.name, amount: a.price, kind: 'opsional' });
    spec.push(`+ ${a.name}`);
  }
  if (c.plastik > 0) {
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
    if (ch.sewa?.kampus) parts.push({ label: 'Tarif kampus (gratis antar-jemput)', amount: RENTAL.kampusSurcharge, kind: 'sewa' });
    spec.push(`SEWA ${hari} x 24 jam${ch.sewa?.kampus ? ` (${ch.sewa.kampus})` : ''}`);
  }
  const unit = base + parts.reduce((s, p) => s + p.amount, 0);
  return { unit, base, parts, spec, cost };
}

export interface CatalogProduct { id: string; name: string; price: number; cost?: number; catalog?: CatalogInfo; active?: boolean; deleted?: boolean; valid_from?: string | null; valid_until?: string | null; type?: string; sku?: string }

/** Baris keranjang dari produk katalog + pilihan. */
export function catalogItem(p: CatalogProduct, ch: Choice = {}, qty = 1): OrderItem {
  const c = p.catalog!;
  const r = priceItem(c, p.price, ch);
  return {
    product_id: p.id, name: p.name, sku: p.sku, qty, price: r.unit, base_price: r.base, cost: (p.cost || 0) + r.cost, discount: 0,
    type: 'buket', parts: r.parts, spec: r.spec, choice: ch,
  };
}

/** Bisa dijual pada saat `now`: aktif, tidak dihapus, dalam rentang berlaku daftar harga. */
export function isSellable(p: Pick<CatalogProduct, 'active' | 'deleted' | 'valid_from' | 'valid_until'>, now = new Date().toISOString()): boolean {
  if (p.active === false || p.deleted) return false;
  if (p.valid_from && now < p.valid_from) return false;
  if (p.valid_until && now >= p.valid_until) return false;
  return true;
}

export const unitLabel = (c: Pick<CatalogInfo, 'jumlah' | 'satuan'>) => (c.jumlah ? `${c.jumlah} ${c.satuan || 'tangkai'}` : '');

/** Kelompok untuk kartu Kasir & halaman pelanggan, urut sesuai baris Excel. */
export function groupsOf<T extends CatalogProduct>(products: T[]): { group: string; jenis: string; items: T[]; min: number }[] {
  const m = new Map<string, T[]>();
  for (const p of [...products].sort((a, b) => (a.catalog!.row || 0) - (b.catalog!.row || 0))) {
    const g = p.catalog!.group;
    if (!m.has(g)) m.set(g, []);
    m.get(g)!.push(p);
  }
  return [...m.entries()].map(([group, items]) => ({ group, jenis: items[0].catalog!.jenis, items, min: Math.min(...items.map((x) => x.price)) }));
}

// ---------------- pemilih varian bertingkat ----------------
/** Tingkat pilihan: bagian varian (" · ") › jumlah tangkai/lembar › pembeda add-on wajib (mis. tanpa/dengan Lace). */
export const levelsOf = (p: CatalogProduct): string[] => [...p.catalog!.varian.split(' · '), unitLabel(p.catalog!), p.catalog!.wajib.map((w) => w.name).join(' + ')];

/** Pilihan tingkat berikutnya (murni, diuji). */
export function cascade(items: CatalogProduct[], sel: string[]) {
  const depth = Math.max(0, ...items.map((p) => levelsOf(p).length));
  const steps: { level: number; options: { value: string; min: number }[]; value: string }[] = [];
  let pool = items;
  for (let k = 0; k < depth; k++) {
    // urutan pilihan mengikuti baris Excel (8, 15, 20 … tangkai), harga = termurah di pilihan itu
    const vals = new Map<string, { min: number; row: number }>();
    for (const p of pool) {
      const v = levelsOf(p)[k] ?? '';
      const cur = vals.get(v);
      vals.set(v, { min: Math.min(cur?.min ?? Infinity, p.price), row: Math.min(cur?.row ?? Infinity, p.catalog!.row ?? 0) });
    }
    const options = [...vals.entries()].sort((a, b) => a[1].row - b[1].row).map(([value, x]) => ({ value, min: x.min }));
    const value = options.length === 1 ? options[0].value : sel[k] !== undefined && vals.has(sel[k]) ? sel[k] : null;
    steps.push({ level: k, options, value: value ?? '' });
    if (value === null) return { steps, product: null as CatalogProduct | null };
    pool = pool.filter((p) => (levelsOf(p)[k] ?? '') === value);
  }
  return { steps, product: pool[0] || null };
}

/** Label tombol pilihan: kosong pada tingkat pembeda add-on = "Tanpa <add-on>" (mis. Tanpa Lace). */
export function optionLabel(value: string, options: { value: string }[]): string {
  if (value) return value;
  const other = options.map((o) => o.value).filter(Boolean);
  return other.length === 1 ? `Tanpa ${other[0]}` : 'Standar';
}

// ---------------- pembaca daftar harga (Excel) ----------------
export interface PriceRow { row: number; jenis: string; bahan: string; varian: string; jumlah: number; satuan: 'tangkai' | 'lembar'; harga: number; wajib: Addon[]; opsional: Addon[]; plastik: number; plastik_opsional?: boolean; deskripsi?: string; uang?: boolean; sewa?: boolean }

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
  let mode: 0 | 1 | 2 = 0;
  let col: Record<string, number> = {};
  let ctx: Record<string, string> = {};
  let lembar = false;
  const get = (r: string[], k: string) => (col[k] === undefined ? '' : clean(r[col[k]]));
  for (let i = 0; i < grid.length; i++) {
    const r = grid[i] || [];
    const cells = r.map(clean);
    const low = cells.map((x) => x.toLowerCase());
    if (low.includes('jenis') && low.includes('harga') && low.includes('varian')) {
      mode = 1; ctx = {}; lembar = false;
      const hargaIdx = low.map((x, k) => (x === 'harga' ? k : -1)).filter((k) => k >= 0);
      col = { jenis: low.indexOf('jenis'), bahan: low.indexOf('bahan'), varian: low.indexOf('varian'), jumlah: low.findIndex((x) => /tangkai/.test(x)), harga: hargaIdx[0], wajib: low.findIndex((x) => /add-?on wajib/.test(x)), wajibHarga: hargaIdx[1], opsional: low.findIndex((x) => /add-?on opsional/.test(x)), opsionalHarga: hargaIdx[2], plastik: low.indexOf('plastik') };
      continue;
    }
    if (low.includes('nama produk')) {
      mode = 2; ctx = { jenis: ctx.jenis || '' };
      col = { jenis: low.indexOf('nama produk') - 1, bahan: low.indexOf('nama produk'), ukuran: low.indexOf('ukuran'), sticker: low.indexOf('jenis sticker'), varian: low.indexOf('varian'), jumlah: low.findIndex((x) => /tangkai/.test(x)), harga: low.indexOf('harga'), deskripsi: low.indexOf('deskripsi') };
      continue;
    }
    if (!mode) continue;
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
        satuan: lembar || isMoneyVarian(varian) ? 'lembar' : 'tangkai', harga,
        wajib: wn ? [{ name: wn, price: wp ?? 0 }] : [], opsional: on ? [{ name: on, price: op ?? 0 }] : [],
        plastik: money(get(r, 'plastik')) ?? 0, uang: isMoneyVarian(varian),
      });
    } else {
      for (const k of ['jenis', 'bahan', 'ukuran', 'sticker', 'varian', 'deskripsi']) { const x = get(r, k); if (x) ctx[k] = x; }
      const harga = money(get(r, 'harga'));
      if (harga === null) continue;
      rows.push({
        row: i + 1, jenis: ctx.jenis || 'Papan Ucapan', bahan: ctx.bahan || '', varian: [ctx.ukuran, ctx.sticker, ctx.varian].filter(Boolean).join(' · '),
        jumlah: Number(get(r, 'jumlah').replace(/[^\d]/g, '')) || 0, satuan: 'tangkai', harga, wajib: [], opsional: [], plastik: 0,
        deskripsi: ctx.deskripsi, sewa: /sewa/i.test(ctx.bahan || ''),
      });
    }
  }
  // plastik kosong pada varian yang boleh memakai plastik (Jilbab): jadi opsi pelanggan dengan nilai plastik umum
  const vals = rows.map((r) => r.plastik).filter((x) => x > 0);
  const common = vals.sort((a, b) => vals.filter((v) => v === b).length - vals.filter((v) => v === a).length)[0] || 0;
  for (const r of rows) if (!r.plastik && /jilbab|hijab/i.test(r.varian) && common) { r.plastik = common; r.plastik_opsional = true; }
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
    const c: CatalogInfo = {
      list, group, jenis: r.jenis, bahan: r.bahan, varian: r.varian, jumlah: r.jumlah || undefined, satuan: r.jumlah ? r.satuan : undefined,
      wajib: r.wajib, opsional: r.opsional, plastik: r.plastik, plastik_opsional: r.plastik_opsional, uang: r.uang || undefined, sewa: r.sewa || undefined,
      deskripsi: r.deskripsi, row: r.row,
    };
    const name = [r.jenis, r.bahan, r.varian.replace(/ · /g, ' '), unitLabel(c), dup ? `+ ${r.wajib.map((w) => w.name).join(' + ')}` : ''].filter(Boolean).join(' ');
    const id = `pl${list}-${fnv(key(r) + '|' + r.wajib.map((w) => w.name).join('+'))}`;
    return { id, name, price: r.harga, cost: 0, type: 'buket' as const, category_id: cats.get(r.jenis)!.id, active: true, public: true, catalog: c };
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

/** Kampus tujuan bila ada baris sewa bertarif kampus (gratis antar-jemput). */
export const rentalKampus = (items: Pick<OrderItem, 'choice'>[]) => items.find((i) => i.choice?.sewa?.kampus)?.choice?.sewa?.kampus || null;

/** Ongkir sewa = antar + jemput (pulang pergi) = 2 × ongkir sekali jalan; tarif kampus = 0. */
export const rentalFee = (oneWay: number, kampus: string | null) => (kampus ? 0 : 2 * oneWay);

export interface FineInput { flowersLost: number; tripodLost: boolean; boardLost: boolean; lateMs: number; perDay: number }
/**
 * Denda pengembalian sewa (aturan toko): bunga hilang Rp 10.000/kuntum, tripod hilang Rp 100.000,
 * papan akrilik rusak/hilang beserta bunga Rp 400.000 (menggantikan denda bunga), terlambat = ⌈jam terlambat ÷ 24⌉ × tarif per 24 jam.
 */
export function rentalFines(f: FineInput) {
  const lines: { label: string; amount: number }[] = [];
  if (f.boardLost) lines.push({ label: 'Papan akrilik rusak/hilang beserta bunga', amount: RENTAL.boardFine });
  else if (f.flowersLost > 0) lines.push({ label: `Bunga hilang ${f.flowersLost} kuntum × ${rpN(RENTAL.flowerFine)}`, amount: f.flowersLost * RENTAL.flowerFine });
  if (f.tripodLost) lines.push({ label: 'Tripod hilang', amount: RENTAL.tripodFine });
  const periods = f.lateMs > 0 ? Math.ceil(f.lateMs / (24 * 3600e3)) : 0;
  if (periods && f.perDay > 0) lines.push({ label: `Terlambat ${periods} × 24 jam × ${rpN(f.perDay)}`, amount: periods * f.perDay });
  return { lines, total: lines.reduce((s, l) => s + l.amount, 0), periods };
}
