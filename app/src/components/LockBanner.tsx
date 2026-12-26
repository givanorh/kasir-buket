// v1.24.2: basis data lokal tidak menjawab (kunci tertinggal di tab Kasir lain yang dihentikan sistem). Beri tahu dan sediakan jalan keluar,
// jangan biarkan layar kosong tanpa penjelasan. Kejadian dicatat ke log server.
import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import { reportError } from '../lib/errlog';
import { asleep, otherTabs } from '../lib/tab';

const STUCK_MS = 8000;

export function LockBanner() {
  const [stuck, setStuck] = useState(false);
  const [lain, setLain] = useState<number | null>(null);
  useEffect(() => {
    let alive = true, busy = false, timer = 0;
    const arm = () => {
      const t0 = Date.now();
      timer = window.setTimeout(async () => {
        // pewaktu yang ikut tertidur bersama tab bukan tanda macet: ukur ulang
        if (asleep() || Date.now() - t0 > STUCK_MS + 2000) return arm();
        const n = await otherTabs();
        if (!alive || !busy) return;
        setLain(n); setStuck(true);
        reportError(new Error(`Basis data lokal tidak menjawab ${STUCK_MS / 1000} dtk, tab Kasir lain: ${n ?? 'tidak diketahui'}`));
      }, STUCK_MS);
    };
    const check = async () => {
      if (busy || asleep()) return;
      busy = true; arm();
      try { await db.transaction('r', [db.products, db.orders, db.meta], () => db.products.limit(1).primaryKeys()); } catch { /* ditangani halaman */ }
      clearTimeout(timer); busy = false;
      if (alive) setStuck(false);
    };
    check();
    const iv = setInterval(check, 10000);
    document.addEventListener('visibilitychange', check);
    return () => { alive = false; clearTimeout(timer); clearInterval(iv); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (!stuck) return null;
  return (
    <div className="note warn" role="alert" data-testid="lock-banner" style={{ marginBottom: 12 }}>
      {lain ? `Data tertahan oleh ${lain} tab Kasir lain di browser ini. Tutup tab itu dari daftar tab, cukup sisakan satu.`
        : <>Penyimpanan di perangkat ini tidak menjawab. <a href="./" onClick={(e) => { e.preventDefault(); location.reload(); }}>Muat ulang</a></>}
    </div>
  );
}
