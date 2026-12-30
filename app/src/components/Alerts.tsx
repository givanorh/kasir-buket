// Peringatan lintas halaman: pesanan H-1 / hari ini yang belum selesai dirangkai, dan pengajuan pembatalan untuk owner.
import { useEffect, useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { addDays, dayKey, fmtDate, fmtShort, fmtTime, rp } from '../lib/format';
import { rentalFines } from '../lib/catalog';
import { isDenda, saringToko, SEMUA, sewaPerHari, tokoPesanan } from '../lib/produksi';
import { decideCancel } from '../lib/store';
import { useToko, type useSewaIngat } from '../lib/toko';
import { Icon } from './icons';
import { RentalReturnModal } from './Order';
import { Modal, toast } from './ui';
import type { Order } from '../lib/types';

const OPEN = ['antri', 'dirangkai'];

/** Pesanan berjadwal (ambil/antar) untuk hari ini & besok yang statusnya masih Antri/Dirangkai, sebatas toko akun ini (v1.32) agar jumlahnya sama dengan papan Produksi. */
export function useDueSoon() {
  const { toko, awal } = useToko();
  const list = useLiveQuery(() => db.orders.where('production_status').anyOf(OPEN).toArray(), []) || [];
  const [today, setToday] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const tick = () => setToday(dayKey(new Date()));
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const tomorrow = dayKey(addDays(new Date(), 1));
  const xs = saringToko(awal ? list : [], awal || SEMUA, toko).filter((o) => !o.void && !o.deleted && !o.history_hidden && o.fulfillment !== 'sekarang' && o.due_at);
  const sort = (a: Order, b: Order) => (a.due_at || '').localeCompare(b.due_at || '');
  return {
    today: xs.filter((o) => dayKey(o.due_at!) === today).sort(sort),
    tomorrow: xs.filter((o) => dayKey(o.due_at!) === tomorrow).sort(sort),
    tomorrowKey: tomorrow,
  };
}

// Rincian dapat diperiksa tanpa meninggalkan halaman aktif.
export function DueAlert() {
  const { today, tomorrow, tomorrowKey } = useDueSoon();
  const [hidden, setHidden] = useState('');
  const [open, setOpen] = useState(false);
  const key = tomorrowKey + JSON.stringify([...today, ...tomorrow].map(o => [o.id, o.due_at, o.florist]));
  const count = today.length + tomorrow.length;
  useEffect(() => { if (!count) setOpen(false); }, [count]);
  if (!count || hidden === key) return null;
  const both = today.length && tomorrow.length;
  const label = both ? `${today.length} hari ini · ${tomorrow.length} besok`
    : `${count} pesanan belum selesai ${today.length ? 'hari ini' : 'besok'}`;
  return (
    <div className="due-strip" data-testid="due-alert">
      <button className="due-open" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="warning" /><span role="status">{both ? <><span className="due-prefix">Belum selesai · </span>{label}</> : label}</span><Icon name="right" />
      </button>
      <button className="icon-btn" onClick={() => setHidden(key)} aria-label="Sembunyikan peringatan"><Icon name="close" /></button>
      {open && <Modal title="Pesanan belum selesai" onClose={() => setOpen(false)}>
        {([['hari', today], ['besok', tomorrow]] as const).map(([day, group]) => group.length > 0 &&
          <section key={day} className="due-list" data-testid={'due-' + day}>
            <div className="row">
              <b>{day === 'hari' ? 'Hari ini' : 'Besok'} · {fmtDate(group[0].due_at)}</b>
              <a className="btn small" onClick={() => {
                setOpen(false);
                if (location.hash === '#/produksi?' + day) window.dispatchEvent(new Event('hashchange'));
              }} href={'#/produksi?' + day}>Buka Produksi</a>
            </div>
            {group.map(o => <div className="due-order" key={o.id}>
              <b>{fmtTime(o.due_at)}</b>
              <div>#{o.no.split('-').pop()}<div className="muted small">{o.florist || 'Belum ditunjuk'}</div></div>
              <span className="small">{o.production_status === 'antri' ? 'Antre' : 'Dirangkai'}</span>
            </div>)}
          </section>)}
      </Modal>}
    </div>
  );
}

const J24 = 24 * 3600e3;

/** v1.32: papan akrilik yang belum kembali, di tab Kasir. Tertutup sampai daftarnya berubah (misalnya ada yang baru lewat batas). */
export function RentalAlert({ s }: { s: ReturnType<typeof useSewaIngat> }) {
  const { telat, hari, nanti, toko, awal, cfg, now } = s;
  const [hidden, setHidden] = useState('');
  const [open, setOpen] = useState(false);
  const [kembali, setKembali] = useState<string | null>(null);
  const order = useLiveQuery(() => (kembali ? db.orders.get(kembali) : undefined), [kembali]);
  const key = JSON.stringify([telat, hari, nanti].map((g) => g.map((o) => o.id)));
  const label = [telat.length && `${telat.length} terlambat`, hari.length && `${hari.length} hari ini`, nanti.length && `${nanti.length} ${cfg.ingat_rentang === 'besok' ? 'besok' : 'berikutnya'}`].filter(Boolean).join(' · ');
  const modal = order && <RentalReturnModal order={order} onClose={() => setKembali(null)} />;
  if (!label || hidden === key) return modal || null;
  return (
    <>
      <div className={`due-strip ${telat.length ? 'telat' : ''}`} data-testid="sewa-alert">
        <button className="due-open" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <Icon name="warning" /><span role="status"><span className="due-prefix">Papan akrilik belum kembali · </span><span className="due-short">Papan akrilik: </span>{label}</span><Icon name="right" />
        </button>
        <button className="icon-btn" onClick={() => setHidden(key)} aria-label="Sembunyikan pengingat papan akrilik"><Icon name="close" /></button>
      </div>
      {open && <Modal title="Papan akrilik belum kembali" onClose={() => setOpen(false)}>
        {([['telat', 'Terlambat', telat], ['hari', 'Kembali hari ini', hari], ['nanti', cfg.ingat_rentang === 'besok' ? 'Kembali besok' : 'Berikutnya', nanti]] as const).map(([k, judul, group]) => group.length > 0 &&
          <section key={k} className="due-list" data-testid={`sewa-${k}`}>
            <b className={k === 'telat' ? 'red' : ''}>{judul} · {group.length}</b>
            {group.map((o) => {
              const lewat = Math.max(0, now - +new Date(o.rental!.due_back));
              const f = rentalFines({ flowersLost: 0, tripodLost: false, boardLost: false, lateMs: lewat, perDay: sewaPerHari(o) }, cfg.denda);
              return (
                <div className="due-order sewa" key={o.id} data-testid="sewa-baris">
                  <div><b>{o.customer_name || o.rental!.id_name}</b>
                    <div className="muted small">#{o.no.split('-').pop()}{o.customer_phone ? ` · ${o.customer_phone}` : ''}{awal === SEMUA && toko.length > 1 ? ` · ${toko.find((t) => t.id === tokoPesanan(o, toko))?.name}` : ''}</div>
                    <div className={`small ${lewat ? 'red' : ''}`}>Batas {fmtShort(o.rental!.due_back)}{lewat ? ` · lewat ${lewat < J24 ? `${Math.max(1, Math.floor(lewat / 3600e3))} jam` : `${Math.floor(lewat / J24)} hari`}` : ''}{f.total ? ` · denda ${rp(f.total)}` : ''}</div></div>
                  <button className="btn small" onClick={() => { setOpen(false); setKembali(o.id); }} data-testid="sewa-kembalikan">Pengembalian</button>
                </div>
              );
            })}
          </section>)}
      </Modal>}
      {modal}
    </>
  );
}

export function usePendingCancels() {
  return useLiveQuery(() => db.orders.filter((o) => o.cancel_request?.status === 'pending' && !o.void).toArray(), []) || [];
}

/** Daftar pengajuan pembatalan dan pemutihan denda (owner) dengan tombol setujui/tolak. */
export function CancelRequests({ onOpen }: { onOpen?: (id: string) => void }) {
  const list = usePendingCancels();
  const [busy, setBusy] = useState('');
  if (!list.length) return null;
  async function decide(o: Order, ok: boolean) {
    const note = ok ? '' : window.prompt('Alasan menolak (opsional)') ?? null;
    if (note === null) return;
    setBusy(o.id);
    try { await decideCancel(o, ok, note); toast(!ok ? `Pengajuan ${o.no} ditolak` : isDenda(o) ? `Denda ${o.no} diputihkan` : `Pesanan ${o.no} dibatalkan`); } finally { setBusy(''); }
  }
  return (
    <section className="card approvals" data-testid="cancel-requests">
      <h3>Menunggu persetujuan {list.some(isDenda) ? (list.every(isDenda) ? 'pemutihan denda' : 'pembatalan & pemutihan denda') : 'pembatalan'} ({list.length})</h3>
      {list.map((o) => (
        <div key={o.id} className="appr">
          <button className="linkish grow" onClick={() => onOpen?.(o.id)}>
            <b>{o.no}</b> · {o.customer_name || 'Umum'} · {isDenda(o) ? `denda sewa ${rp(o.total)}` : `${rp(o.total)} lunas`}
            <div className="muted">{o.cancel_request!.by_name}: “{o.cancel_request!.reason}”</div>
          </button>
          <button className="btn small" disabled={!!busy} onClick={() => decide(o, false)}>Tolak</button>
          <button className="btn small danger" disabled={!!busy} onClick={() => decide(o, true)} data-testid="setujui-batal">{isDenda(o) ? 'Setujui pemutihan' : <>Setujui &amp; batalkan</>}</button>
        </div>
      ))}
    </section>
  );
}
