// Add-on toko berlaku untuk semua cara pengambilan dan dihitung sekali per pesanan.
import type { OrderItem, Product } from './types';

export type AddonKey =
  | 'edelweiss' | 'plastik' | 'kartu' | 'pita' | 'hologram' | 'mahkotaK' | 'mahkotaB' | 'glitter'
  | 'tile' | 'tileAtas' | 'bunga' | 'bungaL' | 'bungaPremium' | 'bungaBiasa' | 'satin'
  | 'kupu' | 'kupuB'
  | 'bonekaPolos' | 'bonekaTentara' | 'bonekaPerawat' | 'bonekaWisuda';
export type AddonPrices = Record<AddonKey, number>;
export const ADDON_KEYS: AddonKey[] = [
  'plastik', 'kartu', 'edelweiss', 'pita', 'hologram', 'bungaPremium', 'bungaBiasa', 'satin', 'glitter', 'mahkotaK', 'mahkotaB',
  'tile', 'tileAtas', 'bunga', 'bungaL', 'kupu', 'kupuB',
  'bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda',
];
export const ADDON_LABEL: Record<AddonKey, string> = {
  edelweiss: 'Edelweiss', plastik: 'Plastik', kartu: 'Kartu ucapan', pita: 'Pita (warna)', hologram: 'Pita hologram',
  mahkotaK: 'Mahkota kecil', mahkotaB: 'Mahkota besar', glitter: 'Glitter',
  tile: 'Kain tile', tileAtas: 'Kain tile (buket > 300 rb)', bunga: 'Bunga tempel S', bungaL: 'Bunga tempel L',
  bungaPremium: 'Bunga premium', bungaBiasa: 'Bunga biasa (mawar)', satin: 'Bunga satin',
  kupu: 'Kupu-kupu kecil', kupuB: 'Kupu-kupu besar',
  bonekaPolos: 'Boneka polos', bonekaTentara: 'Boneka tentara', bonekaPerawat: 'Boneka perawat', bonekaWisuda: 'Boneka wisuda',
};
/** Satuan harga di chip dan kolom harga. */
export const ADDON_UNIT: Partial<Record<AddonKey, string>> = { edelweiss: 'ikat', bungaPremium: 'kuntum', bungaBiasa: 'kuntum', satin: 'kuntum', glitter: 'kuntum', kupu: 'pcs', kupuB: 'pcs' };
/** Jumlah gratis per add-on (kupu-kupu kecil: 2 pcs pertama gratis). */
export const ADDON_FREE: Partial<Record<AddonKey, number>> = { kupu: 2 };
/** Add-on bertingkat: harga lain bila harga dasar buket > batas (300.000; sama dengan aturan plastik). */
export const ADDON_TIER_LIMIT = 300000;
export const ADDON_TIER: Partial<Record<AddonKey, AddonKey>> = { tile: 'tileAtas' };
/** Harga bawaan sesuai daftar toko; owner dapat mengubahnya di Produk › Add-on. */
export const DEFAULT_ADDONS: AddonPrices = {
  edelweiss: 0, plastik: 5000, kartu: 5000, pita: 0, hologram: 10000, mahkotaK: 30000, mahkotaB: 50000, glitter: 1000,
  tile: 25000, tileAtas: 50000, bunga: 25000, bungaL: 50000, bungaPremium: 15000, bungaBiasa: 10000, satin: 10000,
  kupu: 1000, kupuB: 2500,
  bonekaPolos: 30000, bonekaTentara: 85000, bonekaPerawat: 50000, bonekaWisuda: 45000,
};
export type DecorKey = Exclude<AddonKey, 'plastik' | 'kartu' | 'tileAtas'>;
export const DECOR_KEYS: DecorKey[] = [
  'edelweiss',
  'pita', 'hologram', 'bungaPremium', 'bungaBiasa', 'satin', 'glitter', 'mahkotaK', 'mahkotaB',
  'tile', 'bunga', 'bungaL', 'kupu', 'kupuB',
  'bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda',
];

export function addonPrices(raw?: Partial<AddonPrices> | null): AddonPrices {
  const out = { ...DEFAULT_ADDONS };
  for (const k of ADDON_KEYS) { const v = Number(raw?.[k]); if (raw?.[k] != null && Number.isFinite(v) && v >= 0) out[k] = Math.round(v); }
  return out;
}

/** v1.23: add-on buatan owner = produk `type: 'addon'` (ID, HPP, stok, laporan mengikuti produk). */
export type ExtraAddon = Pick<Product, 'id' | 'name' | 'price' | 'cost' | 'unit' | 'katalog'>;
/** v1.35: satu kelompok. Semua add-on ditawarkan saat pembayaran; sakelar katalog menentukan apakah juga ada di kartu "Add-on" Kasir. */
export const isAddon = (p: Pick<Product, 'type'>) => p.type === 'addon';

/** `lain`: jumlah add-on buatan owner per ID produk. */
export type AddonPick = { plastik: number; kartu: boolean; pitaWarna: string; lain: Record<string, number> } & Record<DecorKey, number>;
export const EMPTY_PICK: AddonPick = {
  edelweiss: 0, plastik: 0, kartu: false, pitaWarna: '', lain: {}, pita: 0, hologram: 0, mahkotaK: 0, mahkotaB: 0, glitter: 0, tile: 0, bunga: 0, bungaL: 0,
  bungaPremium: 0, bungaBiasa: 0, satin: 0, kupu: 0, kupuB: 0,
  bonekaPolos: 0, bonekaTentara: 0, bonekaPerawat: 0, bonekaWisuda: 0,
};
/** Harga dasar buket tertinggi di keranjang menentukan tingkat harga kain tile. */
export function addonHigh(items: Pick<OrderItem, 'price' | 'base_price' | 'type'>[]): boolean {
  return items.some((i) => (i.type || 'buket') === 'buket' && (i.base_price ?? i.price) > ADDON_TIER_LIMIT);
}
/** Harga satuan add-on menurut tingkat buket. */
export function addonUnitPrice(k: AddonKey, prices: AddonPrices, high: boolean): number {
  const hi = ADDON_TIER[k];
  return hi && high ? prices[hi] : prices[k];
}

/**
 * Plastik tercentang otomatis untuk buket berharga dasar > Rp 300.000 (aturan lama: ≤ 300.000 plastik gratis),
 * dikurangi plastik yang sudah dibeli satuan di keranjang.
 */
export function defaultPlastikQty(items: Pick<OrderItem, 'product_id' | 'qty' | 'price' | 'base_price' | 'type'>[], freeMax = 300000): number {
  const n = (f: (i: (typeof items)[number]) => boolean) => items.filter(f).reduce((s, i) => s + i.qty, 0);
  return Math.max(0, n((i) => (i.type || 'buket') === 'buket' && (i.base_price ?? i.price) > freeMax) - n((i) => i.product_id === 'addon-plastik'));
}

/** Baris add-on yang ikut ke keranjang transaksi (struk, laporan, tiket produksi tanpa harga). */
export function addonLines(p: AddonPick, prices: AddonPrices, high = false, extras: ExtraAddon[] = []): OrderItem[] {
  const line = (key: AddonKey, qty: number, price: number, name = ADDON_LABEL[key]): OrderItem =>
    ({ product_id: `addon-${key}`, name, qty, price, cost: 0, discount: 0, type: 'addon' });
  const out: OrderItem[] = [];
  if (p.plastik > 0) out.push(line('plastik', p.plastik, prices.plastik));
  if (p.kartu) out.push(line('kartu', 1, prices.kartu));
  for (const k of DECOR_KEYS) {
    const n = p[k] || 0;
    if (n <= 0) continue;
    const name = k === 'pita' && p.pitaWarna.trim() ? `Pita ${p.pitaWarna.trim()}` : ADDON_LABEL[k];
    const free = Math.min(n, ADDON_FREE[k] || 0);
    if (free > 0) out.push(line(k, free, 0, `${name} (gratis)`));
    if (n - free > 0) out.push(line(k, n - free, addonUnitPrice(k, prices, high), name));
  }
  for (const x of extras) {
    const n = p.lain[x.id] || 0;
    if (n > 0) out.push({ product_id: x.id, name: x.name, qty: n, price: x.price, cost: x.cost || 0, discount: 0, type: 'addon' });
  }
  return out;
}

// ---------------- v1.27: beli add-on satuan (kartu "Add-on" di Kasir) ----------------
export const ADDON_GROUPS = {
  Bunga: ['bungaBiasa', 'bungaPremium', 'satin', 'edelweiss', 'bunga', 'bungaL'],
  Dekorasi: ['glitter', 'mahkotaK', 'mahkotaB', 'kupu', 'kupuB'],
  Bungkus: ['pita', 'hologram', 'tile'],
  Boneka: ['bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda'],
} satisfies Record<string, DecorKey[]>;
export interface AddonOption { id: string; name: string; price: number; cost: number; unit?: string; group: string }
/**
 * Semua add-on yang bisa dibeli satuan, tanpa buket. Harga satu tingkat (kain tile = harga pertama) dan tanpa jatah gratis;
 * yang berharga 0 (gratis bila ikut buket) tidak dijual satuan. Yang sakelar katalognya mati (v1.35) hanya ditawarkan saat pembayaran.
 */
export function addonOptions(prices: AddonPrices, extras: ExtraAddon[], katalog: Partial<Record<AddonKey, boolean>> = {}): AddonOption[] {
  const own = (k: AddonKey, group: string): AddonOption => ({ id: `addon-${k}`, name: ADDON_LABEL[k], price: prices[k], cost: 0, unit: ADDON_UNIT[k], group });
  return [
    ...extras.filter((x) => x.katalog !== false).map((x) => ({ id: x.id, name: x.name, price: x.price, cost: x.cost || 0, unit: x.unit, group: 'Lainnya' })), // buatan owner (mis. cutting sticker) paling atas
    ...Object.entries(ADDON_GROUPS).flatMap(([g, keys]) => [...keys, ...(g === 'Bungkus' ? ['plastik', 'kartu'] as AddonKey[] : [])].filter((k) => katalog[k] !== false).map((k) => own(k, g))),
  ].filter((o) => o.price > 0);
}
export const satuanLines = (options: AddonOption[], qty: Record<string, number>): OrderItem[] =>
  options.filter((o) => qty[o.id] > 0).map((o) => ({ product_id: o.id, name: o.name, qty: qty[o.id], price: o.price, cost: o.cost, discount: 0, type: 'addon' }));
