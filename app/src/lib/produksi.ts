// v1.32: aturan murni antrean Produksi per toko, pengingat sewa papan akrilik, dan denda sewa.
// Setelannya di koleksi settings ID `produksi` (bukan `toko`, agar tidak tertimpa salinan lama saat owner menyimpan data toko).
import { addDays, dayKey } from './format';
import { rolesOf } from './rules';
import type { Base, Order, Outlet, Role } from './types';

/** Pilihan toko di Produksi: ID cabang, atau semua. */
export const SEMUA = 'semua';
export type Rentang = 'hari' | 'besok' | 'semua';
/** Tarif denda sewa. `telat` = persen tarif sewa per 24 jam keterlambatan. 0 = tidak ditagih. */
export interface Denda { bunga: number; tripod: number; papan: number; telat: number }
export interface ProduksiSettings extends Base {
  pisah?: boolean; // false = satu antrean untuk semua toko
  awal?: Record<string, string>; // ID akun → ID cabang atau `semua`; akun yang tidak tertulis memakai bawaan
  ingat?: boolean; // pengingat papan akrilik di Kasir
  ingat_rentang?: Rentang;
  denda?: Partial<Denda>;
  ajukan?: boolean; // kasir boleh mengajukan pemutihan denda
  ringkas?: boolean; // kasir melihat total penjualan harian tokonya
}
export type ProdCfg = Required<Omit<ProduksiSettings, keyof Base>> & { denda: Denda };

export const DENDA_BAWAAN: Denda = { bunga: 10000, tripod: 100000, papan: 400000, telat: 100 };

export function prodCfg(s?: Partial<ProduksiSettings> | null): ProdCfg {
  const angka = (k: keyof Denda) => { const v = s?.denda?.[k]; return typeof v === 'number' && v >= 0 ? Math.round(v) : DENDA_BAWAAN[k]; };
  return {
    pisah: s?.pisah !== false, awal: s?.awal || {},
    ingat: s?.ingat !== false, ingat_rentang: s?.ingat_rentang || 'hari',
    denda: { bunga: angka('bunga'), tripod: angka('tripod'), papan: angka('papan'), telat: angka('telat') },
    ajukan: s?.ajukan !== false,
    ringkas: s?.ringkas !== false,
  };
}

type Akun = { id?: string; role?: Role; roles?: readonly Role[]; outlet_id?: string | null };
type Toko = Pick<Outlet, 'id' | 'name'>;

/** Toko aktif, toko utama lebih dulu. */
export const tokoAktif = <T extends Pick<Outlet, 'id' | 'name' | 'active' | 'deleted'>>(outlets: T[]): T[] =>
  outlets.filter((o) => !o.deleted && o.active !== false).sort((a, b) => Number(b.id === 'outlet-utama') - Number(a.id === 'outlet-utama') || a.name.localeCompare(b.name, 'id'));

/** Bawaan per peran: kasir = tokonya sendiri; perangkai (mengerjakan pesanan semua toko) dan owner = semua. */
export function tokoBawaan(me: Akun | null | undefined, toko: Toko[]): string {
  if (!rolesOf(me as { role?: Role; roles?: Role[] }).includes('kasir')) return SEMUA;
  return (toko.find((t) => t.id === me?.outlet_id) || toko[0])?.id || SEMUA;
}

/** Tampilan awal papan Produksi (dan cakupan peringatan) untuk satu akun. */
export function tokoAwal(me: Akun | null | undefined, cfg: Pick<ProdCfg, 'pisah' | 'awal'>, toko: Toko[]): string {
  if (!cfg.pisah || toko.length < 2) return SEMUA;
  const pilih = me?.id ? cfg.awal[me.id] : undefined;
  return pilih === SEMUA || toko.some((t) => t.id === pilih) ? pilih! : tokoBawaan(me, toko);
}

/** Toko pencatat pesanan. Cabang kosong atau tidak aktif dihitung ke toko utama, supaya tidak ada pesanan yang hilang dari papan. */
export const tokoPesanan = (o: Pick<Order, 'outlet_id'>, toko: Toko[]): string | undefined => (toko.find((t) => t.id === o.outlet_id) || toko[0])?.id;
export const saringToko = <T extends Pick<Order, 'outlet_id'>>(os: T[], pilih: string, toko: Toko[]): T[] =>
  (pilih === SEMUA ? os : os.filter((o) => tokoPesanan(o, toko) === pilih));

/** Papan akrilik yang masih di penyewa. */
export const sewaTerbuka = (o: Order) => !!o.rental && !o.rental.returned_at && !o.void && !o.deleted && !o.history_hidden;

/** Kelompok pengingat: sudah lewat batas, jatuh tempo hari ini, dan sesudah hari ini (menurut rentang pilihan owner). */
export function sewaIngat(orders: Order[], now: number, rentang: Rentang) {
  const hariIni = dayKey(new Date(now)), besok = dayKey(addDays(new Date(now), 1));
  const xs = orders.filter(sewaTerbuka).sort((a, b) => a.rental!.due_back.localeCompare(b.rental!.due_back));
  const batas = (o: Order) => new Date(o.rental!.due_back);
  const depan = xs.filter((o) => +batas(o) >= now);
  return {
    telat: xs.filter((o) => +batas(o) < now),
    hari: depan.filter((o) => dayKey(batas(o)) === hariIni),
    nanti: rentang === 'hari' ? [] : depan.filter((o) => dayKey(batas(o)) !== hariIni && (rentang === 'semua' ? +new Date(o.rental!.start) <= now : dayKey(batas(o)) === besok)),
  };
}

/** Tarif sewa per 24 jam seluruh papan di satu pesanan (dasar denda terlambat). */
export const sewaPerHari = (o: Pick<Order, 'items'>) => o.items.filter((i) => i.choice?.sewa).reduce((s, i) => s + (i.base_price ?? i.price) * i.qty, 0);

/** Transaksi denda sewa merujuk pesanan sewa asalnya. */
export const isDenda = (o: Pick<Order, 'ref_order_id'>) => !!o.ref_order_id;

/** Pemutihan denda: owner langsung; kasir mengajukan selama diizinkan owner. */
export function wewenangDenda(me: Akun | null | undefined, cfg: Pick<ProdCfg, 'ajukan'>): 'putih' | 'ajukan' | null {
  const rs = rolesOf(me as { role?: Role; roles?: Role[] });
  return rs.includes('owner') ? 'putih' : rs.includes('kasir') && cfg.ajukan ? 'ajukan' : null;
}
