// v1.32: ringkasan penjualan satu hari (murni). Rumusnya sama dengan Laporan (`buildReport`): penjualan = nilai penuh transaksi yang
// dibuat hari itu dan tidak batal; uang diterima = pembayaran sah bertanggal hari itu, termasuk pelunasan pesanan lama.
import type { Order, Payment } from './types';

export interface Ringkas { trx: number; penjualan: number; sisa: number; tunai: number; nonTunai: number; lama: number }

export function ringkasHari(orders: Order[], payments: Payment[], from: Date, to: Date): Ringkas {
  const a = from.getTime(), b = to.getTime();
  const masuk = (iso?: string) => { const t = iso ? new Date(iso).getTime() : NaN; return t >= a && t <= b; };
  const r: Ringkas = { trx: 0, penjualan: 0, sisa: 0, tunai: 0, nonTunai: 0, lama: 0 };
  const dibayar = new Map<string, number>(), hariIni = new Set<string>();
  for (const p of payments) if (!p.void) dibayar.set(p.order_id, (dibayar.get(p.order_id) || 0) + p.amount);
  for (const o of orders) {
    if (o.void || !masuk(o.created_at)) continue;
    hariIni.add(o.id);
    r.trx++; r.penjualan += o.total; r.sisa += Math.max(0, o.total - (dibayar.get(o.id) || 0));
  }
  for (const p of payments) {
    if (p.void || !masuk(p.created_at)) continue;
    r[p.method === 'Tunai' ? 'tunai' : 'nonTunai'] += p.amount;
    if (!hariIni.has(p.order_id)) r.lama += p.amount;
  }
  return r;
}
