import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { adaSakelar, currentList, diKatalog, isPembeda, isSellable, unitLabel, unitOf, type CatalogProduct } from '../lib/catalog';
import { db } from '../lib/db';
import { num, parseRp, rp } from '../lib/format';
import { aktifkan, anakBaru, bolehPindah, bukaUlang, geser, hapus, katalogkan, kebalikan, masihSama, pindah, rantai, setelah, susun, tambah, ubahJumlah, ubahNama, type Data, type Hasil, type Simpul, type Tulis } from '../lib/pohon';
import { saveMany } from '../lib/store';
import type { Category, Product } from '../lib/types';
import { Icon } from './icons';
import { Empty, Modal, Sakelar, toast } from './ui';

// bertahan selama aplikasi terbuka, juga saat berpindah menu
let terbuka = new Set<string>();
let jejak: { label: string; tulis: Tulis[]; balik: Tulis[] }[] = [];
const MAKS_DAUN = 100;

/** Isian di baris: diketik di tempat, tersimpan saat Enter atau berpindah; Escape membatalkan. `simpan` mengembalikan false bila ditolak. */
function Sel({ nilai, simpan, kol, label, angka, uang, fokus, selesai, testid }: {
  nilai: string | number; simpan: (v: string) => boolean; kol: string; label: string; angka?: boolean; uang?: boolean; fokus?: boolean; selesai?: () => void; testid?: string;
}) {
  const teks = uang ? (nilai ? num(nilai as number) : '') : String(nilai || '');
  const [t, setT] = useState(teks);
  const batal = useRef(false);
  useEffect(() => setT(teks), [teks]);
  function tekan(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { e.stopPropagation(); batal.current = true; e.currentTarget.blur(); }
    if (e.key !== 'Enter') return;
    const semua = [...(e.currentTarget.closest('.ph')?.querySelectorAll<HTMLInputElement>(`input[data-kol="${kol}"]`) || [])];
    const lanjut = semua[semua.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)];
    if (lanjut && !selesai) lanjut.focus(); else e.currentTarget.blur();
  }
  return <input className={`ph-sel ${uang ? 'uang' : angka ? 'angka' : ''}`} value={t} data-kol={kol} aria-label={label} data-testid={testid} autoFocus={fokus}
    inputMode={uang || angka ? 'numeric' : undefined} placeholder={uang ? '0' : undefined} onChange={(e) => setT(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={tekan}
    onBlur={() => { const sama = uang ? parseRp(t) === nilai : t.trim() === teks; if (batal.current || sama || !simpan(t)) setT(teks); batal.current = false; selesai?.(); }} />;
}

/** Baris tambah: ukuran (jumlah, harga, modal) atau varian/bahan baru beserta ukuran pertamanya. */
function BarisTambah({ n, mode, dalam, simpan, tutup }: { n: Simpul; mode: 'ukuran' | 'cabang'; dalam: number; simpan: (x: Parameters<typeof tambah>[2]) => boolean; tutup: () => void }) {
  const contoh = n.semua[0].catalog!;
  const awal = { nama: '', jumlah: '', satuan: mode === 'ukuran' ? unitOf(n.daun[0]?.catalog || contoh) : 'kuntum' as 'kuntum' | 'lembar', harga: '', modal: '' };
  const [x, setX] = useState(awal);
  const wadah = useRef<HTMLFormElement>(null);
  const bahan = anakBaru(n) === 'bahan';
  const isi = mode === 'cabang' && !x.nama.trim() ? '' : x.harga;
  useEffect(() => { wadah.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return <form ref={wadah} className="ph-row tambah" style={{ '--d': dalam } as CSSProperties} data-testid="ph-tambah" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), tutup())}
    onSubmit={(e) => {
      e.preventDefault();
      if (!simpan({ nama: x.nama, jumlah: Number(x.jumlah) || 0, satuan: x.satuan, harga: parseRp(x.harga), modal: parseRp(x.modal) })) return;
      setX({ ...awal, satuan: x.satuan });
      wadah.current?.querySelector('input')?.focus();
    }}>
    <span className="ph-nama">
      {mode === 'cabang' && <input className="ph-sel" autoFocus value={x.nama} onChange={(e) => setX({ ...x, nama: e.target.value })} aria-label={bahan ? 'Nama bahan' : 'Nama varian'} placeholder={bahan ? 'Bahan, mis. Jute > Mawar' : 'Nama varian, mis. Mawar'} />}
      <input className="ph-sel angka" autoFocus={mode === 'ukuran'} inputMode="numeric" value={x.jumlah} onChange={(e) => setX({ ...x, jumlah: e.target.value.replace(/\D/g, '') })} aria-label="Jumlah" placeholder="Jumlah" />
      {mode === 'ukuran' ? <span className="muted">{x.satuan}</span> : <select value={x.satuan} onChange={(e) => setX({ ...x, satuan: e.target.value as 'kuntum' })} aria-label="Satuan"><option value="kuntum">kuntum</option><option value="lembar">lembar uang</option></select>}
    </span>
    <input className="ph-sel uang" inputMode="numeric" value={x.harga} onChange={(e) => setX({ ...x, harga: e.target.value })} aria-label="Harga dasar" placeholder="Harga" />
    <input className="ph-sel uang" inputMode="numeric" value={x.modal} onChange={(e) => setX({ ...x, modal: e.target.value })} aria-label="Modal" placeholder="Modal" />
    <span className="ph-aksi"><button className="btn small primary" disabled={!isi}>Simpan</button><button type="button" className="icon-btn" onClick={tutup} aria-label="Batal menambah"><Icon name="close" size={18} /></button></span>
  </form>;
}

function PindahModal({ apa, induk, data, onPilih, onClose }: { apa: Simpul | Product; induk?: Simpul; data: Data; onPilih: (ke: Simpul) => void; onClose: () => void }) {
  const [ke, setKe] = useState<Simpul>();
  const cabang = 'jalur' in apa ? apa : null, banyak = cabang ? cabang.semua.length : 1;
  const pohon = useMemo(() => susun(data, new Set(data.products.map((p) => p.id))), [data]);
  const sini = useRef<HTMLButtonElement>(null);
  useEffect(() => sini.current?.scrollIntoView({ block: 'center' }), []);
  const bisa = (n: Simpul): boolean => bolehPindah(apa, induk, n) || n.anak.some(bisa);
  const h = ke && pindah(data, apa, ke);
  const baris = (n: Simpul, d: number): ReactNode => bisa(n) && <div key={n.key}>
    <button type="button" ref={induk?.key === n.key ? sini : undefined} className={`ph-tuju ${ke?.key === n.key ? 'on' : ''}`} style={{ '--d': d } as CSSProperties} disabled={!bolehPindah(apa, induk, n)} aria-pressed={ke?.key === n.key} onClick={() => setKe(n)} data-testid="ph-tujuan">
      {n.label}{induk?.key === n.key && <span className="muted small"> · di sini sekarang</span>}
    </button>
    {n.anak.map((a) => baris(a, d + 1))}
  </div>;
  const nama = cabang ? cabang.label : 'catalog' in apa && apa.catalog ? unitLabel(apa.catalog) || apa.name : (apa as Product).name;
  return <Modal title={`Pindahkan ${nama}`} onClose={onClose} footer={<button className="btn primary grow" disabled={!h || !!h.galat} onClick={() => ke && onPilih(ke)} data-testid="ph-pindah-ok">Pindahkan{cabang ? ` ${banyak} ukuran` : ''}</button>}>
    <div className="stack">
      {!pohon.some(bisa) && <Empty>Belum ada tempat lain yang cocok.</Empty>}
      <div className="ph-pilih">{pohon.map((n) => baris(n, 0))}</div>
      {h?.galat ? <div className="note warn small">{h.galat}</div> : <p className="muted small">Harga, modal, foto, add-on, dan riwayat transaksi tidak berubah.</p>}
    </div>
  </Modal>;
}

/** v1.30: halaman Produk › Hierarki. Semua baris bisa diubah di tempat; setiap langkah langsung tersimpan dan bisa diurungkan. */
export function PohonProduk({ products, categories, thumbs, list, cari, onRinci, onStok, onBaru }: {
  products: Product[]; categories: Category[]; thumbs?: Record<string, string>; list: Product[]; cari: string; onRinci: (p: Product) => void; onStok: (p: Product) => void; onBaru: (kategori?: string) => void;
}) {
  const data = useMemo<Data>(() => ({ products: products.filter((p) => !p.deleted), categories, thumbs }), [products, categories, thumbs]);
  const pohon = useMemo(() => susun(data, new Set(list.map((p) => p.id))), [data, list]);
  const berlaku = useMemo(() => currentList(data.products as CatalogProduct[]), [data]);
  const [, segarkan] = useState(0);
  const [tutup, setTutup] = useState(new Set<string>()); // saat mencari, hasil terbuka sendiri; yang ditutup manual tercatat di sini
  const [nama, setNama] = useState('');
  const [menu, setMenu] = useState<{ n?: Simpul; p?: Product; induk?: Simpul; saudara: Simpul[]; i: number }>();
  const [pindahan, setPindahan] = useState<{ apa: Simpul | Product; induk?: Simpul }>();
  const [baru, setBaru] = useState<{ key: string; mode: 'ukuran' | 'cabang' }>();
  const [penuh, setPenuh] = useState(new Set<string>());
  const mencari = !!cari.trim(), otomatis = mencari && list.length <= 80;
  useEffect(() => setTutup(new Set()), [cari]);
  const buka = (n: Simpul) => (otomatis ? !tutup.has(n.key) : terbuka.has(n.key));
  const aturBuka = (s: Set<string>) => { terbuka = s; segarkan((x) => x + 1); };
  function alih(n: Simpul) {
    const s = new Set(otomatis ? tutup : terbuka);
    if (!s.delete(n.key)) s.add(n.key);
    if (otomatis) setTutup(s); else aturBuka(s);
  }
  const semuaCabang = (xs: Simpul[]): string[] => xs.flatMap((n) => [n.key, ...semuaCabang(n.anak)]);

  /** Tulis satu langkah. false = ditolak, tidak ada yang berubah. */
  function jalankan(h: Hasil, label: string, tampakkan?: string[]): boolean {
    if (h.galat) { toast(h.galat, 'err'); return false; }
    if (!h.tulis.length) return true;
    const sebelum = (t: Tulis) => (t.c === 'settings' ? { group_thumbs: thumbs } : (t.c === 'products' ? products : categories).find((x) => x.id === t.id)) as Record<string, unknown> | undefined;
    const langkah = { label, tulis: h.tulis, balik: kebalikan(h.tulis, sebelum) };
    aturBuka(bukaUlang(new Set([...terbuka, ...rantai(tampakkan || [])]), data.products, setelah(data.products, h.tulis)));
    saveMany(h.tulis).then(() => { jejak = [...jejak, langkah].slice(-30); segarkan((x) => x + 1); toast(`Tersimpan: ${label}`, 'ok', { label: 'Urungkan', fn: () => urungTerbaru.current() }); if (h.catatan) toast(h.catatan, 'info'); }, () => toast('Perubahan gagal disimpan', 'err'));
    return true;
  }
  async function urungkan() {
    const l = jejak[jejak.length - 1];
    if (!l) return;
    jejak = jejak.slice(0, -1);
    const kini = new Map(await Promise.all(l.tulis.map(async (t) => [`${t.c}/${t.id}`, await db.table(t.c).get(t.id)] as const)));
    if (!masihSama(l.tulis, (t) => kini.get(`${t.c}/${t.id}`))) toast('Tidak bisa diurungkan: data ini sudah diubah lagi setelahnya', 'err', null);
    else { aturBuka(bukaUlang(terbuka, data.products, setelah(data.products, l.balik))); await saveMany(l.balik); toast(`Diurungkan: ${l.label}`, 'info', null); }
    segarkan((x) => x + 1);
  }
  const urungTerbaru = useRef(urungkan); // tombol di notifikasi selalu memakai data terakhir
  urungTerbaru.current = urungkan;
  const ubah = (p: Product, patch: Record<string, unknown>): Hasil => ({ tulis: [{ c: 'products', id: p.id, patch }] });
  const sebut = (p: Product) => (p.catalog ? [p.catalog.varian.split(' · ').pop() || p.catalog.group, unitLabel(p.catalog)].filter(Boolean).join(' ') : p.name);
  const status = (p: Product) => (p.active === false ? 'nonaktif' : p.valid_from && p.valid_from > new Date().toISOString() ? 'belum berlaku' : isSellable(p) ? '' : 'arsip');

  const daun = (p: Product, induk: Simpul, d: number) => {
    const c = p.catalog, tambahan = c && isPembeda(c, data.products as CatalogProduct[]); // pembeda ditagih di atas harga dasar, mis. Lace
    const beda = c?.wajib.map((w) => `${w.name}${tambahan && w.price ? ` +${num(w.price)}` : ''}`).join(' + ');
    return <div key={p.id} className={`ph-row daun ${isSellable(p) ? '' : 'mati'} ${c ? '' : 'lebar'}`} style={{ '--d': d } as CSSProperties} data-testid="ph-daun" role="row" aria-level={d + 1}>
      <span className="ph-nama" role="gridcell">
        {!c ? <Sel nilai={p.name} kol="nama" label={`Nama ${p.name}`} simpan={(v) => !!v.trim() && jalankan(ubah(p, { name: v.trim() }), `nama ${p.name}`)} />
          : c.jumlah ? <><Sel nilai={c.jumlah} kol="jumlah" angka label={`Jumlah ${unitOf(c)} ${p.name}`} simpan={(v) => jalankan(ubahJumlah(data, p, Number(v.replace(/\D/g, ''))), `jumlah ${sebut(p)}`)} /><span>{unitOf(c)}</span></>
          : <span className="ph-tanpa">Satu ukuran</span>}
        {(beda || status(p)) && <span className="muted small">{[beda, status(p)].filter(Boolean).join(' · ')}</span>}
      </span>
      <Sel nilai={p.price} kol="harga" uang label={`Harga ${p.name}`} testid="ph-harga" simpan={(v) => { const n = parseRp(v); if (n <= 0) { toast('Harga harus lebih dari 0', 'err'); return false; } return jalankan(ubah(p, { price: n }), `harga ${sebut(p)} ${num(p.price)} → ${num(n)}`); }} />
      <Sel nilai={p.cost} kol="modal" uang label={`Modal ${p.name}`} testid="ph-modal" simpan={(v) => jalankan(ubah(p, { cost: parseRp(v) }), `modal ${sebut(p)} ${num(p.cost)} → ${num(parseRp(v))}`)} />
      <span className="ph-aksi">{adaSakelar(p) && <Sakelar on={diKatalog(p)} label={`Tampil di katalog: ${p.name}`} onChange={(on) => jalankan(katalogkan([p], on), `${sebut(p)} ${on ? 'tampil di katalog' : 'disembunyikan dari katalog'}`)} testid="ph-sakelar" />}<button className="icon-btn" aria-label={`Menu ${p.name}`} onClick={() => setMenu({ p, induk, saudara: [], i: 0 })} data-testid="ph-menu"><Icon name="more" size={20} /></button></span>
    </div>;
  };
  const cabang = (n: Simpul, saudara: Simpul[], i: number, d: number): ReactNode => {
    const on = buka(n), hrg = n.tampil.map((p) => p.price), min = Math.min(...hrg), max = Math.max(...hrg), kosong = n.tampil.filter((p) => !p.cost).length;
    const versi = n.macam === 'jenis' && n.jalur[0] !== berlaku ? ` · daftar ${n.jalur[0]}` : '';
    const bisa = n.tampil.filter(adaSakelar), nyala = bisa.filter(diKatalog).length;
    const daunnya = penuh.has(n.key) ? n.daun : n.daun.slice(0, MAKS_DAUN);
    return <div key={n.key} role="presentation">
      <div className={`ph-row cabang t${Math.min(d, 2)}`} style={{ '--d': d } as CSSProperties} role="row" aria-level={d + 1} aria-expanded={on} data-testid="ph-cabang">
        <span className="ph-nama" role="gridcell">
          {nama === n.key
            ? <Sel nilai={n.label} kol="cabang" fokus label={`Nama ${n.label}`} testid="ph-ganti-nama" selesai={() => setNama('')} simpan={(v) => jalankan(ubahNama(data, n, v), `nama ${n.label} → ${v.trim()}`)} />
            : <><button type="button" className="ph-buka" onClick={() => alih(n)}><Icon name="right" size={18} /><b>{n.label}</b><span className="muted small">{n.tampil.length}{versi}{nyala < bisa.length ? ` · ${nyala || 'tidak'} di katalog` : ''}</span></button>
              {!n.tetap && n.macam !== 'satuan' && <button className="icon-btn ph-pensil" aria-label={`Ubah nama ${n.label}`} onClick={() => setNama(n.key)}><Icon name="pensil" size={17} /></button>}</>}
        </span>
        <span className="ph-harga">{min === max ? num(min) : `${num(min)} – ${num(max)}`}</span>
        <span className="ph-modal muted small">{kosong ? `${kosong} belum diisi` : ''}</span>
        <span className="ph-aksi">{bisa.length > 0 && <Sakelar on={nyala > 0} label={`Tampil di katalog: ${n.label}, ${bisa.length} pilihan`} onChange={(on) => jalankan(katalogkan(bisa, on), `${n.label} (${bisa.length}) ${on ? 'tampil di katalog' : 'disembunyikan dari katalog'}`)} testid="ph-sakelar" />}<button className="icon-btn" aria-label={`Menu ${n.label}`} onClick={() => setMenu({ n, saudara, i, induk: undefined })} data-testid="ph-menu"><Icon name="more" size={20} /></button></span>
      </div>
      {on && <>
        {n.anak.map((a, k) => cabang(a, n.anak, k, d + 1))}
        {daunnya.map((p) => daun(p, n, d + 1))}
        {n.daun.length > daunnya.length && <button className="btn small ghost ph-lagi" onClick={() => setPenuh(new Set([...penuh, n.key]))}>Tampilkan {n.daun.length - daunnya.length} lagi</button>}
        {baru?.key === n.key ? <BarisTambah key={baru.mode} n={n} mode={baru.mode} dalam={d + 1} tutup={() => setBaru(undefined)} simpan={(x) => {
            const h = tambah(data, n, x), ok = jalankan(h, `tambah ${[x.nama.trim(), x.jumlah || ''].filter(Boolean).join(' ')}`);
            // varian baru langsung terbuka dan siap menerima ukuran berikutnya
            if (ok && baru.mode === 'cabang' && h.jalur) { aturBuka(new Set([...terbuka, ...rantai(h.jalur)])); setBaru(x.jumlah ? { key: JSON.stringify(h.jalur), mode: 'ukuran' } : undefined); }
            return ok;
          }} />
          : !mencari && n.jalur[0] === berlaku && n.daun.some((p) => p.catalog?.jumlah) && <button type="button" className="ph-plus" style={{ '--d': d + 1 } as CSSProperties} onClick={() => setBaru({ key: n.key, mode: 'ukuran' })} data-testid="ph-tambah-ukuran"><Icon name="plus" size={16} />Tambah ukuran</button>}
      </>}
    </div>;
  };

  const m = menu, tutupMenu = () => setMenu(undefined);
  const pilih = (f: () => void) => () => { tutupMenu(); f(); };
  const indukDari = (n: Simpul, xs: Simpul[] = pohon): Simpul | undefined => { for (const x of xs) { if (x.anak.includes(n)) return x; const y = indukDari(n, x.anak); if (y) return y; } };
  function menuIsi() {
    if (m?.p) {
      const p = m.p, mati = p.active === false;
      return <>
        <button className="btn" onClick={pilih(() => onRinci(p))}>Rincian lengkap (foto, add-on, deskripsi)</button>
        <button className="btn" onClick={pilih(() => setPindahan({ apa: p, induk: m.induk }))} data-testid="ph-pindah">{p.catalog ? 'Pindahkan ke…' : 'Pindahkan ke kategori…'}</button>
        {p.track_stock && <button className="btn" onClick={pilih(() => onStok(p))}>Stok</button>}
        <button className="btn" onClick={pilih(() => jalankan(aktifkan([p], mati), `${mati ? 'aktifkan' : 'nonaktifkan'} ${sebut(p)}`))}>{mati ? 'Aktifkan' : 'Nonaktifkan (sembunyikan dari Kasir)'}</button>
        <button className="btn danger" onClick={pilih(() => { if (confirm(`Hapus ${p.name}?`)) jalankan(hapus([p]), `hapus ${sebut(p)}`); })}>Hapus</button>
      </>;
    }
    const n = m!.n!, katalog = n.macam !== 'satuan' && n.macam !== 'kategori';
    if (!katalog) return <>
      <button className="btn" onClick={pilih(() => onBaru(n.macam === 'kategori' ? n.jalur[1] : undefined))}>Tambah produk</button>
      {!n.tetap && n.macam === 'kategori' && <button className="btn" onClick={pilih(() => setNama(n.key))}>Ubah nama</button>}
    </>;
    const boleh = n.jalur[0] === berlaku, hidup = n.semua.filter((p) => p.active !== false).length, mati = n.semua.length - hidup;
    const ukuran = n.daun.some((p) => p.catalog?.jumlah);
    const mulai = (mode: 'ukuran' | 'cabang') => pilih(() => { if (!buka(n)) alih(n); setBaru({ key: n.key, mode }); });
    return <>
      {boleh && ukuran && <button className="btn" onClick={mulai('ukuran')}>Tambah ukuran</button>}
      {boleh && (n.macam !== 'varian' || !n.daun.length) && <button className="btn" onClick={mulai('cabang')} data-testid="ph-tambah-cabang">{anakBaru(n) === 'bahan' ? 'Tambah bahan' : 'Tambah varian'}</button>}
      {!n.tetap && <button className="btn" onClick={pilih(() => setNama(n.key))}>Ubah nama</button>}
      {n.macam !== 'jenis' && <button className="btn" onClick={pilih(() => setPindahan({ apa: n, induk: indukDari(n) }))} data-testid="ph-pindah">Pindahkan ke…</button>}
      {!mencari && <div className="row-btns ph-geser">
        {([[-1, 'Geser ke atas'], [1, 'Geser ke bawah']] as const).map(([arah, t]) => <button key={arah} className="btn" disabled={!geser(m!.saudara, m!.i, arah).tulis.length} onClick={pilih(() => jalankan(geser(m!.saudara, m!.i, arah), `urutan ${n.label}`))}>{t}</button>)}
      </div>}
      {hidup > 0 && <button className="btn" onClick={pilih(() => { if (confirm(`Nonaktifkan ${hidup} ukuran di ${n.label}? Ukuran ini hilang dari Kasir dan bisa diaktifkan lagi.`)) jalankan(aktifkan(n.semua, false), `nonaktifkan ${n.label}`); })}>Nonaktifkan (sembunyikan dari Kasir)</button>}
      {mati > 0 && <button className="btn" onClick={pilih(() => jalankan(aktifkan(n.semua, true), `aktifkan ${n.label}`))}>Aktifkan {mati} ukuran nonaktif</button>}
      <button className="btn danger" onClick={pilih(() => { if (confirm(`Hapus ${n.label} beserta ${n.semua.length} ukuran di dalamnya${mati ? ` (termasuk ${mati} nonaktif)` : ''}? Riwayat transaksi tetap.`)) jalankan(hapus(n.semua), `hapus ${n.label}`); })} data-testid="ph-hapus">Hapus</button>
    </>;
  }
  const akhir = jejak[jejak.length - 1];
  return <>
    <div className="ph" role="treegrid" aria-label="Hierarki produk" data-testid="ph">
      <div className="ph-row ph-head" role="row">
        <span className="ph-nama"><button className="btn small ghost" onClick={() => aturBuka(new Set(semuaCabang(pohon)))}>Buka semua</button><button className="btn small ghost" onClick={() => aturBuka(new Set())}>Tutup semua</button>{akhir && <button className="btn small ghost" onClick={urungkan} title={`Urungkan: ${akhir.label}`} data-testid="ph-urung">Urungkan</button>}</span>
        <span className="ph-harga">Harga dasar</span><span className="ph-modal">Modal (HPP)</span><span className="ph-katalog">Katalog</span>
      </div>
      {pohon.map((n, i) => cabang(n, pohon, i, 0))}
      {!pohon.length && <Empty>{cari ? 'Tidak ada produk yang cocok.' : 'Belum ada produk.'}</Empty>}
    </div>
    {m && <Modal title={m.p ? (m.p.catalog ? `${m.p.name} · ${rp(m.p.price)}` : m.p.name) : m.n!.jalur.length > 2 && m.n!.macam !== 'kategori' ? m.n!.jalur.slice(1).filter(Boolean).join(' › ') : m.n!.label} onClose={tutupMenu}><div className="stack ph-menu">{menuIsi()}</div></Modal>}
    {pindahan && <PindahModal {...pindahan} data={data} onClose={() => setPindahan(undefined)} onPilih={(ke) => {
      const { apa } = pindahan, c = 'jalur' in apa ? apa : undefined;
      if (jalankan(pindah(data, apa, ke), `pindah ${c ? c.label : sebut(apa as Product)} ke ${ke.label}`, ke.jalur)) setPindahan(undefined);
    }} />}
  </>;
}
