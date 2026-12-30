// Komponen pesanan bersama: label status, detail operasional (Produksi), jendela pelunasan, dan pembatalan.
// Riwayat (pages/Pesanan.tsx) hanya menampilkan catatan; semua aksi ada di sini dan dipakai halaman Produksi.
import { useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { isiPapan, ringkasPapan } from '../lib/papan';
import { addPayment, alasanPutih, checkout, decideCancel, editOrderText, markRentalReturned, requestCancel, setProductionStatus, voidOrder, withdrawCancel } from '../lib/store';
import { rentalFines } from '../lib/catalog';
import { isDenda, sewaPerHari, wewenangDenda } from '../lib/produksi';
import { useProdCfg } from '../lib/toko';
import { fmtDateTime, fmtShort, num, rp } from '../lib/format';
import { printOrder } from '../lib/print';
import { useSession } from '../lib/session';
import { storeCfg } from '../lib/settings';
import { Badge, Field, Modal, MoneyInput, toast } from './ui';
import { assigneeOf, canEditText, canSetStatus, matchFlorist, needsFlorist, rolesOf, selesaiSaatLunas, type Florist } from '../lib/rules';
import { assignFlorist, useFlorists } from '../lib/staff';
import type { Order, Payment, ProductionStatus } from '../lib/types';

export const PROD_LABEL: Record<ProductionStatus, string> = { antri: 'Antri', dirangkai: 'Dirangkai', siap: 'Siap', selesai: 'Selesai', batal: 'Batal' };
const PROD_TONE: Record<ProductionStatus, 'gray' | 'amber' | 'blue' | 'green' | 'red'> = { antri: 'gray', dirangkai: 'amber', siap: 'blue', selesai: 'green', batal: 'red' };
export const prodBadge = (s: ProductionStatus) => <Badge tone={PROD_TONE[s]}>{PROD_LABEL[s]}</Badge>;
export const payBadge = (st: 'lunas' | 'dp' | 'belum') => <Badge tone={st === 'lunas' ? 'green' : st === 'dp' ? 'amber' : 'red'}>{st === 'lunas' ? 'Lunas' : st === 'dp' ? 'DP' : 'Belum bayar'}</Badge>;
export const PAY_KIND: Record<Payment['kind'], string> = { lunas: 'Lunas', dp: 'DP', pelunasan: 'Pelunasan' };

export const livePays = (ps: Payment[]) => ps.filter((p) => !p.void).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
export const paidSum = (ps: Payment[]) => ps.filter((p) => !p.void).reduce((s, p) => s + p.amount, 0);


/** Jendela pelunasan DP / bayar nanti. Setelah lunas, struk pelunasan dicetak ke printer kasir. */
export function PelunasanModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const paymentsQ = useLiveQuery(() => db.payments.where('order_id').equals(order.id).toArray(), [order.id]);
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const methods = storeCfg(settings).methods;
  const pays = livePays(paymentsQ || []);
  const paid = paidSum(pays);
  const due = Math.max(0, order.total - paid);
  const [method, setMethod] = useState('Tunai');
  const [amt, setAmt] = useState(0);
  const [received, setReceived] = useState(0);
  const [busy, setBusy] = useState(false);
  const pay = Math.min(amt || due, due);
  const cash = method === 'Tunai';
  const short = cash && received > 0 && received < pay;
  const change = cash ? Math.max(0, received - pay) : 0;
  const sugg = [...new Set([pay, Math.ceil(pay / 50000) * 50000, Math.ceil(pay / 100000) * 100000].filter((x) => x >= pay && x > 0))].slice(0, 3);

  async function submit() {
    setBusy(true);
    try {
      const a = await addPayment(order, method, pay);
      if (!a) { toast('Tidak ada sisa tagihan'); onClose(); return; }
      if (paid + a >= order.total) {
        const r = await printOrder(order, ['kasir'], { copyLabel: 'STRUK PELUNASAN' });
        toast(`Lunas${selesaiSaatLunas(order, paid + a) ? ', pesanan selesai' : ''}. Pelunasan ${rp(a)} dicatat${change ? `, kembalian ${rp(change)}` : ''}. ${r[0]?.ok ? 'Struk pelunasan dicetak.' : `Struk gagal dicetak: ${r[0]?.error}`}`, r[0]?.ok ? 'ok' : 'err');
      } else {
        toast(`Pembayaran ${rp(a)} dicatat. Sisa ${rp(order.total - paid - a)}.`);
      }
      onClose();
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }

  return (
    <Modal title={`Pelunasan ${order.no}`} onClose={onClose}
      footer={<button className="btn primary big grow" disabled={busy || !paymentsQ || !due || pay <= 0 || short} onClick={submit} data-testid="btn-lunasi">
        {busy ? 'Menyimpan…' : pay < due ? `Bayar sebagian · ${rp(pay)}` : `Bayar pelunasan · ${rp(pay)}`}</button>}>
      <div className="stack" data-testid="pelunasan">
        <div className="sum">
          <div className="row"><span>{order.customer_name || 'Umum'} · {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</span></div>
          <div className="row"><span>Total</span><b>{rp(order.total)}</b></div>
          {pays.map((p) => <div key={p.id} className="row muted"><span>{PAY_KIND[p.kind]} {p.method} · {fmtShort(p.created_at)}</span><span>−{num(p.amount)}</span></div>)}
          <div className="row total"><span>Sisa tagihan</span><span data-testid="sisa">{rp(due)}</span></div>
        </div>
        <div className="chips">{methods.map((m) => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m}</button>)}</div>
        <Field label="Nominal pelunasan" hint={pay < due ? `Sisa setelah bayar: ${rp(due - pay)}` : 'Default = seluruh sisa tagihan'}><MoneyInput value={amt || due} onChange={setAmt} ariaLabel="Nominal pelunasan" /></Field>
        {cash && (
          <>
            <Field label="Uang diterima"><MoneyInput value={received} onChange={setReceived} ariaLabel="Uang diterima pelunasan" /></Field>
            <div className="chips small">{sugg.map((x) => <button key={x} onClick={() => setReceived(x)}>{x === pay ? 'Uang pas' : num(x)}</button>)}</div>
            {received > 0 && <div className={`change ${short ? 'red' : ''}`}>{short ? `Kurang ${rp(pay - received)}` : `Kembalian ${rp(change)}`}</div>}
          </>
        )}
        <p className="muted small">Setelah lunas, struk pelunasan (status LUNAS, tanggal DP dan pelunasan) otomatis dicetak ke printer kasir.{order.production_status === 'siap' ? ' Pesanan langsung berstatus Selesai.' : ''}</p>
      </div>
    </Modal>
  );
}

const REASONS = ['Pelanggan membatalkan', 'Salah input', 'Bahan tidak tersedia', 'Pesanan dobel', 'Tidak bisa diantar'];

const REASONS_DENDA = ['Papan kembali tepat waktu, telat dicatat', 'Cuaca atau kendala jalan', 'Kesalahan dari toko', 'Pelanggan tetap'];

function Alasan({ value, onChange, pilihan }: { value: string; onChange: (v: string) => void; pilihan: string[] }) {
  return <>
    <div className="chips small">{pilihan.map((r) => <button key={r} type="button" className={value === r ? 'on' : ''} onClick={() => onChange(r)}>{r}</button>)}</div>
    <Field label="Alasan (wajib)"><textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} data-testid="alasan-batal" /></Field>
  </>;
}

/** Batalkan (`void`) atau ajukan ke owner (`request`). Transaksi denda sewa memakai jendela yang sama dengan istilah pemutihan. */
export function CancelModal({ mode, order, onClose }: { mode: 'void' | 'request'; order: Order; onClose: () => void }) {
  const me = useSession().user;
  const denda = isDenda(order), ajukan = mode === 'request';
  const dibayar = paidSum(useLiveQuery(() => db.payments.where('order_id').equals(order.id).toArray(), [order.id]) || []);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function kirim() {
    setBusy(true);
    try {
      if (ajukan) await requestCancel(order, reason);
      else await voidOrder(order, denda ? alasanPutih(reason.trim(), me?.name) : reason);
      toast(ajukan ? `Pengajuan ${denda ? 'pemutihan denda' : 'pembatalan'} dikirim ke owner` : denda ? 'Denda diputihkan' : 'Transaksi dibatalkan');
      onClose();
    } finally { setBusy(false); }
  }
  return (
    <Modal title={denda ? `${ajukan ? 'Ajukan pemutihan' : 'Putihkan'} denda ${order.no}` : ajukan ? `Ajukan pembatalan ${order.no}` : `Batalkan ${order.no}`} onClose={onClose}
      footer={<button className="btn danger grow" disabled={busy || reason.trim().length < 3} data-testid="kirim-batal" onClick={kirim}>
        {ajukan ? 'Kirim pengajuan ke owner' : denda ? `Putihkan denda ${rp(order.total)}` : 'Batalkan transaksi'}</button>}>
      <div className="stack">
        <p className="muted">{denda ? (ajukan ? `Denda ${rp(order.total)} tetap tercatat sebagai tagihan sampai owner menyetujui.` : `Tagihan denda ${rp(order.total)} dihapus. Catatannya tetap ada di Riwayat beserta alasan.`) + (dibayar ? ` ${rp(dibayar)} yang sudah dibayar penyewa ikut dibatalkan, jadi uangnya perlu dikembalikan.` : '')
          : ajukan ? `Pesanan ini sudah lunas (${rp(order.total)}). Owner menerima pengajuan beserta alasan, lalu menyetujui atau menolak.` : 'Pesanan dan pembayarannya dibatalkan; stok produk dikembalikan.'}</p>
        <Alasan value={reason} onChange={setReason} pilihan={denda ? REASONS_DENDA : REASONS} />
      </div>
    </Modal>
  );
}

/** Detail operasional pesanan (dibuka dari Produksi): perangkai, status sesuai peran, pelunasan, cetak, pembatalan. */
export function OrderDetail({ order, onClose }: { order: Order; onClose: () => void }) {
  const s = useSession();
  const role = s.user?.role;
  const roles = rolesOf(s.user);
  const florists = useFlorists();
  const assignee = assigneeOf(order, florists);
  const paymentsQ = useLiveQuery(() => db.payments.where('order_id').equals(order.id).toArray(), [order.id]);
  const pays = livePays(paymentsQ || []);
  const paid = paidSum(pays);
  const due = Math.max(0, order.total - paid);
  const canEdit = role !== 'perangkai';
  const owner = role === 'owner';
  const lunas = order.total > 0 && paid >= order.total;
  const cr = order.cancel_request;
  const pending = cr?.status === 'pending';
  const [cancelMode, setCancelMode] = useState<'void' | 'request' | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const denda = isDenda(order);
  const putih = wewenangDenda(s.user, useProdCfg());
  async function decide(ok: boolean) {
    const note = ok ? '' : window.prompt('Alasan menolak (opsional)') ?? null;
    if (note === null) return;
    await decideCancel(order, ok, note);
    toast(ok ? (denda ? 'Denda diputihkan' : 'Pesanan dibatalkan') : 'Pengajuan ditolak');
  }
  async function reprint(t: 'kasir' | 'produksi') {
    const r = await printOrder(order, [t], { copyLabel: t === 'kasir' ? 'CETAK ULANG' : undefined });
    toast(r[0].ok ? (r[0].mode === 'relay' ? 'Dikirim ke stasiun cetak' : 'Dikirim ke printer') : `Gagal: ${r[0].error}`, r[0].ok ? 'ok' : 'err');
  }
  const assignedName = assignee ? florists.find((f) => f.id === assignee)?.name || order.florist : order.florist;
  const statusHint = assignee === null && needsFlorist(order) ? 'Perangkai belum ditunjuk: Antri → Dirangkai → Siap baru bisa dikonfirmasi setelah perangkai ditunjuk.'
    : `Antri → Dirangkai → Siap dikonfirmasi ${assignedName ? `oleh ${assignedName}` : 'perangkai yang ditunjuk'}. Pelunasan di status Siap langsung menyelesaikan pesanan; yang lunas sejak awal dikonfirmasi Admin saat diambil.`;
  // pilihan perangkai: akun aktif + nama lama yang masih tercatat di pesanan
  const options: Florist[] = order.florist && !florists.some((f) => (order.florist_id ? f.id === order.florist_id : f.name === order.florist))
    ? [...florists, { id: order.florist_id || undefined, name: order.florist }] : florists;
  const isOn = (f: Florist) => (order.florist_id ? f.id === order.florist_id : !!order.florist && (f.name === order.florist || matchFlorist(order.florist, [f]) === f));

  return (
    <Modal title={`Pesanan ${order.no}`} onClose={onClose} wide>
      <div className="detail">
        <div className="stack">
          <div className="kv"><span>Dibuat</span><b>{fmtDateTime(order.created_at)} · {order.cashier_name}</b></div>
          <div className="kv"><span>Pelanggan</span><b>{order.customer_name || 'Umum'} {order.customer_phone}</b></div>
          <div className="kv"><span>Pengambilan</span><b>{order.fulfillment === 'sekarang' ? 'Ready' : `${order.fulfillment === 'antar' ? 'Diantar' : 'Diambil'} ${fmtDateTime(order.due_at)}`}</b></div>
          {order.fulfillment === 'antar' && <div className="kv"><span>Penerima</span><b>{order.recipient_name} {order.recipient_phone} · {order.delivery_address}</b></div>}
          {canEdit && order.delivery?.km ? <div className="kv"><span>Jarak antar</span><b>{(Math.ceil(order.delivery.km * 10) / 10).toLocaleString('id-ID')} km · ongkir {rp(order.extra_fee)}</b></div> : null}
          {order.card_message && <div className="kv"><span>Kartu ucapan</span><b>“{order.card_message}”</b></div>}
          {isiPapan(order.papan) && <div className="kv"><span>Ucapan papan</span><b>{ringkasPapan(order.papan!)}</b></div>}
          {order.notes && <div className="kv"><span>Catatan</span><b>{order.notes}</b></div>}
          {order.text_edited_at && <div className="muted small" data-testid="detail-diubah">Kartu/catatan diubah {fmtShort(order.text_edited_at)} oleh {order.text_edited_name || '-'}</div>}
          {canEditText(s.user, order) && <button className="btn small" onClick={() => setTextOpen(true)} data-testid="detail-edit-teks">Edit kartu &amp; catatan</button>}
          <div className="kv"><span>Produksi</span><b>{prodBadge(order.production_status)}</b></div>
          {order.void && <div className="note warn">Dibatalkan: {order.void_reason}</div>}
          <div className="items">
            {order.items.map((it, i) => (
              <div key={i} className="row"><span>{it.qty}× {it.name}{it.note ? <i className="muted"> · {it.note}</i> : null}</span>{canEdit && <span>{rp(it.qty * it.price - it.discount)}</span>}</div>
            ))}
            {canEdit && order.order_discount > 0 && <div className="row"><span>Diskon</span><span>−{rp(order.order_discount)}</span></div>}
            {canEdit && order.extra_fee > 0 && <div className="row"><span>Ongkir/biaya</span><span>{rp(order.extra_fee)}</span></div>}
            {canEdit && <div className="row total"><span>Total</span><span>{rp(order.total)}</span></div>}
          </div>
        </div>
        <div className="stack">
          {canEdit && (
            <>
              <h3>Pembayaran</h3>
              {pays.map((p) => <div key={p.id} className="row"><span>{PAY_KIND[p.kind]} · {p.method} · {fmtShort(p.created_at)}</span><b>{rp(p.amount)}</b></div>)}
              <div className="row"><span>Sisa tagihan</span><b className={due ? 'red' : 'ok'} data-testid="sisa-detail">{due ? rp(due) : 'Lunas'}</b></div>
              {due > 0 && !order.void && <button className="btn primary" onClick={() => setPayOpen(true)} data-testid="detail-bayar-pelunasan">Bayar pelunasan · {rp(due)}</button>}
            </>
          )}
          {order.fulfillment !== 'sekarang' && (
            <>
              <h3>Perangkai</h3>
              {assignee === null && needsFlorist(order) && <div className="note warn small" data-testid="detail-belum-ditunjuk">Perangkai belum ditunjuk.</div>}
              <div className="chips small" data-testid="detail-florists">
                {options.map((f) => (
                  <button key={f.id || f.name} disabled={!canEdit || order.void} className={isOn(f) ? 'on' : ''} onClick={() => assignFlorist(order, isOn(f) ? null : f)}>{f.name}</button>
                ))}
              </div>
            </>
          )}
          <h3>Status produksi</h3>
          <div className="chips" data-testid="status-chips">
            {(['antri', 'dirangkai', 'siap', 'selesai'] as ProductionStatus[]).map((st) => (
              <button key={st} disabled={!canSetStatus(s.user, order, st, due, assignee)} className={order.production_status === st ? 'on' : ''} onClick={() => setProductionStatus(order, st)}>{PROD_LABEL[st]}</button>
            ))}
          </div>
          <p className="muted small">{statusHint}{roles.some((r) => r !== 'perangkai') && due > 0 && order.production_status === 'siap' ? ' Pesanan belum lunas: bayar pelunasan dulu.' : ''}</p>
          <h3>Cetak</h3>
          <div className="chips">
            {canEdit && <button onClick={() => reprint('kasir')}>Struk</button>}
            <button onClick={() => reprint('produksi')}>Tiket produksi</button>
          </div>
          {pending && !order.void && (
            <div className="note warn" data-testid="cancel-pending">
              <b>Pengajuan {denda ? 'pemutihan denda' : 'pembatalan'} oleh {cr!.by_name}</b> ({fmtShort(cr!.at)}): “{cr!.reason}”
              {owner ? (
                <div className="btns" style={{ marginTop: 8 }}>
                  <button className="btn small" onClick={() => decide(false)}>Tolak</button>
                  <button className="btn small danger" onClick={() => decide(true)} data-testid="setujui-batal-detail">{denda ? 'Setujui pemutihan' : <>Setujui &amp; batalkan</>}</button>
                </div>
              ) : <div className="btns" style={{ marginTop: 8 }}><span className="muted">Menunggu persetujuan owner.</span>{canEdit && <button className="btn small ghost" onClick={() => withdrawCancel(order)}>Tarik pengajuan</button>}</div>}
            </div>
          )}
          {cr?.status === 'rejected' && !order.void && <div className="note small">Pengajuan {denda ? 'pemutihan denda' : 'pembatalan'} ditolak {cr.decided_by_name}{cr.decision_note ? `: ${cr.decision_note}` : ''}.</div>}
          {denda && putih && !order.void && !pending && <button className="btn danger" onClick={() => setCancelMode(putih === 'putih' ? 'void' : 'request')} data-testid="detail-putihkan">{putih === 'putih' ? 'Putihkan denda' : 'Ajukan pemutihan denda'}</button>}
          {canEdit && !denda && !order.void && !pending && paymentsQ && (
            owner || !lunas
              ? <button className="btn danger" onClick={() => setCancelMode('void')} data-testid="btn-batal">Batalkan transaksi</button>
              : <button className="btn danger" onClick={() => setCancelMode('request')} data-testid="btn-ajukan-batal">Ajukan pembatalan ke owner</button>
          )}
          {canEdit && !denda && !owner && lunas && !order.void && !pending && <p className="muted small">Pesanan sudah lunas: pembatalan butuh persetujuan owner.</p>}
        </div>
      </div>
      {cancelMode && <CancelModal mode={cancelMode} order={order} onClose={() => setCancelMode(null)} />}
      {payOpen && <PelunasanModal order={order} onClose={() => setPayOpen(false)} />}
      {textOpen && <TextEditModal order={order} onClose={() => setTextOpen(false)} />}
    </Modal>
  );
}

/**
 * v1.11: edit kartu ucapan & catatan rangkaian dari Produksi (owner, kasir, semua perangkai; dikunci setelah selesai/batal
 * kecuali owner). Tiket yang sudah tercetak masih berisi teks lama, jadi setelah simpan ditawarkan cetak ulang tiket.
 */
export function TextEditModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const [card, setCard] = useState(order.card_message || '');
  const [notes, setNotes] = useState(order.notes || '');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = card.trim() !== (order.card_message || '').trim() || notes.trim() !== (order.notes || '').trim();
  async function simpan() {
    setBusy(true);
    try { await editOrderText(order, card, notes); setSaved(true); toast('Kartu & catatan disimpan'); } finally { setBusy(false); }
  }
  async function cetakUlang() {
    const fresh = (await db.orders.get(order.id)) || order;
    const r = await printOrder(fresh, ['produksi'], { copyLabel: 'REVISI' });
    toast(r[0].ok ? (r[0].mode === 'relay' ? 'Tiket revisi dikirim ke stasiun cetak' : 'Tiket revisi dicetak') : `Gagal: ${r[0].error}`, r[0].ok ? 'ok' : 'err');
    onClose();
  }
  return (
    <Modal title={`Kartu & catatan · ${order.no}`} onClose={onClose}
      footer={saved
        ? <><button className="btn" onClick={onClose}>Tutup</button><button className="btn primary grow" onClick={cetakUlang} data-testid="cetak-ulang-tiket">Cetak ulang tiket produksi</button></>
        : <><button className="btn" onClick={onClose}>Batal</button><button className="btn primary grow" disabled={!changed || busy} onClick={simpan} data-testid="simpan-teks">Simpan</button></>}>
      <div className="stack" data-testid="edit-teks-modal">
        {saved
          ? <p>Tersimpan. Tiket produksi yang sudah tercetak masih berisi teks lama; cetak ulang tiket bertanda <b>REVISI</b> agar perangkai memakai teks terbaru.</p>
          : <>
            <Field label="Kartu ucapan" hint={`${card.length}/500`}><textarea rows={4} maxLength={500} value={card} onChange={(e) => setCard(e.target.value)} data-testid="teks-kartu" /></Field>
            <Field label="Catatan rangkaian" hint={`${notes.length}/500`}><textarea rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="teks-catatan" /></Field>
          </>}
      </div>
    </Modal>
  );
}

/** Tunjuk perangkai dari papan Produksi (Admin/owner). Hanya perangkai yang ditunjuk yang bisa memulai rangkai. */
export function AssignFloristModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const florists = useFlorists();
  const cur = assigneeOf(order, florists);
  async function pick(f: Florist) {
    await assignFlorist(order, f);
    toast(`${f.name} ditunjuk merangkai #${order.no.split('-').pop()}. Hanya ${f.name} yang bisa menekan Mulai rangkai.`);
    onClose();
  }
  return (
    <Modal title={`Tunjuk perangkai #${order.no.split('-').pop()}`} onClose={onClose}>
      <div className="stack" data-testid="tunjuk-modal">
        <p className="muted small">{order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} · {order.fulfillment === 'antar' ? 'antar' : 'ambil'} {fmtShort(order.due_at)}</p>
        <div className="chips" data-testid="tunjuk-pilihan">
          {florists.map((f) => <button key={f.id || f.name} className={cur && f.id === cur ? 'on' : ''} onClick={() => pick(f)}>{f.name}</button>)}
        </div>
        {!florists.some((f) => f.id) && <p className="muted small">Belum ada akun berperan Perangkai. Buat di Pengaturan › Staff agar penunjukan terkunci ke akun perangkai.</p>}
      </div>
    </Modal>
  );
}

/**
 * v1.12: pengembalian sewa papan akrilik. Denda (bunga hilang, tripod, papan rusak/hilang, terlambat per 24 jam)
 * dibuat sebagai transaksi tersendiri yang merujuk pesanan sewa, sehingga total pesanan asal tidak berubah.
 * v1.32: denda bisa langsung diputihkan (owner) atau diajukan ke owner (kasir); papan tetap tercatat kembali saat itu juga.
 */
export function RentalReturnModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const r = order.rental!;
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const methods = storeCfg(settings).methods;
  const [flowers, setFlowers] = useState(0);
  const [tripod, setTripod] = useState(false);
  const [board, setBoard] = useState(false);
  const [idBack, setIdBack] = useState(true);
  const [method, setMethod] = useState('Tunai');
  const me = useSession().user, cfg = useProdCfg(), d = cfg.denda;
  const putih = wewenangDenda(me, cfg);
  const [cara, setCara] = useState<'bayar' | 'nanti' | 'putih'>('bayar');
  const [alasan, setAlasan] = useState('');
  const payNow = cara === 'bayar', langsung = putih === 'putih';
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const lateMs = Math.max(0, now - new Date(r.due_back).getTime());
  const perDay = sewaPerHari(order);
  const fines = rentalFines({ flowersLost: flowers, tripodLost: tripod, boardLost: board, lateMs, perDay }, d);
  const diputihkan = cara === 'putih' && !!putih && fines.total > 0;
  async function submit() {
    setBusy(true);
    try {
      let fineId: string | null = null;
      if (fines.total > 0) {
        const fine = await checkout({
          items: fines.lines.map((l) => ({ name: `Denda sewa: ${l.label}`, qty: 1, price: l.amount, cost: 0, discount: 0, type: 'jasa' })),
          outletId: order.outlet_id, orderDiscount: 0, extraFee: 0,
          customer: { id: order.customer_id || null, name: order.customer_name || r.id_name, phone: order.customer_phone || '' },
          fulfillment: 'sekarang', dueAt: null, recipientName: '', recipientPhone: '', deliveryAddress: '', cardMessage: '', notes: `Denda sewa ${order.no}`,
          payMethod: method, payAmount: payNow ? fines.total : 0, cashReceived: payNow ? fines.total : 0, refOrderId: order.id,
          ...(diputihkan ? { pemutihan: { alasan, langsung } } : {}),
        });
        fineId = fine.id;
        if (!diputihkan) await printOrder(fine, ['kasir']);
      }
      await markRentalReturned(order, { idReturned: idBack, fineTotal: diputihkan && langsung ? 0 : fines.total, fineOrderId: fineId, note: fines.lines.map((l) => l.label).join('; ') });
      toast(!fines.total ? 'Pengembalian dicatat tanpa denda' : diputihkan ? `Pengembalian dicatat; denda ${rp(fines.total)} ${langsung ? 'diputihkan' : 'menunggu keputusan owner'}` : `Pengembalian dicatat; denda ${rp(fines.total)}`);
      onClose();
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  return (
    <Modal title={`Pengembalian sewa · ${order.no}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary grow" disabled={busy || (diputihkan && alasan.trim().length < 3)} onClick={submit} data-testid="simpan-kembali">{!fines.total ? 'Catat pengembalian' : diputihkan ? `Catat & ${langsung ? 'putihkan' : 'ajukan pemutihan'} ${rp(fines.total)}` : `Catat & tagih denda ${rp(fines.total)}`}</button></>}>
      <div className="stack" data-testid="kembali-modal">
        <div className="kv"><span>Penyewa</span><b>{order.customer_name || r.id_name} · jaminan {r.id_type} a.n. {r.id_name}</b></div>
        <div className="kv"><span>Batas kembali</span><b className={lateMs ? 'red' : ''}>{fmtDateTime(r.due_back)}{lateMs ? ` (terlambat ${fines.periods} × 24 jam)` : ''}</b></div>
        <Field label="Bunga hilang (kuntum)" hint={`${num(d.bunga)} per kuntum`}><input type="number" min={0} value={flowers} disabled={board} onChange={(e) => setFlowers(Math.max(0, Number(e.target.value) || 0))} data-testid="bunga-hilang" /></Field>
        <label className="check"><input type="checkbox" checked={tripod} onChange={(e) => setTripod(e.target.checked)} data-testid="tripod-hilang" /> Tripod hilang ({num(d.tripod)})</label>
        <label className="check"><input type="checkbox" checked={board} onChange={(e) => setBoard(e.target.checked)} data-testid="papan-hilang" /> Papan akrilik rusak/hilang beserta bunga ({num(d.papan)})</label>
        <label className="check"><input type="checkbox" checked={idBack} onChange={(e) => setIdBack(e.target.checked)} data-testid="ktp-kembali" /> Kartu identitas ({r.id_type}) dikembalikan ke penyewa</label>
        <div className="sum">
          {fines.lines.map((l, i) => <div key={i} className="row"><span>{l.label}</span><span>{num(l.amount)}</span></div>)}
          <div className="row total"><span>Total denda</span><b data-testid="total-denda">{rp(fines.total)}</b></div>
        </div>
        {fines.total > 0 && (
          <>
            <Field label="Penagihan denda" group>
              <div className="chips" data-testid="cara-denda">
                {([['bayar', 'Dibayar sekarang'], ['nanti', 'Bayar nanti'], ...(putih ? [['putih', langsung ? 'Putihkan denda' : 'Ajukan pemutihan']] : [])] as [typeof cara, string][]).map(([k, label]) =>
                  <button key={k} type="button" className={cara === k ? 'on' : ''} aria-pressed={cara === k} onClick={() => setCara(k)} data-testid={`denda-${k}`}>{label}</button>)}
              </div>
            </Field>
            {diputihkan && <>
              {!langsung && <p className="muted small">Papan tercatat kembali sekarang. Denda menjadi tagihan yang menunggu keputusan owner.</p>}
              <Alasan value={alasan} onChange={setAlasan} pilihan={REASONS_DENDA} />
            </>}
            {payNow && <div className="chips">{methods.map((m) => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m}</button>)}</div>}
          </>
        )}
      </div>
    </Modal>
  );
}
