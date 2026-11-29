// Mode Stasiun cetak (v1.11): layar khusus untuk HP/tablet di ruang perangkai yang tersambung ke printer produksi.
// Satu stasiun melayani semua cabang. Layar dibuat tetap menyala (Android: FLAG_KEEP_SCREEN_ON lewat plugin native;
// browser: Screen Wake Lock bila didukung) karena Android menghentikan aplikasi saat layar mati.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { isNative } from '../lib/session';
import { getDeviceConfig, type DeviceConfig } from '../lib/store';
import { retryJob, sendToPrinter, ThermalPrinter } from '../lib/print';
import { buildTest } from '../lib/print/receipts';
import { fmtShort, fmtTime } from '../lib/format';
import { Badge, Empty, toast } from '../components/ui';
import { Icon } from '../components/icons';

const MODE_LABEL: Record<string, string> = { bluetooth: 'Bluetooth', lan: 'WiFi/LAN', system: 'Dialog cetak sistem', relay: 'Kirim ke stasiun', none: 'Tidak mencetak' };

export default function Stasiun() {
  const [cfg, setCfg] = useState<DeviceConfig | null>(null);
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    const load = () => getDeviceConfig().then(setCfg);
    load();
    window.addEventListener('device-config', load);
    return () => window.removeEventListener('device-config', load);
  }, []);
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    (async () => {
      try {
        if (isNative()) { await ThermalPrinter.keepAwake({ on: true }); setAwake(true); }
        else if ('wakeLock' in navigator) { lock = await (navigator as any).wakeLock.request('screen'); setAwake(true); }
      } catch { setAwake(false); }
    })();
    return () => {
      if (isNative()) ThermalPrinter.keepAwake({ on: false }).catch(() => {});
      lock?.release().catch(() => {});
    };
  }, []);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const jobs = useLiveQuery(() => db.print_jobs.where('created_at').above(since).toArray(), [since]) || [];
  const orders = useLiveQuery(() => db.orders.where('id').anyOf(jobs.map((j) => j.order_id)).toArray(), [jobs.length]) || [];
  const outlets = useLiveQuery(() => db.outlets.toArray(), []) || [];
  const settings = useLiveQuery(() => db.settings.get('toko'));
  if (!cfg) return null;
  const targets = cfg.stationTargets.filter((t) => cfg.printers[t].mode !== 'relay' && cfg.printers[t].mode !== 'none');
  const mine = jobs.filter((j) => targets.includes(j.target));
  const waiting = mine.filter((j) => j.status === 'pending' || j.status === 'printing');
  const errors = mine.filter((j) => j.status === 'error');
  const done = mine.filter((j) => j.status === 'done').sort((a, b) => (b.printed_at || '').localeCompare(a.printed_at || '')).slice(0, 15);
  const no = (id: string) => orders.find((o) => o.id === id);
  const outletName = (id?: string) => outlets.find((o) => o.id === id)?.name || '';

  if (!targets.length) {
    return (
      <div className="page stack" data-testid="stasiun-mati">
        <div className="note warn">
          Perangkat ini belum menjadi stasiun cetak. Buka <a href="#/pengaturan">Pengaturan › Printer</a>, atur <b>Printer produksi</b> ke Bluetooth
          (printer sudah dipasangkan di pengaturan Bluetooth Android), lalu centang <b>Stasiun cetak</b>.
        </div>
      </div>
    );
  }
  return (
    <div className="page stack stasiun" data-testid="stasiun">
      <div className="station-hero">
        <Icon name="print" size={28} />
        <div className="grow">
          <b>Stasiun cetak aktif · semua cabang</b>
          <div className="muted small">
            {targets.map((t) => `${t === 'kasir' ? 'Struk' : 'Tiket produksi'}: ${MODE_LABEL[cfg.printers[t].mode]}${cfg.printers[t].name ? ` (${cfg.printers[t].name})` : ''}`).join(' · ')}
          </div>
          <div className="muted small">{awake ? 'Layar dijaga tetap menyala selama halaman ini terbuka.' : 'Biarkan halaman ini terbuka dan layar menyala; Android menghentikan aplikasi saat layar mati.'}</div>
        </div>
        <button className="btn" onClick={async () => {
          try { for (const t of targets) await sendToPrinter(t, cfg.printers[t], buildTest(t, cfg.printers[t].width, settings)); toast('Tes dikirim'); } catch (e) { toast((e as Error).message, 'err'); }
        }}>Tes cetak</button>
      </div>
      <div className="cols3">
        <div className="stat"><span>Antre</span><b data-testid="stasiun-antre">{waiting.length}</b></div>
        <div className="stat"><span>Gagal</span><b className={errors.length ? 'red' : ''}>{errors.length}</b></div>
        <div className="stat"><span>Tercetak 24 jam</span><b>{mine.filter((j) => j.status === 'done').length}</b></div>
      </div>
      {errors.length > 0 && (
        <div className="stack">
          <h3 className="section-h">Gagal cetak (dicoba ulang otomatis maks. 3 kali)</h3>
          {errors.map((j) => (
            <div key={j.id} className="row note warn">
              <span><b>#{no(j.order_id)?.no.split('-').pop() || '?'}</b> {outletName(no(j.order_id)?.outlet_id)} · {j.error}</span>
              <button className="btn small" onClick={() => retryJob(j)}>Ulangi</button>
            </div>
          ))}
        </div>
      )}
      <h3 className="section-h">Antrean</h3>
      {waiting.length ? waiting.map((j) => (
        <div key={j.id} className="row"><span><b>#{no(j.order_id)?.no.split('-').pop() || '?'}</b> {outletName(no(j.order_id)?.outlet_id)} · masuk {fmtTime(j.created_at)}</span><Badge tone="amber">{j.status === 'printing' ? 'Mencetak' : 'Menunggu'}</Badge></div>
      )) : <Empty>Tidak ada antrean.</Empty>}
      <h3 className="section-h">Terakhir tercetak</h3>
      {done.length ? done.map((j) => (
        <div key={j.id} className="row"><span><b>#{no(j.order_id)?.no.split('-').pop() || '?'}</b> {outletName(no(j.order_id)?.outlet_id)}{j.copy_label ? ` · ${j.copy_label}` : ''}</span><span className="muted">{fmtShort(j.printed_at)}</span></div>
      )) : <Empty>Belum ada.</Empty>}
    </div>
  );
}
