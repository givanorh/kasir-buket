import { useEffect, useState } from 'react';
import { api, isNative } from '../lib/session';
import { ThermalPrinter } from '../lib/print';
import { decideOffer, snooze, snoozed, type UpdateInfo, type UpdateOffer } from '../lib/update';

const CURRENT = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
const CHECK_MS = 6 * 3600e3;

/** v1.18: pita "Versi baru tersedia" di atas setiap halaman. Diperiksa saat aplikasi dibuka, tiap 6 jam, dan saat kembali ke aplikasi. */
export function UpdateBanner() {
  const [offer, setOffer] = useState<UpdateOffer>(null);
  const [state, setState] = useState<{ busy?: boolean; pct?: number; msg?: string }>({});

  useEffect(() => {
    let last = 0;
    const check = async () => {
      if (Date.now() - last < 10 * 60e3) return; // paling sering 10 menit sekali
      last = Date.now();
      try {
        const info = await api<UpdateInfo>('/api/app-update', { timeout: 15000 });
        const o = decideOffer(info, CURRENT, isNative());
        setOffer(o && !snoozed(o.version) ? o : null);
      } catch { /* offline / GitHub tidak terjangkau: diam, coba lagi nanti */ }
    };
    check();
    const t = setInterval(check, CHECK_MS);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, []);

  useEffect(() => {
    if (!isNative()) return;
    let h: { remove: () => void } | undefined;
    ThermalPrinter.addListener('updateProgress', (e: { pct: number }) => setState((s) => ({ ...s, pct: e.pct }))).then((x) => (h = x)).catch(() => {});
    return () => h?.remove();
  }, []);

  if (!offer) return null;
  const mb = offer.kind === 'apk' && offer.size ? ` · ${(offer.size / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB` : '';

  async function perbarui() {
    if (!offer) return;
    if (offer.kind === 'web') { location.reload(); return; }
    setState({ busy: true, pct: 0 });
    try {
      await ThermalPrinter.installApk({ url: offer.apkUrl, version: offer.version });
      setState({ msg: 'Layar Pasang Android terbuka. Tekan Pasang (Install); data tidak terhapus.' });
    } catch (e) {
      const m = (e as Error).message || '';
      setState({ msg: /NEED_PERMISSION|izinkan/i.test(m) ? 'Izinkan "Instal aplikasi tidak dikenal" untuk Kasir Buket di layar pengaturan yang terbuka, lalu kembali dan tekan Perbarui lagi.' : `Gagal: ${m}` });
    }
  }

  return (
    <div className="note warn update-banner" role="status" data-testid="update-banner">
      <b>Versi {offer.version} tersedia</b> <span className="muted">(terpasang {CURRENT}{mb})</span>
      {state.msg && <div className="small" data-testid="update-msg">{state.msg}</div>}
      <div className="row-btns">
        <button className="btn small primary" onClick={perbarui} disabled={state.busy} data-testid="update-go">
          {state.busy ? `Mengunduh${state.pct ? ` ${state.pct}%` : ''}…` : offer.kind === 'apk' ? 'Perbarui sekarang' : 'Muat ulang'}
        </button>
        {!state.busy && <button className="btn small ghost" onClick={() => { snooze(offer.version); setOffer(null); }} data-testid="update-later">Nanti</button>}
      </div>
    </div>
  );
}
