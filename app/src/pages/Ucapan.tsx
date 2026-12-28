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
import { A4, bersihPapan, HURUF, isiPapan, isPapan, PAPAN, papanDari, ringkasPapan, tataPapan, UTUH_AWAL, type HurufId, type LatarId, type Papan, type PapanId, type Tata } from '../lib/papan';
import { gambarLembar, gambarPapan, LATAR, muatHuruf, ukurHuruf } from '../lib/papan-gambar';
import { canEditText } from '../lib/rules';
import { CardPrintModal } from '../components/CardPrint';
import { PapanIsian } from '../components/PapanIsian';
import { Icon } from '../components/icons';
import { Empty, Field, Modal, Seg, toast } from '../components/ui';
import type { Order } from '../lib/types';

type Riwayat = { at: string; papan?: Papan; kartu?: string };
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
  const [tata, setTata] = useState<{ p: Papan; t: Tata; lembar: string[]; papan: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [atur, setAtur] = useState(false);
  const [printer, setPrinter] = useState<PrinterWifi | null>(null);
  const [riwayat, setRiwayat] = useState<Riwayat[]>([]);
  useEffect(() => { void printerWifi().then(setPrinter); void getMeta<Riwayat[]>('ucapan_riwayat', []).then(setRiwayat); }, []);
  const orders = useLiveQuery(() => db.orders.orderBy('created_at').reverse().filter((o) => !o.void && !o.deleted && !o.history_hidden && (isiPapan(o.papan) || !!o.card_message?.trim() || o.items.some((i) => isPapan(i.name)))).limit(200).toArray(), []) || [];
  const buka = (o: Order) => { setMode('papan'); setAsal(o); setP(papanPesanan(o)); };
  useEffect(() => { const id = awal.get('o'); if (id) void db.orders.get(id).then((o) => o && buka(o)); }, []); // eslint-disable-line

  // susun ulang 0,2 detik setelah isian berhenti berubah
  useEffect(() => {
    let hidup = true;
    const jeda = setTimeout(async () => {
      try {
        await muatHuruf(p.huruf);
        const t = tataPapan(p, ukurHuruf);
        if (hidup) setTata(t && { p, t, lembar: t.lembar.map((_, n) => gambarLembar(p, t, n, 60).toDataURL()), papan: gambarPapan(p, t, 520).toDataURL() });
      } catch (e) { toast((e as Error).message, 'err'); }
    }, 200);
    return () => { hidup = false; clearTimeout(jeda); };
  }, [p]);
  const ubah = (x: Partial<Papan>) => setP((y) => ({ ...y, ...x }));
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
      const r = await cetakLembar({ halaman: tata.t.lembar.map((_, n) => async (dpi: number) => gambarLembar(tata.p, tata.t, n, dpi, true)), mm: { w: A4.w, h: A4.h }, nama: `Ucapan papan ${asal?.no || ''}`.trim(), jenis: 'a4', abu: p.latar === 'transparan' });
      if (r.masalah) toast(r.masalah, 'err'); else if (r.cara !== 'dialog') toast(`${tata.t.lembar.length} lembar dikirim ke printer`);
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
            <Field group label="Ukuran papan"><Seg value={p.papan} onChange={(papan) => ubah({ papan })} options={(Object.keys(PAPAN) as PapanId[]).map((value) => ({ value, label: PAPAN[value].label }))} /></Field>
            <Field group label="Cara tempel" hint={p.cara === 'potong' ? 'Tiap baris digunting sepanjang garis putus-putus lalu ditempel' : 'Satu lembar A4 ditempel utuh'}>
              <Seg value={p.cara} onChange={(cara) => ubah({ cara })} options={[{ value: 'potong', label: 'Gunting per baris' }, { value: 'utuh', label: 'Satu lembar utuh' }]} /></Field>
            {p.cara === 'potong' && <Field group label="Jumlah kertas A4" hint="Makin banyak kertas, makin besar hurufnya"><Seg value={String(p.lembar)} onChange={(v) => ubah({ lembar: Number(v) })} options={['1', '2', '3'].map((value) => ({ value, label: value }))} /></Field>}
            <Field group label="Huruf"><Seg value={p.huruf} onChange={(huruf) => ubah({ huruf })} options={(Object.keys(HURUF) as HurufId[]).map((value) => ({ value, label: HURUF[value].label }))} /></Field>
            <Field group label="Latar"><Seg value={p.latar} onChange={(latar) => ubah({ latar })} options={(Object.keys(LATAR) as LatarId[]).map((value) => ({ value, label: LATAR[value].label }))} /></Field>
            <label className="check"><input type="checkbox" checked={p.watermark} onChange={(e) => ubah({ watermark: e.target.checked })} /> Sertakan @buketstabatlangkat</label>
          </>}
        </section>
        {mode === 'papan' && <section className="card stack ucapan-hasil" data-testid="papan-hasil">
          {!tata ? <Empty>Pilih preset atau isi ucapan. Susunan muncul di sini.</Empty> : <>
            <div className="ucapan-prev">
              <figure><img src={tata.papan} alt="Pratinjau di papan" data-testid="papan-pratinjau" /><figcaption>Di papan {PAPAN[tata.p.papan].label}</figcaption></figure>
              {tata.lembar.map((src, n) => <figure key={n}><img className="kertas" src={src} alt={`Lembar ${n + 1}`} data-testid="papan-lembar" /><figcaption>Lembar {n + 1} dari {tata.lembar.length}</figcaption></figure>)}
            </div>
            <span className="muted small">Tinggi huruf ucapan ± {(tata.t.em / 10).toLocaleString('id-ID', { maximumFractionDigits: 1 })} cm. Ukuran disusun sebesar mungkin; di dialog cetak pilih A4 dan skala 100%.</span>
            <div className="btns">
              <button className="btn" onClick={unduh}><Icon name="download" size={18} />Simpan gambar</button>
              {boleh && berubah && <button className="btn" onClick={() => simpan().then(() => toast('Ucapan disimpan ke pesanan'))} data-testid="papan-simpan">Simpan ke pesanan</button>}
              <button className="btn primary grow" disabled={busy} onClick={print} data-testid="papan-print"><Icon name="print" size={18} />{busy ? 'Mengirim…' : `Print ${tata.t.lembar.length} lembar A4`}</button>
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
