// v1.19: add-on toko (bukan per varian). Kasir tidak lagi melihat add-on wajib/opsional di pemilih varian.
// Plastik & kartu ucapan muncul tetap di checkout; pita (+ warna), kupu-kupu kertas, kain tile, bunga kecil dipilih
// di kolom catatan. Harga diatur owner di halaman Produk (settings 'toko'.addons). Murni, diuji.
import type { OrderItem } from './types';

export type AddonKey = 'plastik' | 'kartu' | 'pita' | 'kupu' | 'tile' | 'bunga';
export type AddonPrices = Record<AddonKey, number>;
export const ADDON_KEYS: AddonKey[] = ['plastik', 'kartu', 'pita', 'kupu', 'tile', 'bunga'];
export const ADDON_LABEL: Record<AddonKey, string> = {
  plastik: 'Plastik', kartu: 'Kartu ucapan', pita: 'Pita', kupu: 'Kupu-kupu kertas', tile: 'Kain tile', bunga: 'Bunga kecil',
};
/** Harga bawaan: plastik Rp 5.000 = nilai plastik di daftar harga toko; lainnya Rp 0 sampai diatur owner. */
export const DEFAULT_ADDONS: AddonPrices = { plastik: 5000, kartu: 0, pita: 0, kupu: 0, tile: 0, bunga: 0 };
/** Dekorasi yang dipilih di kolom catatan. */
export const DECOR_KEYS: AddonKey[] = ['pita', 'kupu', 'tile', 'bunga'];

export function addonPrices(raw?: Partial<AddonPrices> | null): AddonPrices {
  const out = { ...DEFAULT_ADDONS };
  for (const k of ADDON_KEYS) { const v = Number(raw?.[k]); if (Number.isFinite(v) && v >= 0) out[k] = Math.round(v); }
  return out;
}

export interface AddonPick {
  plastik: number; // jumlah plastik (0 = tidak)
  kartu: boolean;
  pita: number; pitaWarna: string;
  kupu: number; tile: number; bunga: number;
}
export const EMPTY_PICK: AddonPick = { plastik: 0, kartu: false, pita: 0, pitaWarna: '', kupu: 0, tile: 0, bunga: 0 };

/** Plastik tercentang otomatis untuk buket berharga dasar > Rp 300.000 (aturan lama: ≤ 300.000 plastik gratis). */
export function defaultPlastikQty(items: Pick<OrderItem, 'qty' | 'price' | 'base_price' | 'type'>[], freeMax = 300000): number {
  return items.filter((i) => (i.type || 'buket') === 'buket' && (i.base_price ?? i.price) > freeMax).reduce((s, i) => s + i.qty, 0);
}

/** Baris add-on yang ikut ke keranjang transaksi (struk, laporan, tiket produksi tanpa harga). */
export function addonLines(p: AddonPick, prices: AddonPrices): OrderItem[] {
  const line = (key: AddonKey, qty: number, name = ADDON_LABEL[key]): OrderItem =>
    ({ product_id: `addon-${key}`, name, qty, price: prices[key], cost: 0, discount: 0, type: 'addon' });
  const out: OrderItem[] = [];
  if (p.plastik > 0) out.push(line('plastik', p.plastik));
  if (p.kartu) out.push(line('kartu', 1));
  if (p.pita > 0) out.push(line('pita', p.pita, p.pitaWarna.trim() ? `Pita ${p.pitaWarna.trim()}` : 'Pita'));
  for (const k of ['kupu', 'tile', 'bunga'] as const) if (p[k] > 0) out.push(line(k, p[k]));
  return out;
}
