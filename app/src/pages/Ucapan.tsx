// v1.28: tab Print Ucapan (owner, kasir, perangkai): stiker papan A4 yang tersusun otomatis dan kartu ucapan, dari pesanan atau bebas.
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db, getMeta, setMeta } from '../lib/db';
import { fmtShort } from '../lib/format';
import { savePapan } from '../lib/store';
import { isNative, useSession } from '../lib/session';
import { ThermalPrinter } from '../lib/print';
import { saveFile } from '../lib/share';
import { cetakLembar, JENIS_KERTAS, kenali, printerWifi, simpanPrinter, type PrinterWifi } from '../lib/cetak';
import { A4, bersihPapan, FONT, gantiPapan, HURUF, hurufPapan, hurufSendiri, isiPapan, isPapan, labelKertas, layakCetak, pakaiKombinasi, PAPAN, papanDari, ringkasPapan, sebesarMungkin, tataPapan, tegakkan, tinggiKapital, ukuranDari, ukuranOtomatis, ukuranSendiri, UTUH_AWAL, type Bagian, type Font, type HurufId, type Kertas, type LatarId, type Papan, type PapanId, type Tata } from '../lib/papan';
import { gambarLembar, gambarPapan, LATAR, muatHuruf, ukurHuruf } from '../lib/papan-gambar';
import { canEditText } from '../lib/rules';
import { CardPrintModal } from '../components/CardPrint';
import { PapanIsian } from '../components/PapanIsian';
import { Icon } from '../components/icons';
import { Empty, Field, Modal, Seg, toast } from '../components/ui';
import type { Order } from '../lib/types';

type Riwayat = { at: string; papan?: Papan; kartu?: string };
const cm1 = (mm: number) => (mm / 10).toLocaleString('id-ID', { maximumFractionDigits: 1 });
const NAMA_BAGIAN: Record<Bagian, string> = { nama: 'nama', acara: 'jenis acara', ucapan: 'ucapan', komentar: 'komentar', dari: 'pemesan' };
/** Tinggi huruf kapital sebenarnya per bagian, dari yang paling besar. */
const tinggiHuruf = (t: Tata) => { const x = tinggiKapital(t, ukurHuruf); return (Object.keys(NAMA_BAGIAN) as Bagian[]).flatMap((r) => (x[r] ? [`${NAMA_BAGIAN[r]} ± ${cm1(x[r]!)} cm`] : [])).join(', '); };
const susut = (penuh: number, em: number) => Math.max(0, Math.round((1 - em / penuh) * 100));
const samaKertas = (a: Kertas, b: Kertas) => a.w === b.w && a.h === b.h;
const papanPesanan = (o: Order): Papan => ({ ...UTUH_AWAL, papan: papanDari(o.items.find((i) => isPapan(i.name))?.name || ''), ...(o.papan || {}) });

export default function Ucapan() {
  const me = useSession().user;
  const awal = useMemo(() => new URLSearchParams(location.hash.split('?')[1] || ''), []);
  const [mode, setMode] = useState<'papan' | 'kartu'>(awal.get('t') === 'kartu' ? 'kartu' : 'papan');
  const [asal, setAsal] = useState<Order | null>(null);
  const [p, setP] = useState<Papan>(UTUH_AWAL);
  const [kartu, setKartu] = useState('');
  const [cetakKartu, setCetakKartu] = useState<Pick<Order, 'no' | 'card_message'> | null>(null);
  const [q, setQ] = useState('');
  // `penuh` = tinggi huruf bila memakai A4 baru; `saran` = kertas sisa yang cukup tanpa mengecilkan huruf
  const [tata, setTata] = useState<{ p: Papan; t: Tata; lembar: string[]; papan: string; penuh: number; saran?: { k: Kertas; susut: number } } | null>(null);
  const [pakaiSisa, setPakaiSisa] = useState(false);
  const [ukuran, setUkuran] = useState<Kertas>({ w: 0, h: 0 }); // kertas sisa yang dipakai (mm)
  const [sisa, setSisa] = useState<Kertas[]>([]); // kertas sisa yang tercatat di perangkat ini
  const [busy, setBusy] = useState(false);
  const [atur, setAtur] = useState(false);
  const [printer, setPrinter] = useState<PrinterWifi | null>(null);
  const [riwayat, setRiwayat] = useState<Riwayat[]>([]);
  useEffect(() => { void printerWifi().then(setPrinter); void getMeta<Riwayat[]>('ucapan_riwayat', []).then(setRiwayat); void getMeta<Kertas[]>('ucapan_sisa', []).then(setSisa); }, []);
  const orders = useLiveQuery(() => db.orders.orderBy('created_at').reverse().filter((o) => !o.void && !o.deleted && !o.history_hidden && (isiPapan(o.papan) || !!o.card_message?.trim() || o.items.some((i) => isPapan(i.name)))).limit(200).toArray(), []) || [];
  const buka = (o: Order) => { setMode('papan'); setAsal(o); setP(papanPesanan(o)); };
  useEffect(() => { const id = awal.get('o'); if (id) void db.orders.get(id).then((o) => o && buka(o)); }, []); // eslint-disable-line

  const jenisSisa = sisa.filter((k, i) => sisa.findIndex((x) => samaKertas(x, k)) === i).sort((a, b) => a.w * a.h - b.w * b.h);
  const aturSisa = (xs: Kertas[]) => { setSisa(xs); void setMeta('ucapan_sisa', xs); };
  const tanpa = (k: Kertas) => { const i = sisa.findIndex((x) => samaKertas(x, k)); return i < 0 ? sisa : sisa.filter((_, n) => n !== i); };
  // susun ulang 0,2 detik setelah isian berhenti berubah
  useEffect(() => {
    let hidup = true;
    const jeda = setTimeout(async () => {
      try {
        await muatHuruf(p);
        const baruA4 = tataPapan(p, ukurHuruf), t = pakaiSisa ? (layakCetak(ukuran) ? tataPapan(p, ukurHuruf, ukuran) : null) : baruA4;
        const saran = baruA4 && !pakaiSisa ? jenisSisa.map((k) => ({ k, susut: susut(baruA4.em, tataPapan(p, ukurHuruf, k)?.em || 0) })).find((x) => x.susut <= 6) : undefined;
        if (hidup) setTata(t && { p, t, penuh: baruA4?.em || t.em, saran, lembar: t.lembar.map((_, n) => gambarLembar(p, t, n, 60).toDataURL()), papan: gambarPapan(p, t, 520).toDataURL() });
      } catch (e) { toast((e as Error).message, 'err'); }
    }, 200);
    return () => { hidup = false; clearTimeout(jeda); };
  }, [p, pakaiSisa, ukuran.w, ukuran.h, sisa]); // eslint-disable-line
  const ubah = (x: Partial<Papan>) => setP((y) => ({ ...y, ...x }));
  /** Preset = kombinasi siap pakai; "Pilih sendiri" memakai kombinasi terakhir di perangkat ini, atau mulai dari preset yang sedang aktif. */
  async function pilihHuruf(v: HurufId | 'sendiri') {
    if (v !== 'sendiri') return setP((y) => pakaiKombinasi(y, v));
    const lama = await getMeta<Partial<Papan> | null>('ucapan_huruf', null);
    setP((y) => { const h = hurufPapan(y); return { ...y, ...(lama || { font_ucapan: h.ucapan, font_acara: h.acara, font_nama: h.nama }) }; });
  }
  function pilihFont(x: Partial<Papan>) {
    const { font_ucapan, font_acara, font_nama, font_komentar, font_dari } = { ...p, ...x };
    ubah(x);
    void setMeta('ucapan_huruf', JSON.parse(JSON.stringify({ font_ucapan, font_acara, font_nama, font_komentar, font_dari })));
  }
  const baru = () => { setAsal(null); setP({ ...UTUH_AWAL, papan: p.papan }); setKartu(''); };
  async function catat(x: Riwayat) {
    const kunci = (r: Riwayat) => r.kartu ?? JSON.stringify(r.papan);
    const next = [x, ...riwayat.filter((r) => kunci(r) !== kunci(x))].slice(0, 15);
    setRiwayat(next); await setMeta('ucapan_riwayat', next);
  }
  const boleh = !!asal && canEditText(me, asal);
  const berubah = !!asal && JSON.stringify(bersihPapan(p)) !== JSON.stringify(bersihPapan(papanPesanan(asal)));
  async function simpan() { if (!asal || !boleh) return; await savePapan(asal, p); setAsal({ ...asal, papan: bersihPapan(p) }); }
  async function print() {
    if (!tata || busy) return;
    setBusy(true);
    try {
      if (berubah || (asal && !asal.papan)) await simpan();
      if (!asal) await catat({ at: new Date().toISOString(), papan: bersihPapan(p) });
      const r = await cetakLembar({ halaman: tata.t.lembar.map((_, n) => async (dpi: number) => gambarLembar(tata.p, tata.t, n, dpi, true)), mm: tata.t.kertas, nama: `Ucapan papan ${asal?.no || ''}`.trim(), jenis: 'a4', abu: p.latar === 'transparan' });
      if (r.masalah) toast(r.masalah, 'err'); else if (r.cara !== 'dialog') toast(`${tata.t.lembar.length} lembar dikirim ke printer`);
      const tersisa = tata.t.potong.flatMap((x) => (x ? [x.sisa] : []));
      aturSisa([...tersisa, ...(pakaiSisa ? tanpa(ukuran) : sisa)].slice(0, 30));
      if (pakaiSisa) setPakaiSisa(false);
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function unduh() {
    if (!tata) return;
    for (let n = 0; n < tata.t.lembar.length; n++) { const c = gambarLembar(tata.p, tata.t, n, 300, true); await saveFile(await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png')), `ucapan-${asal?.no || 'custom'}-${n + 1}.png`); }
  }
  const s = q.trim().toLowerCase();
  const list = orders.filter((o) => (mode === 'papan' ? isiPapan(o.papan) || o.items.some((i) => isPapan(i.name)) : !!o.card_message?.trim()) && (!s || `${o.no} ${o.customer_name || ''}`.toLowerCase().includes(s))).slice(0, 40);
  const simpanan = riwayat.filter((r) => (mode === 'papan' ? r.papan : r.kartu));

  return (
    <div className="page ucapan">
      <div className="toolbar">
        <Seg value={mode} onChange={setMode} options={[{ value: 'papan', label: 'Papan akrilik (A4)' }, { value: 'kartu', label: 'Kartu ucapan' }]} />
        <button className="btn" onClick={() => setAtur(true)} data-testid="atur-printer"><Icon name="print" size={18} />{printer ? printer.nama : 'Printer'}</button>
      </div>
      <div className="ucapan-grid">
        <section className="card stack">
          <div className="row"><b>{asal && mode === 'papan' ? <>Pesanan {asal.customer_name || 'Umum'} <small className="muted">#{asal.no.split('-').pop()}</small></> : 'Ucapan baru'}</b>
            {(asal || isiPapan(p) || kartu) && <button className="btn small ghost" onClick={baru} data-testid="ucapan-baru">Kosongkan</button>}</div>
          {mode === 'kartu' ? <>
            <Field label="Kartu ucapan" hint={`${kartu.length}/500`}><textarea rows={5} maxLength={500} value={kartu} onChange={(e) => setKartu(e.target.value)} placeholder={'Happy graduation, Rina!\nDari: Mas Raka'} data-testid="kartu-bebas" /></Field>
            <button className="btn primary big" disabled={!kartu.trim()} onClick={() => { void catat({ at: new Date().toISOString(), kartu: kartu.trim() }); setCetakKartu({ no: 'custom', card_message: kartu }); }} data-testid="kartu-lanjut"><Icon name="print" size={18} />Pilih latar & print</button>
          </> : <>
            <PapanIsian value={p} onChange={ubah} />
            <Field group label="Letak From" hint={p.dari_sebaris ? 'Nama panjang? Tekan Enter di isian From untuk memecah barisnya' : undefined}>
              <Seg value={p.dari_sebaris ? 'sebaris' : 'atas'} onChange={(v) => ubah({ dari_sebaris: v === 'sebaris' || undefined })} options={[{ value: 'atas', label: 'Di atas nama pemesan' }, { value: 'sebaris', label: 'Satu baris' }]} /></Field>
            <Field group label="Ukuran papan"><Seg value={p.papan} onChange={(papan) => setP((y) => gantiPapan(y, papan))} options={(Object.keys(PAPAN) as PapanId[]).map((value) => ({ value, label: PAPAN[value].label }))} /></Field>
            <Field group label="Cara tempel" hint={p.cara === 'potong' ? 'Tiap baris digunting sepanjang garis putus-putus lalu ditempel' : 'Satu lembar A4 ditempel utuh'}>
              <Seg value={p.cara} onChange={(cara) => ubah({ cara })} options={[{ value: 'potong', label: 'Gunting per baris' }, { value: 'utuh', label: 'Satu lembar utuh' }]} /></Field>
            <Field group label="Kertas"><Seg value={pakaiSisa ? 'sisa' : 'a4'} onChange={(v) => { setPakaiSisa(v === 'sisa'); if (v === 'sisa' && !layakCetak(ukuran) && jenisSisa.length) setUkuran(jenisSisa.at(-1)!); }} options={[{ value: 'a4', label: 'A4 baru' }, { value: 'sisa', label: 'Kertas sisa' }]} /></Field>
            {pakaiSisa && <div className="stack" data-testid="kertas-sisa">
              {jenisSisa.length > 0 && <div className="chips small">{jenisSisa.map((k) => <button type="button" key={`${k.w}x${k.h}`} className={samaKertas(k, ukuran) ? 'on' : ''} onClick={() => setUkuran(k)} data-testid="sisa-chip">{labelKertas(k)}{sisa.filter((x) => samaKertas(x, k)).length > 1 ? ` (${sisa.filter((x) => samaKertas(x, k)).length})` : ''}</button>)}</div>}
              <div className="cols">
                {(['w', 'h'] as const).map((s) => <Field key={s} label={s === 'w' ? 'Lebar (cm)' : 'Panjang (cm)'}><input type="number" step="0.1" min="0" value={ukuran[s] ? ukuran[s] / 10 : ''} onChange={(e) => setUkuran({ ...ukuran, [s]: Math.round(Number(e.target.value) * 10) })} onBlur={() => { if (ukuran.w && ukuran.h) setUkuran(tegakkan(ukuran.w, ukuran.h)); }} data-testid={`sisa-${s}`} /></Field>)}
              </div>
              <span className="muted small">Ukur potongannya, minimal 5,5 × 8,9 cm. Masukkan ke printer dari sisi pendeknya.{sisa.some((k) => samaKertas(k, ukuran)) && <> <button type="button" className="linklike" onClick={() => aturSisa(tanpa(ukuran))}>Hapus dari catatan</button></>}</span>
            </div>}
            <Field group label="Ukuran huruf"><Seg value={ukuranSendiri(p) ? 'sendiri' : 'otomatis'} onChange={(v) => setP((y) => (v === 'sendiri' && tata ? { ...y, ...ukuranDari(tata.t, ukurHuruf) } : ukuranOtomatis(y)))} options={[{ value: 'otomatis', label: 'Otomatis' }, { value: 'sendiri', label: 'Atur sendiri' }]} /></Field>
            {ukuranSendiri(p) && tata && <UkuranHuruf p={p} t={tata.t} segar={tata.p === p} onChange={ubah} />}
            {p.cara === 'potong' && !pakaiSisa && !ukuranSendiri(p) && <Field group label="Jumlah kertas A4" hint="Makin banyak kertas, makin besar hurufnya"><Seg value={String(p.lembar)} onChange={(v) => ubah({ lembar: Number(v) })} options={['1', '2', '3'].map((value) => ({ value, label: value }))} /></Field>}
            <Field group label="Huruf"><Seg value={hurufSendiri(p) ? 'sendiri' : p.huruf} onChange={pilihHuruf} options={[...(Object.keys(HURUF) as HurufId[]).map((value) => ({ value, label: HURUF[value].label })), { value: 'sendiri' as const, label: 'Pilih sendiri' }]} /></Field>
            {hurufSendiri(p) && <HurufPerBagian p={p} onChange={pilihFont} />}
            <Field group label="Latar"><Seg value={p.latar} onChange={(latar) => ubah({ latar })} options={(Object.keys(LATAR) as LatarId[]).map((value) => ({ value, label: LATAR[value].label }))} /></Field>
            <label className="check"><input type="checkbox" checked={p.watermark} onChange={(e) => ubah({ watermark: e.target.checked })} /> Sertakan @buketstabatlangkat</label>
          </>}
        </section>
        {mode === 'papan' && <section className="card stack ucapan-hasil" data-testid="papan-hasil">
          {!tata ? <Empty>{!isiPapan(p) ? 'Pilih preset atau isi ucapan. Susunan muncul di sini.' : pakaiSisa && !layakCetak(ukuran) ? 'Isi ukuran kertas sisa.' : 'Tidak muat di kertas ini. Pakai A4 baru.'}</Empty> : <>
            <div className={`ucapan-prev ${tata.lembar.length > 3 ? 'banyak' : ''}`}>
              <figure><img src={tata.papan} alt="Pratinjau di papan" data-testid="papan-pratinjau" /><figcaption>Di papan {PAPAN[tata.p.papan].label}</figcaption></figure>
              {tata.lembar.map((src, n) => <figure key={n}><img className="kertas" src={src} alt={`Lembar ${n + 1}`} data-testid="papan-lembar" /><figcaption>Lembar {n + 1} dari {tata.lembar.length}{tata.t.potong[n] && <><br /><b data-testid="sisa-utuh">Sisa utuh {labelKertas(tata.t.potong[n]!.sisa)}</b></>}</figcaption></figure>)}
            </div>
            <span className="muted small">Tinggi huruf kapital {tinggiHuruf(tata.t)}. {tata.t.potong.some(Boolean) ? 'Potong lurus di garis putus-putus panjang; sisanya persegi panjang dan bisa dipakai lagi. ' : ''}Bila dialog cetak terbuka, pilih {pakaiSisa ? `ukuran ${labelKertas(tata.t.kertas)}` : 'A4'} dan skala 100%.</span>
            {tata.saran && <div className="note ok small sisa-saran" data-testid="sisa-saran"><span>Muat di kertas sisa {labelKertas(tata.saran.k)}{tata.saran.susut ? `, huruf hanya mengecil ${tata.saran.susut}%` : ' tanpa mengecilkan huruf'}.</span><button className="btn small" onClick={() => { setUkuran(tata.saran!.k); setPakaiSisa(true); }}>Pakai sisa</button></div>}
            {tata.t.penuh && <div className="note warn small" data-testid="ukuran-penuh">Semua tulisan dikecilkan {susut(1, tata.t.em)}% agar muat di {tata.t.penuh === 'papan' ? `papan ${PAPAN[tata.p.papan].label}` : tata.p.cara === 'utuh' ? 'satu lembar A4. Pilih Gunting per baris untuk huruf lebih besar' : 'kertas ini'}.</div>}
            {pakaiSisa && !tata.t.penuh && susut(tata.penuh, tata.t.em) > 6 && <div className="note warn small" data-testid="sisa-kecil">Di kertas ini huruf mengecil {susut(tata.penuh, tata.t.em)}% dibanding A4 baru.</div>}
            <div className="btns">
              <button className="btn" onClick={unduh}><Icon name="download" size={18} />Simpan gambar</button>
              {boleh && berubah && <button className="btn" onClick={() => simpan().then(() => toast('Ucapan disimpan ke pesanan'))} data-testid="papan-simpan">Simpan ke pesanan</button>}
              <button className="btn primary grow" disabled={busy} onClick={print} data-testid="papan-print"><Icon name="print" size={18} />{busy ? 'Mengirim…' : pakaiSisa ? 'Print di kertas sisa' : `Print ${tata.t.lembar.length} lembar A4`}</button>
            </div>
          </>}
        </section>}
        <section className="card stack">
          <div className="row"><b>Dari pesanan</b><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / no" aria-label="Cari pesanan" /></div>
          {list.map((o) => (
            <button key={o.id} type="button" className={`ucapan-baris ${asal?.id === o.id && mode === 'papan' ? 'on' : ''}`} onClick={() => (mode === 'papan' ? buka(o) : setCetakKartu(o))} data-testid="ucapan-pesanan">
              <b>{o.customer_name || 'Umum'}</b><small className="muted">#{o.no.split('-').pop()} · {fmtShort(o.due_at || o.created_at)}</small>
              <span>{mode === 'kartu' ? o.card_message : isiPapan(o.papan) ? ringkasPapan(o.papan!) : 'Ucapan belum diisi'}</span>
            </button>
          ))}
          {!list.length && <Empty>{s ? 'Tidak ada yang cocok.' : mode === 'papan' ? 'Belum ada pesanan papan ucapan.' : 'Belum ada pesanan dengan kartu ucapan.'}</Empty>}
          {simpanan.length > 0 && <b>Cetakan bebas terakhir di perangkat ini</b>}
          {simpanan.map((r) => <button key={r.at} type="button" className="ucapan-baris" onClick={() => { setAsal(null); if (r.papan) setP({ ...UTUH_AWAL, ...r.papan }); else setKartu(r.kartu!); }} data-testid="ucapan-riwayat"><small className="muted">{fmtShort(r.at)}</small><span>{r.papan ? ringkasPapan(r.papan) : r.kartu}</span></button>)}
        </section>
      </div>
      {cetakKartu && <CardPrintModal order={cetakKartu} onClose={() => setCetakKartu(null)} />}
      {atur && <PrinterModal now={printer} onSave={setPrinter} onClose={() => setAtur(false)} />}
    </div>
  );
}

const PILIH_HURUF: { bagian: Bagian; label: string; ikut?: string }[] = [
  { bagian: 'ucapan', label: 'Ucapan' }, { bagian: 'acara', label: 'Jenis acara' }, { bagian: 'nama', label: 'Nama yang punya acara' },
  { bagian: 'dari', label: 'From (pemesan)', ikut: 'Sama dengan nama' }, { bagian: 'komentar', label: 'Komentar', ikut: 'Sama dengan jenis acara' },
];
/** v1.33: jenis huruf tiap bagian; isian ditulis dengan huruf yang dipilih agar bentuknya langsung terlihat. */
function HurufPerBagian({ p, onChange }: { p: Papan; onChange: (x: Partial<Papan>) => void }) {
  const [siap, setSiap] = useState(false);
  useEffect(() => { void muatHuruf().then(() => setSiap(true)); }, []);
  const h = hurufPapan(p), gaya = (f: Font) => (siap ? { fontFamily: `"kb-${f}"` } : undefined);
  return (
    <div className="huruf-bagian" data-testid="huruf-bagian">
      {PILIH_HURUF.map(({ bagian, label, ikut }) => {
        const k = `font_${bagian}` as const;
        return (
          <Field key={bagian} label={label}>
            <select value={p[k] || ''} style={gaya(h[bagian])} onChange={(e) => onChange({ [k]: (e.target.value || undefined) as Font | undefined })} data-testid={`huruf-${bagian}`}>
              {ikut ? <option value="">{ikut}</option> : !p[k] && <option value="">{FONT[h[bagian]]}</option>}
              {(Object.keys(FONT) as Font[]).map((f) => <option key={f} value={f} style={gaya(f)}>{FONT[f]}</option>)}
            </select>
          </Field>
        );
      })}
    </div>
  );
}

/**
 * v1.34: ukuran huruf per bagian dalam cm (tinggi huruf kapital). Angka yang tampil = yang benar-benar tercetak; bagian yang sudah
 * sebesar mungkin diberi keterangan. Jumlah lembar mengikuti ukuran. `segar` = susunan `t` sudah mengikuti `p`; selama belum, angka
 * permintaan yang dipakai agar ketukan beruntun tidak hilang.
 */
function UkuranHuruf({ p, t, segar, onChange }: { p: Papan; t: Tata; segar: boolean; onChange: (x: Partial<Papan>) => void }) {
  const [ketik, setKetik] = useState<{ b: Bagian; teks: string } | null>(null);
  const jadi = tinggiKapital(t, ukurHuruf), kini = segar ? jadi : Object.fromEntries(Object.entries(jadi).map(([b, mm]) => [b, p[`tinggi_${b as Bagian}`] ?? mm])) as typeof jadi, langkah = PAPAN[p.papan].bulat ? 1 : 5; // mm
  const bulat = (mm: number) => Math.round(Math.max(3, Math.min(300, mm)) * 10) / 10;
  const semua = (f: number, ganti: typeof jadi = {}) => onChange(Object.fromEntries(Object.entries({ ...kini, ...ganti }).map(([b, mm]) => [`tinggi_${b}`, bulat(mm! * f)])));
  const atur = (b: Bagian, mm: number) => semua(1, { [b]: mm });
  const selesai = () => { if (ketik) { const mm = Number(ketik.teks.replace(',', '.')) * 10; if (mm > 0 && Math.abs(mm - kini[ketik.b]!) > 0.4) atur(ketik.b, mm); } setKetik(null); };
  return (
    <div className="ukuran-huruf" data-testid="ukuran-huruf">
      {PILIH_HURUF.filter(({ bagian }) => kini[bagian]).map(({ bagian: b, label }) => {
        const mm = kini[b]!, henti = segar && t.mentok?.[b];
        return (
          <div key={b} className="uh-baris">
            <span>{label}{henti && <small>{henti === 'papan' ? 'Sudah selebar papan' : 'Kata terpanjang sudah selebar A4'}</small>}</span>
            <div className="uh-atur">
              <button type="button" className="icon-btn" aria-label={`Kecilkan ${label}`} onClick={() => atur(b, mm - langkah)} data-testid={`kecil-${b}`}><Icon name="minus" /></button>
              <input inputMode="decimal" aria-label={`Ukuran ${label} (cm)`} value={ketik?.b === b ? ketik.teks : cm1(mm)} onFocus={(e) => { setKetik({ b, teks: cm1(mm) }); e.target.select(); }} onChange={(e) => setKetik({ b, teks: e.target.value })} onBlur={selesai} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} data-testid={`ukuran-${b}`} />
              <button type="button" className="icon-btn" aria-label={`Besarkan ${label}`} disabled={!!henti} onClick={() => atur(b, mm + langkah)} data-testid={`besar-${b}`}><Icon name="plus" /></button>
            </div>
          </div>
        );
      })}
      <div className="btns">
        <button type="button" className="btn small" onClick={() => semua(0.9)} data-testid="semua-kecil">Semua −10%</button>
        <button type="button" className="btn small" onClick={() => semua(1.1)} data-testid="semua-besar">Semua +10%</button>
        <button type="button" className="btn small" onClick={() => onChange(sebesarMungkin(p, t, ukurHuruf, t.kertas))} data-testid="sebesar-mungkin">Sebesar mungkin</button>
      </div>
      <span className="field-hint">Tinggi huruf kapital dalam cm. Jumlah kertas mengikuti ukuran; baris yang lebih panjang dari A4 dicetak beberapa potong dan disambung di antara kata.</span>
    </div>
  );
}

/** Printer WiFi untuk cetak langsung dari tablet (tersimpan per perangkat). */
function PrinterModal({ now, onSave, onClose }: { now: PrinterWifi | null; onSave: (p: PrinterWifi | null) => void; onClose: () => void }) {
  const [found, setFound] = useState<{ name: string; host: string; port: number; path: string }[] | null>(null);
  const [ip, setIp] = useState(now?.host || '');
  const [busy, setBusy] = useState('');
  const run = async (label: string, f: () => Promise<void>) => { setBusy(label); try { await f(); } catch (e) { toast((e as Error).message || 'Printer tidak menjawab', 'err'); } finally { setBusy(''); } };
  const pakai = (p: PrinterWifi | null) => simpanPrinter(p).then(() => onSave(p));
  const pilih = (at: { host: string; port?: number; path?: string }) => run('hubung', async () => { const p = await kenali(at); await pakai(p); toast(`${p.nama} siap dicetak langsung`); });
  const kertas = (now?.kertas || []).filter((k) => JENIS_KERTAS[k]);
  return (
    <Modal title="Printer kartu & stiker" onClose={onClose}>
      <div className="stack" data-testid="printer-modal">
        {!isNative() ? <p>Di komputer, cetak memakai dialog browser: pilih printer, kertas A4 (atau 55 × 91 mm untuk kartu), margin tidak ada, skala 100%. Cetak langsung tanpa dialog tersedia di aplikasi tablet.</p> : <>
          {now ? <div className="row"><span><b>{now.nama}</b><br /><small className="muted">{now.host} · {now.dpi} dpi</small></span><button className="btn small ghost" onClick={() => pakai(null)}>Lepas</button></div> : <p className="muted">Belum ada printer. Tanpa printer di sini, tombol Print membuka dialog cetak Android.</p>}
          <button className="btn primary" disabled={!!busy} onClick={() => run('cari', async () => setFound((await ThermalPrinter.discoverPrinters({ ms: 5000 })).printers))}>{busy === 'cari' ? 'Mencari 5 detik…' : 'Cari printer di WiFi toko'}</button>
          {found?.map((x) => <button key={x.host + x.port} className="btn" disabled={!!busy} onClick={() => pilih(x)}>{x.name} <small className="muted">{x.host}</small></button>)}
          {found && !found.length && <div className="note warn small">Tidak ada printer. Pastikan printer menyala dan memakai WiFi yang sama dengan tablet (Canon G570 hanya 2,4 GHz), atau isi alamat IP di bawah.</div>}
          <div className="cols"><Field label="Atau alamat IP printer"><input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.1.50" inputMode="decimal" /></Field><button className="btn" disabled={!ip.trim() || !!busy} onClick={() => pilih({ host: ip })}>{busy === 'hubung' ? 'Menghubungi…' : 'Hubungkan'}</button></div>
          {now && kertas.length > 0 && (['a4', 'kartu'] as const).map((k) => <Field key={k} label={k === 'a4' ? 'Kertas stiker A4' : 'Kertas kartu ucapan'}><select value={now.pakai[k] || 'stationery'} onChange={(e) => pakai({ ...now, pakai: { ...now.pakai, [k]: e.target.value } })}>{kertas.map((x) => <option key={x} value={x}>{JENIS_KERTAS[x]}</option>)}</select></Field>)}
        </>}
      </div>
    </Modal>
  );
}
