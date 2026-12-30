import { Activity, useEffect, useRef, useState, type ReactElement } from 'react';
import { useLiveQuery } from './lib/live';
import { LockBanner } from './components/LockBanner';
import { db, getMeta, setMeta } from './lib/db';
import { activeShift, saveMany } from './lib/store';
import { waSeeds } from './lib/settings';
import { api, loadSession, useSession } from './lib/session';
import { sync, useSyncStatus } from './lib/sync';
import { resetTicketCopies, startPrintStation, stopPrintStation } from './lib/print';
import { Toasts, useThumb } from './components/ui';
import { Icon } from './components/icons';
import { useTabletLayout } from './components/useTabletLayout';
import { UpdateBanner } from './components/UpdateBanner';
import { DueAlert, RentalAlert, usePendingCancels } from './components/Alerts';
import { useSewaIngat } from './lib/toko';
import { useLogout } from './components/Logout';
import Kalender from './pages/Kalender';
import Setup from './pages/Setup';
import Kasir from './pages/Kasir';
import Riwayat from './pages/Pesanan';
import Produksi from './pages/Produksi';
import Ucapan from './pages/Ucapan';
import Produk from './pages/Produk';
import Pelanggan from './pages/Pelanggan';
import Laporan from './pages/Laporan';
import ShiftPage from './pages/Shift';
import Pengaturan from './pages/Pengaturan';
import Stasiun from './pages/Stasiun';
import type { Role } from './lib/types';
import { ROLE_LABEL, rolesLabel } from './lib/labels';

export { ROLE_LABEL };

const PAGES: { key: string; label: string; roles: Role[]; el: () => ReactElement; hidden?: boolean }[] = [
  { key: 'kasir', label: 'Kasir', roles: ['owner', 'kasir'], el: () => <Kasir /> },
  { key: 'produksi', label: 'Produksi', roles: ['owner', 'kasir', 'perangkai'], el: () => <Produksi /> },
  { key: 'riwayat', label: 'Riwayat', roles: ['owner', 'kasir', 'perangkai'], el: () => <Riwayat /> },
  { key: 'ucapan', label: 'Print Ucapan', roles: ['owner', 'kasir', 'perangkai'], el: () => <Ucapan /> },
  { key: 'pelanggan', label: 'Pelanggan', roles: ['owner', 'kasir'], el: () => <Pelanggan /> },
  { key: 'produk', label: 'Produk', roles: ['owner'], el: () => <Produk /> },
  { key: 'shift', label: 'Shift', roles: ['owner', 'kasir'], el: () => <ShiftPage /> },
  { key: 'laporan', label: 'Laporan', roles: ['owner'], el: () => <Laporan /> },
  { key: 'kalender', label: 'Kalender', roles: ['owner'], el: () => <Kalender /> },
  { key: 'pengaturan', label: 'Pengaturan', roles: ['owner', 'kasir', 'perangkai'], el: () => <Pengaturan /> },
  // v1.11: layar khusus HP stasiun cetak di ruang perangkai (dibuka dari Produksi / Pengaturan › Printer)
  { key: 'stasiun', label: 'Mode Stasiun', roles: ['owner', 'kasir', 'perangkai'], el: () => <Stasiun />, hidden: true },
];

// tautan lama tetap berlaku: v1.6 Belanja bahan → Laporan › Perhitungan HPP; v1.7 Pesanan → Riwayat
function legacyHash() {
  if (/^#\/?belanja/.test(location.hash)) history.replaceState(null, '', '#/laporan?v=hpp&s=belanja');
  if (/^#\/?pesanan/.test(location.hash)) history.replaceState(null, '', location.hash.replace(/^#\/?pesanan/, '#/riwayat'));
}

function useHash() {
  legacyHash();
  const [h, setH] = useState(() => location.hash.replace(/^#\/?/, ''));
  useEffect(() => {
    const f = () => {
      legacyHash();
      setH(location.hash.replace(/^#\/?/, ''));
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
}

export default function App() {
  const s = useSession();
  const [ready, setReady] = useState(false);
  useEffect(() => { loadSession().then(() => setReady(true)); }, []);
  if (!ready) return <div className="splash">Memuat…</div>;
  return (
    <>
      {s.token && s.user ? <Shell key={[s.user.id, s.user.role, s.user.outlet_id, s.deviceId].join('/')} /> : <Setup />}
      <Toasts />
    </>
  );
}

function SyncBadge() {
  const st = useSyncStatus();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(t); }, []);
  let cls = 'ok', text = 'Tersinkron';
  if (!st.online) { cls = 'off'; text = st.pending ? `Offline · ${st.pending} menunggu` : 'Offline'; }
  else if (st.syncing || st.pending) { cls = 'busy'; text = st.pending ? `Menyinkron · ${st.pending}` : st.progress !== null ? `Menyinkron ${st.progress}%` : 'Menyinkron…'; }
  const ago = st.lastSync ? Math.round((Date.now() - st.lastSync) / 1000) : null;
  return (
    <button className={`sync ${cls}`} aria-label={text} title={st.error && cls !== 'ok' ? st.error : ago !== null ? `Sinkron terakhir ${ago} detik lalu` : 'Belum sinkron'} onClick={() => sync.run()} data-testid="sync-badge">
      <i /><span>{text}</span>
    </button>
  );
}

const initials = (n: string) => n.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function UserMenu() {
  const s = useSession();
  const outlet = useLiveQuery(() => db.outlets.get(s.user?.outlet_id || 'outlet-utama'), [s.user?.outlet_id]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', f);
    return () => document.removeEventListener('mousedown', f);
  }, [open]);
  const u = s.user;
  const [requestLogout, logoutModal] = useLogout();
  async function out() { setOpen(false); await requestLogout(); }
  if (!u) return null; // sesaat setelah keluar, sebelum halaman masuk tampil
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button aria-label={u.name} className="user-btn" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="user-menu">
        <span className="avatar">{initials(u.name)}</span>
        <span className="who-text"><span className="who-name">{u.name}</span><span className="who-sub">{rolesLabel(u)} · {outlet?.name || 'Toko'}</span></span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head"><b>{u.name}</b><div className="muted">@{u.username} · {rolesLabel(u)} · perangkat {s.device?.code}</div></div>
          <button role="menuitem" onClick={() => { setOpen(false); location.hash = '#/pengaturan'; }}><Icon name="pengaturan" />Pengaturan</button>
          <button role="menuitem" onClick={out}><Icon name="swap" />Ganti akun</button>
          <button role="menuitem" className="danger" onClick={out}><Icon name="logout" />Keluar</button>
        </div>
      )}
      {logoutModal}
    </div>
  );
}

function Shell() {
  const s = useSession();
  const hash = useHash();
  const role = s.user?.role || 'perangkai';
  const allowed = PAGES.filter((p) => p.roles.includes(role));
  const page = allowed.find((p) => p.key === hash.split('?')[0]) || allowed[0];
  const pendingCancels = usePendingCancels().length;
  const sewa = useSewaIngat(role !== 'perangkai');
  const sewaTagih = sewa.telat.length + sewa.hari.length;
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState(() => {
    try { return localStorage.getItem('kb-nav') === 'pinned'; } catch { return false; }
  });
  const togglePin = () => {
    try { localStorage.setItem('kb-nav', pin ? 'closed' : 'pinned'); } catch { /* penyimpanan perangkat dinonaktifkan */ }
    setPin(!pin);
    setOpen(false);
  };
  const trigger = useRef<HTMLButtonElement>(null);
  useTabletLayout();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [page.key]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const el = trigger.current;
    navRef.current?.querySelector<HTMLElement>('a.on')?.focus();
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('keydown', close); el?.focus({ preventScroll: true }); };
  }, [open]);
  // Simpan draf hanya selama akun dan shift yang sama. Activity juga menyembunyikan portal keranjang.
  const shiftId = useLiveQuery(async () => (await activeShift())?.id ?? 'none', []);
  const [visited, setVisited] = useState(false);
  const cashier = page.key === 'kasir';
  useEffect(() => { if (cashier) setVisited(true); }, [cashier]);
  const navRef = useRef<HTMLElement>(null);
  const pill = useThumb(navRef, 'a.on', [page.key, allowed.length, open, pin]);
  const store = useLiveQuery(() => db.settings.get('toko'));

  // v1.11: owner mengisi nomor WA bawaan cabang sekali setelah sinkron (tidak menimpa isian yang sudah ada)
  const outlets = useLiveQuery(() => db.outlets.toArray(), []);
  const st = useSyncStatus();
  useEffect(() => {
    if (role !== 'owner' || !outlets?.length || !st.lastSync || st.syncing || st.pending) return;
    (async () => {
      if (await getMeta<boolean>('wa_seeded', false)) return;
      await setMeta('wa_seeded', true);
      const seeds = waSeeds(outlets);
      if (seeds.length) await saveMany(seeds.map((x) => ({ c: 'outlets' as const, id: x.id, patch: { wa: x.wa } })));
    })();
  }, [role, outlets?.length, st.lastSync, st.syncing, st.pending]);

  useEffect(() => {
    sync.start();
    const restart = () => startPrintStation();
    restart();
    resetTicketCopies().then((info) => info && api('/api/client-log', { body: { level: 'info', message: `Pengaturan printer: ${info}`, version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '', page: location.hash }, timeout: 8000 })).catch(() => {});
    window.addEventListener('device-config', restart);
    return () => { window.removeEventListener('device-config', restart); stopPrintStation(); sync.stop(); };
  }, []);

  return (
    <div className={`shell${open ? ' nav-open' : ''}${pin ? ' nav-pinned' : ''}`}>
      {open && <div className="nav-shade" aria-hidden="true" onClick={() => setOpen(false)} />}
      <nav id="app-nav" aria-label="Menu utama" className={`side ${pill ? 'has-pill' : ''}`} ref={navRef}>
        <div className="nav-tools">
          <button className="btn ghost" onClick={togglePin} aria-pressed={pin}><Icon name="pin" />{pin ? 'Lepas sematan' : 'Sematkan'}</button>
          <button aria-label="Tutup menu" className="icon-btn" onClick={pin ? togglePin : () => setOpen(false)}><Icon name="close" /></button>
        </div>
        {pill && <span className="nav-pill" style={pill} aria-hidden="true" />}
        <div className="brand"><span className="brand-mark"><Icon name="flower" /></span><span>{store?.store_name || 'Kasir Buket'}</span></div>
        {allowed.filter((p) => !p.hidden).map((p) => (
          <a key={p.key} onClick={() => setOpen(false)} aria-current={p === page ? 'page' : undefined} href={`#/${p.key}`} className={p === page ? 'on' : ''}><Icon name={p.key} /><span>{p.label}</span>
            {p.key === 'produksi' && role === 'owner' && pendingCancels > 0 && <em className="navbadge" title="Pengajuan pembatalan atau pemutihan denda menunggu persetujuan">{pendingCancels}</em>}
            {p.key === 'kasir' && sewaTagih > 0 && <em className="navbadge" title="Papan akrilik terlambat atau harus kembali hari ini" data-testid="sewa-badge">{sewaTagih}</em>}</a>
        ))}
      </nav>
      <div className={`main ${['kasir', 'produksi', 'ucapan'].includes(page.key) ? 'wide' : ''}`}>
        <header className="top">
          <div className="title-row">
            <button ref={trigger} className="icon-btn nav-trigger" aria-label="Buka menu" aria-controls="app-nav" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="menu" /></button>
            <h1>{page.label}</h1>
          </div>
          <div className="top-r">
            <SyncBadge />
            <UserMenu />
          </div>
        </header>
        <div className="content">
          <LockBanner />
          <UpdateBanner />
          {page.key !== 'pengaturan' && <DueAlert />}
          {cashier && <RentalAlert s={sewa} />}
          {(cashier || visited) && shiftId !== undefined && (
            <Activity mode={cashier ? 'visible' : 'hidden'} key={shiftId}>
              <div className="view-enter"><Kasir /></div>
            </Activity>
          )}
          {!cashier && <div key={page.key} className="view-enter">{page.el()}</div>}
        </div>
      </div>
    </div>
  );
}
