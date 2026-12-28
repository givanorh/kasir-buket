import { useMemo, useState } from 'react';
import { PERIODE, rekapBeban, rentangBeban, type Beban, type Periode } from '../lib/beban';
import { db } from '../lib/db';
import { addDays, dayKey, fmtDate, num } from '../lib/format';
import { useLiveQuery } from '../lib/live';
import type { Florist } from '../lib/rules';
import type { Order } from '../lib/types';

const LABEL: Record<Periode, string> = { hari: 'Harian', minggu: 'Mingguan', tahun: 'Tahunan' };
const tgl = (d: Date) => fmtDate(d.toISOString()).replace(/^\S+ | \d{4}$/g, '');

/** v1.29: rekap beban tiap perangkai di atas papan Produksi. Hanya dipasang untuk akun owner. Terbuka/tertutup diingat per perangkat. */
export function BebanPerangkai({ florists }: { florists: Florist[] }) {
  const [buka, setBuka] = useState(() => { try { return localStorage.getItem('kb_beban') !== 'tutup'; } catch { return true; } });
  const simpanBuka = (b: boolean) => { setBuka(b); try { localStorage.setItem('kb_beban', b ? 'buka' : 'tutup'); } catch { /* penyimpanan ditolak: cukup untuk sesi ini */ } };
  const today = dayKey(new Date());
  const r = useMemo(() => rentangBeban(new Date()), [today]);
  const orders = useLiveQuery(async () => {
    const [a, b] = [Math.min(+r.minggu[0], +r.tahun[0]), Math.max(+r.minggu[1], +r.tahun[1])].map((t) => new Date(t).toISOString());
    // riwayat impor Kasir Pintar (kpo-, ribuan baris) tidak punya perangkai: disisihkan dari kunci indeks, tanpa membaca isinya
    const ids = (await db.orders.where('due_at').between(a, b, true, false).primaryKeys()).filter((id) => !id.startsWith('kpo-'));
    return (await db.orders.bulkGet(ids)).filter((o): o is Order => !!o);
  }, [today]);
  const rekap = useMemo(() => (orders ? rekapBeban(orders, florists, new Date()) : null), [orders, florists, today]);
  if (!rekap) return null;
  const ket: Record<Periode, string> = { hari: fmtDate(r.hari[0].toISOString()).replace(/ \d{4}$/, ''), minggu: `${tgl(r.minggu[0])} s.d. ${tgl(addDays(r.minggu[1], -1))}`, tahun: String(r.tahun[0].getFullYear()) };
  const sel = (j: Beban) => <><b className={j.buket ? '' : 'nol'}>{num(j.buket)}</b>{j.belum > 0 && <span>{num(j.belum)} belum<i> selesai</i></span>}</>;
  return (
    <details className="beban" open={buka} onToggle={(e) => simpanBuka(e.currentTarget.open)} data-testid="beban">
      <summary><b>Beban perangkai</b><span>Jumlah buket menurut jadwal ambil/antar</span></summary>
      <div className="beban-geser">
        <table style={{ ['--n' as string]: rekap.baris.length + 2 }}>
          <thead><tr><td />{rekap.baris.map((b) => <th key={b.key} scope="col" className={b.key === '-' ? 'red' : ''}>{b.name}</th>)}<th scope="col">Semua</th></tr></thead>
          <tbody>
            {PERIODE.map((p) => (
              <tr key={p} data-testid={`beban-${p}`}>
                <th scope="row">{LABEL[p]}<span>{ket[p]}</span></th>
                {rekap.baris.map((b) => <td key={b.key}>{sel(b.jumlah[p])}</td>)}
                <td>{sel(rekap.total[p])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
