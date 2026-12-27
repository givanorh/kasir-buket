// v1.24.4: tiket produksi yang belum tercetak, beserta sebab dan tindakannya. Dibuka dari tanda "tertunda" di Kasir.
import { useState } from 'react';
import { canBeStation, closeJob, printerHere, printJobHere } from '../lib/print';
import { fmtShort } from '../lib/format';
import { setDeviceConfig, type DeviceConfig } from '../lib/store';
import type { Order, PrintJob } from '../lib/types';
import { Empty, Modal, toast } from './ui';

export function StationPanel({ tickets, orders, dev, lastPrinted, onClose }: {
  tickets: PrintJob[]; orders: Map<string, Order>; dev: DeviceConfig; lastPrinted: string | null; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const here = printerHere(dev), offer = canBeStation(dev);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast(ok); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Tiket belum tercetak" onClose={onClose}
      footer={<>
        {tickets.length > 1 && <button className="btn" disabled={busy} data-testid="tiket-hapus-semua"
          onClick={() => run(async () => { for (const j of tickets) await closeJob(j); onClose(); }, 'Antrean dikosongkan')}>Hapus semua dari antrean</button>}
        <button className="btn ghost" onClick={onClose}>Tutup</button>
      </>}>
      <div className="stack" data-testid="tiket-tertunda">
        <div className="note warn">
          {offer ? <>Tiket ini dikirim dari perangkat lain. Perangkat ini tersambung ke printer perangkai, jadi bisa mencetaknya otomatis, termasuk tiket berikutnya.</>
            : lastPrinted ? <>Stasiun cetak terakhir mencetak {fmtShort(lastPrinted)}. Pastikan layarnya menyala dan aplikasinya terbuka, atau cetak dari sini.</>
              : <>Perangkat ini tidak tersambung ke printer perangkai, dan belum ada perangkat lain yang mencetakkan tiketnya. Agar otomatis: di tablet yang tersambung ke printer itu, buka Kasir, ketuk tanda tertunda, lalu <b>Jadikan stasiun cetak</b>.</>}
        </div>
        {offer && <button className="btn primary" disabled={busy} data-testid="jadikan-stasiun"
          onClick={() => run(async () => { await setDeviceConfig({ ...dev, stationTargets: [...dev.stationTargets, 'produksi'] }); onClose(); }, 'Stasiun cetak aktif. Tiket dari perangkat lain dicetak di sini')}>Jadikan stasiun cetak</button>}
        {tickets.length ? tickets.map((j) => {
          const o = orders.get(j.order_id);
          return (
            <div key={j.id} className="ticket-row" data-testid="tiket-baris">
              <div><b>{o ? `#${o.no.split('-').pop()}` : 'Transaksi belum tersinkron'}</b> {o?.customer_name || ''}
                <div className="muted small">{o?.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</div>
                <div className="muted small">Masuk {fmtShort(j.created_at)}{j.error ? ` · ${j.error}` : ''}</div></div>
              <div className="row-btns">
                {here && o && <button className="btn small primary" disabled={busy} onClick={() => run(() => printJobHere(j), 'Tiket dikirim ke printer')} data-testid="tiket-cetak">Cetak di sini</button>}
                <button className="btn small" disabled={busy} onClick={() => run(() => closeJob(j), 'Tiket dihapus dari antrean')} data-testid="tiket-hapus">Hapus dari antrean</button>
              </div>
            </div>
          );
        }) : <Empty>Semua tiket sudah ditangani.</Empty>}
      </div>
    </Modal>
  );
}
