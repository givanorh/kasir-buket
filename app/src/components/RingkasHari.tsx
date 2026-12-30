// v1.32: total penjualan per hari di Shift dan Riwayat. Kasir = tokonya sendiri (bisa dimatikan owner), owner = semua toko dengan rincian.
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { addDays, dayKey, endOfDay, num, rp, startOfDay } from '../lib/format';
import { saringToko, SEMUA, tokoBawaan } from '../lib/produksi';
import { ringkasHari } from '../lib/ringkas';
import { useSession } from '../lib/session';
import { useToko } from '../lib/toko';
import { Icon } from './icons';
import type { Order, Payment } from '../lib/types';

const NOL: { orders: Order[]; payments: Payment[] } = { orders: [], payments: [] };

export function RingkasHari({ hari, onHari }: { hari: string; onHari: (h: string) => void }) {
  const me = useSession().user;
  const { toko, awal, cfg } = useToko();
  const kini = dayKey(new Date()), tgl = new Date(`${hari}T00:00:00`), from = startOfDay(tgl), to = endOfDay(tgl);
  const { orders, payments } = useLiveQuery(async () => {
    const range = [from.toISOString(), to.toISOString()] as const;
    const orders = await db.orders.where('created_at').between(...range, true, true).toArray();
    const [diterima, milik] = await Promise.all([
      db.payments.where('created_at').between(...range, true, true).toArray(),
      db.payments.where('order_id').anyOf(orders.map((o) => o.id)).toArray(),
    ]);
    return { orders, payments: [...new Map([...diterima, ...milik].map((p) => [p.id, p])).values()] };
  }, [hari]) || NOL;
  if (!me || awal === null || me.role === 'perangkai' || (me.role !== 'owner' && !cfg.ringkas)) return null;
  const cakupan = tokoBawaan(me, toko);
  const hitung = (t: string) => ringkasHari(saringToko(orders, t, toko), saringToko(payments, t, toko), from, to);
  const r = hitung(cakupan);
  const geser = (n: number) => onHari(dayKey(addDays(tgl, n)));
  return (
    <section className="card ringkas" data-testid="ringkas-hari">
      <div className="ringkas-kepala">
        <h3>Penjualan {hari === kini ? 'hari ini' : ''}<span className="muted small"> {cakupan === SEMUA ? 'Semua toko' : toko.find((t) => t.id === cakupan)?.name}</span></h3>
        <div className="ringkas-tgl">
          <button className="icon-btn balik" onClick={() => geser(-1)} aria-label="Hari sebelumnya"><Icon name="right" /></button>
          <input type="date" value={hari} max={kini} onChange={(e) => e.target.value && onHari(e.target.value > kini ? kini : e.target.value)} aria-label="Tanggal penjualan" />
          <button className="icon-btn" disabled={hari >= kini} onClick={() => geser(1)} aria-label="Hari berikutnya"><Icon name="right" /></button>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><span>Total penjualan</span><b data-testid="ringkas-total">{rp(r.penjualan)}</b><i>{num(r.trx)} transaksi</i></div>
        <div className="kpi"><span>Belum dibayar</span><b data-testid="ringkas-sisa">{rp(r.sisa)}</b><i>sisa DP & bayar nanti</i></div>
        <div className="kpi"><span>Diterima tunai</span><b data-testid="ringkas-tunai">{rp(r.tunai)}</b><i>di luar kas awal laci</i></div>
        <div className="kpi"><span>Diterima non-tunai</span><b data-testid="ringkas-nontunai">{rp(r.nonTunai)}</b><i>transfer, QRIS, dll.</i></div>
      </div>
      {r.lama > 0 && <p className="muted small">Uang diterima termasuk {rp(r.lama)} pelunasan pesanan dari hari sebelumnya.</p>}
      {cakupan === SEMUA && toko.length > 1 && toko.map((t) => { const x = hitung(t.id); return <div key={t.id} className="row" data-testid="ringkas-toko"><span>{t.name} <span className="muted small">{num(x.trx)} transaksi</span></span><b>{rp(x.penjualan)}</b></div>; })}
    </section>
  );
}
