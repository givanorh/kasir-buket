import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { isiPapan, isPapan, ringkasPapan } from '../lib/papan';
import { addDays, dayKey, fmtDate, fmtShort, fmtTime, rp } from '../lib/format';
import { getDeviceConfig, setProductionStatus, type DeviceConfig } from '../lib/store';
import { retryJob } from '../lib/print';
import { Badge, Empty, Seg } from '../components/ui';
import { Icon } from '../components/icons';
import { AssignFloristModal, CancelModal, OrderDetail, PelunasanModal, RentalReturnModal, TextEditModal } from '../components/Order';
import { assigneeOf, canEditText, canSetStatus, needsFlorist, recentlyEdited, rolesOf, type Florist } from '../lib/rules';
import { useFlorists } from '../lib/staff';
import { isDenda, saringToko, SEMUA, tokoPesanan, wewenangDenda } from '../lib/produksi';
import { useToko } from '../lib/toko';
import type { SessionUser } from '../lib/session';
import { CancelRequests } from '../components/Alerts';
import { BebanPerangkai } from '../components/BebanPerangkai';
import { CardPrintModal } from '../components/CardPrint';
import { useSession } from '../lib/session';
import type { Order, Payment, ProductionStatus } from '../lib/types';

const COLS: { st: ProductionStatus; label: string; next: ProductionStatus; action: string }[] = [
  { st: 'antri', label: 'Antri', next: 'dirangkai', action: 'Mulai rangkai' },
  { st: 'dirangkai', label: 'Dirangkai', next: 'siap', action: 'Selesai dirangkai' },
  { st: 'siap', label: 'Siap diambil/antar', next: 'selesai', action: 'Sudah diambil' },
];

const sumPaid = (ps: Payment[]) => {
  const m = new Map<string, number>();
  for (const p of ps) if (!p.void) m.set(p.order_id, (m.get(p.order_id) || 0) + p.amount);
  return m;
};

/**
 * Papan ruang perangkai: urut jadwal, terlambat ditandai merah.
 * Antri → Dirangkai → Siap dikonfirmasi perangkai yang ditunjuk; Siap → Selesai: otomatis saat dilunasi, atau "Sudah diambil" (kasir) bila lunas sejak awal.
 * Kartu antri tanpa perangkai diberi peringatan dan tombol "Tunjuk perangkai" (Admin/owner).
 */
export default function Produksi() {
  const [when, setWhen] = useState<'aktif' | 'hari' | 'besok'>(dateFilter);
  function dateFilter(): 'aktif' | 'hari' | 'besok' {
    return location.hash.endsWith('?besok') ? 'besok' : location.hash.endsWith('?hari') ? 'hari' : 'aktif';
  }
  useEffect(() => {
    const update = () => { setWhen(dateFilter()); setFlor(''); setPilihToko(null); };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const me = useSession().user;
  // v1.32: antrean per toko. Kosong = tampilan awal akun ini; pilihan lain hanya berlaku selama halaman dibuka.
  const { toko, awal, cfg: aturan } = useToko();
  const [pilihToko, setPilihToko] = useState<string | null>(null);
  const lihat = pilihToko ?? awal;
  const role = me?.role;
  const isOwner = role === 'owner';
  const money = role !== 'perangkai';
  const [open, setOpen] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [textFor, setTextFor] = useState<string | null>(null);
  const [cardFor, setCardFor] = useState<string | null>(null);
  const [returnFor, setReturnFor] = useState<string | null>(null);
  const [waiveFor, setWaiveFor] = useState<string | null>(null);
  const putih = wewenangDenda(me, aturan);
  // v1.12: sewa papan akrilik yang belum dikembalikan (kasir/owner)
  const semuaSewa = useLiveQuery(async () => (money ? (await db.orders.filter((o) => !!o.rental && !o.rental.returned_at && !o.void && !o.deleted && !o.history_hidden).toArray()).sort((a, b) => a.rental!.due_back.localeCompare(b.rental!.due_back)) : []), [money]) || [];
  const returnOrder = useLiveQuery(() => (returnFor ? db.orders.get(returnFor) : undefined), [returnFor]);
  const [flor, setFlor] = useState('');
  const florists = useFlorists();
  const [cfg, setCfg] = useState<DeviceConfig | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => getDeviceConfig().then(setCfg);
    load();
    window.addEventListener('device-config', load);
    const t = setInterval(() => tick((x) => x + 1), 60000);
    return () => { window.removeEventListener('device-config', load); clearInterval(t); };
  }, []);
  const board = useLiveQuery(async () => {
    const os = await db.orders.where('production_status').anyOf('antri', 'dirangkai', 'siap').toArray();
    const ps = await db.payments.where('order_id').anyOf(os.map((o) => o.id)).toArray();
    return { os, paid: sumPaid(ps) };
  }, []);
  // pesanan yang sudah diambil tetapi masih bersisa tagihan (data lama atau bayar nanti): tetap bisa dilunasi di sini
  const semuaBelumLunas = useLiveQuery(async () => {
    if (!money) return [];
    const os = (await db.orders.where('production_status').equals('selesai').toArray()).filter((o) => !o.void && !o.deleted && !o.history_hidden);
    if (!os.length) return [];
    const paid = sumPaid(await db.payments.where('order_id').anyOf(os.map((o) => o.id)).toArray());
    return os.map((o) => ({ o, due: Math.max(0, o.total - (paid.get(o.id) || 0)) })).filter((x) => x.due > 0)
      .sort((a, b) => (a.o.done_at || '').localeCompare(b.o.done_at || ''));
  }, [money]) || [];
  const jobs = useLiveQuery(() => db.print_jobs.where('status').anyOf('pending', 'printing', 'error').toArray(), []) || [];
  const sel = useLiveQuery(() => (open ? db.orders.get(open) : undefined), [open]);
  const payOrder = useLiveQuery(() => (payFor ? db.orders.get(payFor) : undefined), [payFor]);
  const assignOrder = useLiveQuery(() => (assignFor ? db.orders.get(assignFor) : undefined), [assignFor]);
  const textOrder = useLiveQuery(() => (textFor ? db.orders.get(textFor) : undefined), [textFor]);
  const waiveOrder = useLiveQuery(() => (waiveFor ? db.orders.get(waiveFor) : undefined), [waiveFor]);
  const cardOrder = useLiveQuery(() => (cardFor ? db.orders.get(cardFor) : undefined), [cardFor]);

  const orders = board?.os || [];
  const rentals = lihat ? saringToko(semuaSewa, lihat, toko) : [];
  const unpaidDone = lihat ? semuaBelumLunas.filter((x) => saringToko([x.o], lihat, toko).length) : [];
  const cocok = useMemo(() => {
    const today = dayKey(new Date());
    const tomorrow = dayKey(addDays(new Date(), 1));
    return orders
      .filter((o) => !o.void && !o.deleted && !o.history_hidden) // v1.28: yang dihapus owner dari Riwayat ikut keluar dari Produksi
      .filter((o) => !flor || (flor === '-' ? assigneeOf(o, florists) === null : (o.florist_id ? o.florist_id === flor : o.florist === flor || assigneeOf(o, florists) === flor)))
      .filter((o) => when === 'aktif' || dayKey(o.due_at || o.created_at!) === (when === 'hari' ? today : tomorrow))
      .sort((a, b) => (a.due_at || a.created_at || '').localeCompare(b.due_at || b.created_at || ''));
  }, [orders, when, flor, florists]);
  const list = lihat ? saringToko(cocok, lihat, toko) : [];
  const station = cfg?.stationTargets || [];
  const myJobs = jobs.filter((j) => station.includes(j.target));
  const dueOf = (o: Order) => Math.max(0, o.total - (board?.paid.get(o.id) || 0));

  return (
    <div className="page">
      {isOwner && <CancelRequests onOpen={setOpen} />}
      {isOwner && <BebanPerangkai florists={florists} />}
      <div className="toolbar">
        {aturan.pisah && toko.length > 1 && lihat && (
          <div className="toko-seg" data-testid="pilih-toko">
            <Seg value={lihat} onChange={setPilihToko} options={[...toko.map((t) => ({ value: t.id, label: t.name })), { value: SEMUA, label: 'Semua' }]
              .map((t) => ({ value: t.value, label: <>{t.label} <b>{saringToko(cocok, t.value, toko).length}</b></> }))} />
          </div>
        )}
        <Seg value={when} onChange={setWhen} options={[{ value: 'aktif', label: 'Semua aktif' }, { value: 'hari', label: 'Hari ini' }, { value: 'besok', label: 'Besok' }]} />
        <div className="chips small" data-testid="florist-filter">
          <button className={!flor ? 'on' : ''} onClick={() => setFlor('')}>Semua perangkai</button>
          {florists.map((f) => <button key={f.id || f.name} className={flor === (f.id || f.name) ? 'on' : ''} onClick={() => setFlor(f.id || f.name)}>{f.name}</button>)}
          <button className={flor === '-' ? 'on' : ''} onClick={() => setFlor('-')}>Belum ditunjuk</button>
        </div>
        {station.length > 0 && (
          <span className="station" data-testid="station">
            <Icon name="print" size={16} />Stasiun cetak aktif ({station.join(', ')}) · antre {myJobs.filter((j) => j.status !== 'error').length}
            {myJobs.filter((j) => j.status === 'error').map((j) => <button key={j.id} className="btn small danger" onClick={() => retryJob(j)} title={j.error}>Ulangi gagal</button>)}
            <a className="btn small" href="#/stasiun" data-testid="buka-stasiun">Mode Stasiun</a>
          </span>
        )}
      </div>
      <div className="board">
        {COLS.map((c) => {
          const xs = list.filter((o) => o.production_status === c.st);
          return (
            <div key={c.st} className="bcol">
              <div className="bhead">{c.label} <span>{xs.reduce((s, o) => s + o.items.reduce((a, i) => a + i.qty, 0), 0)} item</span></div>
              {xs.map((o) => <Card key={o.id} o={o} col={c} me={me} florists={florists} due={board ? dueOf(o) : null} toko={lihat === SEMUA && toko.length > 1 ? toko.find((t) => t.id === tokoPesanan(o, toko))?.name : undefined} putih={putih} onWaive={() => setWaiveFor(o.id)} onOpen={() => setOpen(o.id)} onPay={() => setPayFor(o.id)} onAssign={() => setAssignFor(o.id)} onEditText={() => setTextFor(o.id)} onPrintCard={() => setCardFor(o.id)} />)}
              {!xs.length && <Empty>—</Empty>}
            </div>
          );
        })}
      </div>
      {rentals.length > 0 && (
        <div className="stack" data-testid="sewa-aktif">
          <h3 className="section-h">Sewa papan akrilik belum kembali</h3>
          <div className="table" style={{ ['--cols' as string]: '150px minmax(0,1fr) 200px 170px', ['--cols-sm' as string]: 'minmax(0,1fr) auto' }}>
            {rentals.map((o) => {
              const late = new Date(o.rental!.due_back).getTime() < Date.now();
              return (
                <div key={o.id} className="trow">
                  <div className="hide-sm"><b>{o.no}</b><div className="muted">{o.rental!.kampus || 'ambil/antar'}</div></div>
                  <div>{o.customer_name || o.rental!.id_name}<div className="muted">jaminan {o.rental!.id_type} a.n. {o.rental!.id_name}</div></div>
                  <div className={late ? 'red' : ''}>Kembali {fmtShort(o.rental!.due_back)}{late ? ' · terlambat' : ''}</div>
                  <button className="btn small" onClick={() => setReturnFor(o.id)} data-testid="btn-kembali">Pengembalian</button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {unpaidDone.length > 0 && (
        <div className="stack" data-testid="unpaid-done">
          <h3 className="section-h">Sudah diambil, belum lunas</h3>
          <div className="table" style={{ ['--cols' as string]: '150px minmax(0,1fr) 140px 190px', ['--cols-sm' as string]: 'minmax(96px,auto) minmax(0,1fr) auto' }}>
            {unpaidDone.map(({ o, due }) => (
              <div key={o.id} className="trow">
                <div><b>{o.no}</b><div className="muted">{fmtShort(o.done_at || o.created_at)}</div></div>
                <div className="grow">{o.customer_name || 'Umum'}<div className="muted">{o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</div></div>
                <div className="right hide-sm">Sisa <b className="red">{rp(due)}</b></div>
                <button className="btn primary small" onClick={() => setPayFor(o.id)}>Bayar pelunasan · {rp(due)}</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {sel && <OrderDetail order={sel} onClose={() => setOpen(null)} />}
      {payOrder && <PelunasanModal order={payOrder} onClose={() => setPayFor(null)} />}
      {assignOrder && <AssignFloristModal order={assignOrder} onClose={() => setAssignFor(null)} />}
      {textOrder && <TextEditModal order={textOrder} onClose={() => setTextFor(null)} />}
      {returnOrder && <RentalReturnModal order={returnOrder} onClose={() => setReturnFor(null)} />}
      {waiveOrder && putih && <CancelModal mode={putih === 'putih' ? 'void' : 'request'} order={waiveOrder} onClose={() => setWaiveFor(null)} />}
      {cardOrder && <CardPrintModal order={cardOrder} onClose={() => setCardFor(null)} />}
    </div>
  );
}

function Card({ o, col, me, florists, due, toko, putih, onWaive, onOpen, onPay, onAssign, onEditText, onPrintCard }: {
  o: Order; col: (typeof COLS)[number]; me: SessionUser | null; florists: Florist[]; due: number | null; toko?: string; putih: 'putih' | 'ajukan' | null; onWaive: () => void; onOpen: () => void; onPay: () => void; onAssign: () => void; onEditText: () => void; onPrintCard: () => void;
}) {
  const role = me?.role;
  const roles = rolesOf(me);
  const assignee = assigneeOf(o, florists);
  const unassigned = assignee === null && needsFlorist(o);
  const canAssign = roles.includes('owner') || roles.includes('kasir');
  const assignedName = assignee ? florists.find((f) => f.id === assignee)?.name || o.florist : o.florist;
  const hint = col.next === 'selesai' ? 'Dikonfirmasi Admin setelah pesanan diambil/diantar'
    : unassigned ? 'Tunjuk perangkai dulu' : `Hanya ${assignedName || 'perangkai yang ditunjuk'} yang bisa menekan tombol ini`;
  const mine = !!assignee && assignee === me?.id;
  const at = o.due_at ? new Date(o.due_at) : null;
  const late = at && at.getTime() < Date.now() && o.production_status !== 'siap';
  const soon = at && !late && at.getTime() - Date.now() < 2 * 3600e3;
  const h1 = !!at && o.fulfillment !== 'sekarang' && dayKey(at) === dayKey(addDays(new Date(), 1)) && (o.production_status === 'antri' || o.production_status === 'dirangkai');
  const money = role !== 'perangkai';
  // Siap + masih ada sisa tagihan (DP / bayar nanti): kasir menagih pelunasan, pesanan langsung Selesai (selesaiSaatLunas)
  const needPay = money && col.st === 'siap' && due !== null && due > 0;
  const allowed = due !== null && canSetStatus(me, o, col.next, due, assignee);
  return (
    <div className={`bcard ${late ? 'late' : soon ? 'soon' : h1 ? 'h1' : ''} ${unassigned ? 'unassigned' : ''} ${mine ? 'mine' : ''}`} data-testid="prod-card">
      {unassigned && <div className="bc-flag red" data-testid="belum-ditunjuk">Perangkai belum ditunjuk</div>}
      {h1 && <div className="bc-flag">H-1: untuk besok, belum selesai</div>}
      {o.cancel_request?.status === 'pending' && <div className="bc-flag red">{isDenda(o) ? 'Pemutihan denda menunggu owner' : 'Pengajuan batal menunggu owner'}</div>}
      {isDenda(o) && o.cancel_request?.status === 'rejected' && <div className="bc-flag red">Pemutihan ditolak owner{o.cancel_request.decision_note ? `: ${o.cancel_request.decision_note}` : ''}</div>}
      <div className="bc-top" onClick={onOpen}>
        <span className="bc-due">{isDenda(o) ? 'DENDA SEWA' : o.fulfillment === 'sekarang' ? 'READY' : `${o.fulfillment === 'antar' ? 'Antar' : 'Ambil'} ${dayKey(o.due_at!) === dayKey(new Date()) ? 'Hari ini' : fmtDate(o.due_at)} ${fmtTime(o.due_at)}`}</span>
        <span className="bc-no">{toko && <span data-testid="bc-toko">{toko} · </span>}#{o.no.split('-').pop()}</span>
      </div>
      {/* yang dicari orang di papan ini: buket siapa dan siapa yang merangkai */}
      <div className="bc-people" onClick={onOpen}>
        <div data-testid="bc-pelanggan"><span>Pelanggan</span><b>{o.customer_name || 'Umum'}</b></div>
        {(o.florist || unassigned) && <div data-testid="bc-perangkai"><span>Perangkai{mine ? ' (Anda)' : ''}</span><b className={o.florist ? '' : 'red'}>{o.florist ? assignedName : 'Belum ada'}</b></div>}
      </div>
      <div className="bc-body" onClick={onOpen}>
        <div className="bc-items">
          {o.items.map((it, i) => <div key={i} className="bc-item"><span>{it.qty}×</span><span>{it.name}{it.note && <em>{it.note}</em>}</span></div>)}
        </div>
        {o.notes && <div className="bc-note"><b>Catatan:</b> {o.notes}</div>}
        {o.card_message && <div className="bc-note"><b>Kartu:</b> “{o.card_message}”</div>}
        {isiPapan(o.papan) && <div className="bc-note"><b>Papan:</b> {ringkasPapan(o.papan!)}</div>}
        {recentlyEdited(o) && <div className="bc-edited" data-testid="teks-diubah">Diubah {fmtTime(o.text_edited_at)} oleh {o.text_edited_name || '-'}</div>}
        {money && due !== null && due > 0 && <div className="bc-pay"><Badge tone={due < o.total ? 'amber' : 'red'}>{due < o.total ? 'DP' : 'Belum bayar'}</Badge> sisa {rp(due)}</div>}
      </div>
      {canEditText(me, o) && <button className="btn ghost small bc-edit" onClick={onEditText} data-testid="btn-edit-teks">Edit kartu &amp; catatan</button>}
      {col.st === 'siap' && !!o.card_message?.trim() && <button className="btn small bc-edit" onClick={onPrintCard} data-testid="btn-print-ucapan"><Icon name="print" size={15} />Print ucapan</button>}
      {(isiPapan(o.papan) || o.items.some((i) => isPapan(i.name))) && <a className="btn small bc-edit" href={`#/ucapan?o=${o.id}`} data-testid="btn-print-papan"><Icon name="print" size={15} />{isiPapan(o.papan) ? 'Print papan' : 'Isi ucapan papan'}</a>}
      {unassigned && canAssign && <button className="btn" onClick={onAssign} data-testid="btn-tunjuk">Tunjuk perangkai</button>}
      {isDenda(o) && putih && o.cancel_request?.status !== 'pending' && <button className="btn small bc-edit" onClick={onWaive} data-testid="btn-putihkan">{putih === 'putih' ? 'Putihkan denda' : 'Ajukan pemutihan denda'}</button>}
      {needPay
        ? <button className="btn primary" onClick={onPay} data-testid="btn-bayar-pelunasan">Bayar pelunasan · {rp(due!)}</button>
        : <button className="btn primary" disabled={!allowed} title={allowed ? undefined : hint} onClick={() => setProductionStatus(o, col.next)} data-testid={`act-${col.st}`}>{col.action}</button>}
    </div>
  );
}
