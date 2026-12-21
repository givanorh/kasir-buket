// v1.19: add-on toko (bukan per varian). Kasir tidak lagi melihat add-on wajib/opsional di pemilih varian.
// Plastik & kartu ucapan muncul tetap di checkout; pita (+ warna), kupu-kupu kertas, kain tile, bunga kecil dipilih
// di kolom catatan. Harga diatur owner di halaman Produk (settings 'toko'.addons). Murni, diuji.
import type { OrderItem } from './types';

export type AddonKey =
  | 'plastik' | 'kartu' | 'pita' | 'hologram' | 'mahkotaK' | 'mahkotaB' | 'glitter'
  | 'tile' | 'tileAtas' | 'bunga' | 'bungaAtas' | 'bungaPremium' | 'bungaBiasa'
  | 'kupu' | 'kupuB' | 'celloKilat' | 'celloBening'
  | 'bonekaPolos' | 'bonekaTentara' | 'bonekaPerawat' | 'bonekaWisuda';
export type AddonPrices = Record<AddonKey, number>;
export const ADDON_KEYS: AddonKey[] = [
  'plastik', 'kartu', 'pita', 'hologram', 'bungaPremium', 'bungaBiasa', 'glitter', 'mahkotaK', 'mahkotaB',
  'tile', 'tileAtas', 'bunga', 'bungaAtas', 'kupu', 'kupuB', 'celloKilat', 'celloBening',
  'bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda',
];
export const ADDON_LABEL: Record<AddonKey, string> = {
  plastik: 'Plastik', kartu: 'Kartu ucapan', pita: 'Pita (warna)', hologram: 'Pita hologram',
  mahkotaK: 'Mahkota kecil', mahkotaB: 'Mahkota besar', glitter: 'Glitter',
  tile: 'Kain tile', tileAtas: 'Kain tile (buket > 300 rb)', bunga: 'Bunga tempel', bungaAtas: 'Bunga tempel (buket > 300 rb)',
  bungaPremium: 'Bunga premium', bungaBiasa: 'Bunga biasa (mawar)',
  kupu: 'Kupu-kupu kecil', kupuB: 'Kupu-kupu besar', celloKilat: 'Cello kilat', celloBening: 'Cello transparan',
  bonekaPolos: 'Boneka polos', bonekaTentara: 'Boneka tentara', bonekaPerawat: 'Boneka perawat', bonekaWisuda: 'Boneka wisuda',
};
/** Satuan harga di chip dan kolom harga. */
export const ADDON_UNIT: Partial<Record<AddonKey, string>> = { bungaPremium: 'tangkai', bungaBiasa: 'tangkai', glitter: 'tangkai', kupu: 'pcs', kupuB: 'pcs' };
/** Jumlah gratis per add-on (kupu-kupu kecil: 2 pcs pertama gratis). */
export const ADDON_FREE: Partial<Record<AddonKey, number>> = { kupu: 2 };
/** Add-on bertingkat: harga lain bila harga dasar buket > batas (300.000; sama dengan aturan plastik). */
export const ADDON_TIER_LIMIT = 300000;
export const ADDON_TIER: Partial<Record<AddonKey, AddonKey>> = { tile: 'tileAtas', bunga: 'bungaAtas' };
/** Harga bawaan sesuai daftar toko; owner dapat mengubahnya di Produk › Harga add-on. */
export const DEFAULT_ADDONS: AddonPrices = {
  plastik: 5000, kartu: 5000, pita: 0, hologram: 10000, mahkotaK: 30000, mahkotaB: 50000, glitter: 1000,
  tile: 25000, tileAtas: 50000, bunga: 25000, bungaAtas: 50000, bungaPremium: 15000, bungaBiasa: 10000,
  kupu: 1000, kupuB: 2500, celloKilat: 7000, celloBening: 6000,
  bonekaPolos: 30000, bonekaTentara: 85000, bonekaPerawat: 50000, bonekaWisuda: 45000,
};
/** Add-on yang dipilih di kolom catatan (dengan jumlah). */
export const DECOR_KEYS: AddonKey[] = [
  'pita', 'hologram', 'bungaPremium', 'bungaBiasa', 'glitter', 'mahkotaK', 'mahkotaB',
  'tile', 'bunga', 'kupu', 'kupuB', 'celloKilat', 'celloBening',
  'bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda',
];

export function addonPrices(raw?: Partial<AddonPrices> | null): AddonPrices {
  const out = { ...DEFAULT_ADDONS };
  for (const k of ADDON_KEYS) { const v = Number(raw?.[k]); if (raw?.[k] != null && Number.isFinite(v) && v >= 0) out[k] = Math.round(v); }
  return out;
}

export type AddonPick = { plastik: number; kartu: boolean; pitaWarna: string } & Record<Exclude<AddonKey, 'plastik' | 'kartu' | 'tileAtas' | 'bungaAtas'>, number>;
export const EMPTY_PICK: AddonPick = {
  plastik: 0, kartu: false, pitaWarna: '', pita: 0, hologram: 0, mahkotaK: 0, mahkotaB: 0, glitter: 0, tile: 0, bunga: 0,
  bungaPremium: 0, bungaBiasa: 0, kupu: 0, kupuB: 0, celloKilat: 0, celloBening: 0,
  bonekaPolos: 0, bonekaTentara: 0, bonekaPerawat: 0, bonekaWisuda: 0,
};
/** Untuk pesanan Ready (buket jadi, tidak dirangkai): semua dekorasi dikosongkan. */
export function withoutDecor(p: AddonPick): AddonPick {
  const o = { ...p } as Record<string, number | boolean | string>;
  for (const k of DECOR_KEYS) o[k] = 0;
  return o as unknown as AddonPick;
}

/** Harga dasar buket tertinggi di keranjang menentukan tingkat harga kain tile dan bunga tempel. */
export function addonHigh(items: Pick<OrderItem, 'price' | 'base_price' | 'type'>[]): boolean {
  return items.some((i) => (i.type || 'buket') === 'buket' && (i.base_price ?? i.price) > ADDON_TIER_LIMIT);
}
/** Harga satuan add-on menurut tingkat buket. */
export function addonUnitPrice(k: AddonKey, prices: AddonPrices, high: boolean): number {
  const hi = ADDON_TIER[k];
  return hi && high ? prices[hi] : prices[k];
}

/** Plastik tercentang otomatis untuk buket berharga dasar > Rp 300.000 (aturan lama: ≤ 300.000 plastik gratis). */
export function defaultPlastikQty(items: Pick<OrderItem, 'qty' | 'price' | 'base_price' | 'type'>[], freeMax = 300000): number {
  return items.filter((i) => (i.type || 'buket') === 'buket' && (i.base_price ?? i.price) > freeMax).reduce((s, i) => s + i.qty, 0);
}

/** Baris add-on yang ikut ke keranjang transaksi (struk, laporan, tiket produksi tanpa harga). */
export function addonLines(p: AddonPick, prices: AddonPrices, high = false): OrderItem[] {
  const line = (key: AddonKey, qty: number, price: number, name = ADDON_LABEL[key]): OrderItem =>
    ({ product_id: `addon-${key}`, name, qty, price, cost: 0, discount: 0, type: 'addon' });
  const out: OrderItem[] = [];
  if (p.plastik > 0) out.push(line('plastik', p.plastik, prices.plastik));
  if (p.kartu) out.push(line('kartu', 1, prices.kartu));
  for (const k of DECOR_KEYS) {
    const n = (p as unknown as Record<string, number>)[k] || 0;
    if (n <= 0) continue;
    const name = k === 'pita' && p.pitaWarna.trim() ? `Pita ${p.pitaWarna.trim()}` : ADDON_LABEL[k];
    const free = Math.min(n, ADDON_FREE[k] || 0);
    if (free > 0) out.push(line(k, free, 0, `${name} (gratis)`));
    if (n - free > 0) out.push(line(k, n - free, addonUnitPrice(k, prices, high), name));
  }
  return out;
}
