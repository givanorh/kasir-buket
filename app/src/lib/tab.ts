// v1.24.2: tab yang tidak terlihat tidak boleh menyentuh basis data lokal.
// Semua tab Kasir di satu browser memakai IndexedDB yang sama. Android menghentikan proses tab latar kapan saja; bila itu
// terjadi di tengah transaksi, kuncinya tertinggal dan tab yang sedang dipakai macet ("Menyinkron…", katalog kosong).
// Jadi selama tersembunyi: query langsung ditunda, SSE ditutup, dan sinkron hanya menghabiskan antrean kirim.
import { isNative } from './session';

let station = false;
/** Stasiun cetak di browser harus tetap bekerja walau tabnya tertutup jendela lain. */
export const setStationMode = (on: boolean) => { station = on; };

export const asleep = () => typeof document !== 'undefined' && document.visibilityState === 'hidden' && !station && !isNative();

let waking: Promise<void> | null = null;
/** Selesai saat tab terlihat lagi. */
export function awake(): Promise<void> {
  waking ??= new Promise((ok) => {
    const f = () => {
      if (asleep()) return;
      document.removeEventListener('visibilitychange', f);
      waking = null;
      ok();
    };
    document.addEventListener('visibilitychange', f);
  });
  return waking;
}

/** Jumlah tab Kasir lain di browser ini menurut service worker (null = tidak diketahui). */
export function otherTabs(): Promise<number | null> {
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null;
  if (!sw) return Promise.resolve(null);
  return new Promise((ok) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => ok(null), 3000);
    ch.port1.onmessage = (e) => { clearTimeout(t); ok(Number(e.data?.lain) || 0); };
    sw.postMessage({ type: 'tab-lain' }, [ch.port2]);
  });
}
