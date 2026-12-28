// v1.29: beban tugas tiap perangkai (murni, tanpa I/O). Satuan = buket; add-on (plastik, kartu, pita) tidak dihitung.
// Dasar tanggal = jadwal ambil/antar, sama dengan saringan Hari ini/Besok di papan Produksi.
import { addDays, startOfDay } from './format';
import { assigneeOf, matchFlorist, needsFlorist, type Florist } from './rules';
import type { Order } from './types';

export const PERIODE = ['hari', 'minggu', 'tahun'] as const;
export type Periode = (typeof PERIODE)[number];
/** `belum` = bagian dari `buket` yang masih Antri atau Dirangkai. */
export interface Beban { buket: number; belum: number }
export interface BebanBaris { key: string; name: string; jumlah: Record<Periode, Beban> }

/** [awal, akhir) tiap periode: hari ini, Senin sampai Minggu, 1 Januari sampai 31 Desember. */
export function rentangBeban(now: Date): Record<Periode, [Date, Date]> {
  const h = startOfDay(now), senin = addDays(h, -((h.getDay() + 6) % 7)), y = h.getFullYear();
  return { hari: [h, addDays(h, 1)], minggu: [senin, addDays(senin, 7)], tahun: [new Date(y, 0, 1), new Date(y + 1, 0, 1)] };
}

const kosong = (): Record<Periode, Beban> => ({ hari: { buket: 0, belum: 0 }, minggu: { buket: 0, belum: 0 }, tahun: { buket: 0, belum: 0 } });

/**
 * Perangkai aktif selalu tampil (0 juga informasi). Yang akunnya sudah nonaktif tampil bila punya buket di salah satu periode.
 * Ready tidak punya perangkai, jadi tidak ikut. `total` = jumlah semua baris.
 */
export function rekapBeban(orders: Order[], florists: Florist[], now: Date): { baris: BebanBaris[]; total: Record<Periode, Beban> } {
  const batas = PERIODE.map((p) => [p, ...rentangBeban(now)[p].map((d) => d.getTime())] as [Periode, number, number]);
  const baris = new Map<string, BebanBaris>(florists.map((f) => [f.id || f.name, { key: f.id || f.name, name: f.name, jumlah: kosong() }]));
  const tanpa: BebanBaris = { key: '-', name: 'Belum ditunjuk', jumlah: kosong() };
  const total = kosong();
  for (const o of orders) {
    if (o.void || o.deleted || o.history_hidden || o.production_status === 'batal') continue;
    const id = assigneeOf(o, florists);
    if (id === null && !needsFlorist(o)) continue;
    const buket = (o.items || []).reduce((s, i) => s + ((i.type || 'buket') === 'buket' ? i.qty : 0), 0);
    const t = new Date(o.due_at || o.created_at || '').getTime();
    const kena = batas.filter(([, a, b]) => t >= a && t < b);
    if (!buket || !kena.length) continue;
    let b = tanpa;
    if (id !== null) {
      const key = id || matchFlorist(o.florist, florists)?.name || o.florist!;
      if (!baris.has(key)) baris.set(key, { key, name: o.florist || 'Tanpa nama', jumlah: kosong() });
      b = baris.get(key)!;
    }
    const belum = o.production_status === 'antri' || o.production_status === 'dirangkai' ? buket : 0;
    for (const [p] of kena) for (const j of [b.jumlah[p], total[p]]) { j.buket += buket; j.belum += belum; }
  }
  return { baris: [...baris.values(), ...(PERIODE.some((p) => tanpa.jumlah[p].buket) ? [tanpa] : [])], total };
}
