// v1.31: aturan uang muka (DP) yang diatur owner. Murni, dipakai Kasir, pengaturan, dan halaman pelanggan `/pesan`.
import type { OrderItem, Settings } from './types';

/** nominal = angka tetap per transaksi; persen = bagian dari nilai buket yang memenuhi; bebas = DP tidak diwajibkan. */
export interface DpRule { cara: 'nominal' | 'persen' | 'bebas'; threshold: number; percent: number; nominal: number }
export const DEFAULT_DP_RULE: DpRule = { cara: 'persen', threshold: 300000, percent: 50, nominal: 100000 };

export type DpSettings = Pick<Settings, 'dp_cara' | 'dp_threshold' | 'dp_min_percent' | 'dp_nominal'>;
const angka = (v: unknown, min: number, bawaan: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? Math.round(v) : bawaan);
/** Pengaturan tanpa kolom baru = aturan lama (50% untuk buket mulai Rp 300.000). */
export const dpRuleOf = (st?: DpSettings | null): DpRule => ({
  cara: st?.dp_cara === 'nominal' || st?.dp_cara === 'bebas' ? st.dp_cara : 'persen',
  threshold: angka(st?.dp_threshold, 0, DEFAULT_DP_RULE.threshold),
  percent: Math.min(100, angka(st?.dp_min_percent, 1, DEFAULT_DP_RULE.percent)),
  nominal: angka(st?.dp_nominal, 1, DEFAULT_DP_RULE.nominal),
});

/**
 * DP minimal satu transaksi. Yang dihitung hanya baris berharga dasar ≥ batas (`base_price` katalog varian, atau `price`);
 * add-on, barang lain, dan ongkir boleh dibayar saat pelunasan.
 * persen: ⌈persen% × Σ (qty × harga − potongan)⌉; nominal: angka tetap per transaksi, paling banyak sebesar nilai barisnya.
 */
export function minDownPayment(items: OrderItem[], rule: DpRule = DEFAULT_DP_RULE): { min: number; base: number; lines: number } {
  let base = 0, lines = 0;
  for (const it of items) {
    if (it.type === 'addon' || (it.base_price ?? it.price) < rule.threshold) continue;
    base += Math.max(0, it.qty * it.price - (it.discount || 0));
    lines++;
  }
  return { min: rule.cara === 'bebas' ? 0 : rule.cara === 'nominal' ? Math.min(rule.nominal, base) : Math.ceil((base * rule.percent) / 100), base, lines };
}

/** Isian awal saat kasir memilih DP: persen dari total, dibulatkan ribuan, tidak kurang dari DP minimal. */
export const dpAwal = (total: number, min: number, rule: DpRule) => Math.max(min, Math.round((total * rule.percent) / 100 / 1000) * 1000);
/** Pilihan cepat jumlah DP: minimal dan isian awal, tanpa kembar dan selalu di bawah total. */
export const dpPilihan = (total: number, min: number, rule: DpRule) => (rule.cara === 'nominal' && min > 0 ? [...new Set([min, dpAwal(total, min, rule)])].filter((x) => x < total) : []);
