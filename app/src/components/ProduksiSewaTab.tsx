// v1.32: Pengaturan › Produksi & sewa (owner): antrean per toko, pengingat papan akrilik, denda sewa, dan ringkasan penjualan kasir.
import { useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { rp } from '../lib/format';
import { rolesLabel } from '../lib/labels';
import { rentalFines } from '../lib/catalog';
import { SEMUA, tokoAktif, tokoBawaan, type Denda, type ProduksiSettings, type Rentang } from '../lib/produksi';
import { save } from '../lib/store';
import { useProdCfg } from '../lib/toko';
import { Field, MoneyInput, Seg, toast } from './ui';

const RENTANG: { value: Rentang; label: string }[] = [{ value: 'hari', label: 'Hari ini' }, { value: 'besok', label: 'Sampai besok' }, { value: 'semua', label: 'Semua' }];

export function ProduksiSewaTab() {
  const cfg = useProdCfg();
  const toko = tokoAktif(useLiveQuery(() => db.outlets.toArray(), []) || []);
  const staff = (useLiveQuery(() => db.staff.toArray(), []) || []).filter((s) => !s.deleted && s.active !== false)
    .sort((a, b) => ['owner', 'kasir', 'perangkai'].indexOf(a.role) - ['owner', 'kasir', 'perangkai'].indexOf(b.role) || a.name.localeCompare(b.name, 'id'));
  const [ubah, setUbah] = useState<Partial<Denda>>({});
  const d = { ...cfg.denda, ...ubah }, berubah = JSON.stringify(d) !== JSON.stringify(cfg.denda);
  const nama = (id: string) => (id === SEMUA ? 'Semua toko' : toko.find((t) => t.id === id)?.name || 'Semua toko');
  const simpan = async (p: Partial<ProduksiSettings>, pesan = 'Disimpan') => { await save<ProduksiSettings>('settings', 'produksi', p); toast(pesan); };
  const contoh = rentalFines({ flowersLost: 0, tripodLost: false, boardLost: false, lateMs: 30 * 3600e3, perDay: 55000 }, d).total;
  return (
    <div className="two">
      <section className="card" data-testid="set-antrean">
        <h3>Antrean Produksi per toko</h3>
        <label className="check"><input type="checkbox" checked={cfg.pisah} onChange={(e) => simpan({ pisah: e.target.checked })} data-testid="set-pisah" /> Pisahkan antrean menurut toko yang mencatat pesanan</label>
        {cfg.pisah && toko.length < 2 && <p className="muted small">Baru ada satu toko aktif, jadi antrean belum terpisah. Tambah cabang di Toko &amp; cabang.</p>}
        {cfg.pisah && toko.length > 1 && <>
          <p className="muted small">Tampilan pertama saat tiap akun membuka Produksi. Peringatan pesanan dan papan akrilik mengikuti pilihan yang sama. Semua akun tetap bisa berpindah ke toko lain di halaman Produksi.</p>
          <div className="set-akun">
            {staff.map((u) => {
              const bawaan = tokoBawaan(u, toko), pilih = cfg.awal[u.id];
              return (
                <label key={u.id} className="row" data-testid="set-awal">
                  <span><b>{u.name}</b> <span className="muted small">{rolesLabel(u)}</span></span>
                  <select value={pilih && (pilih === SEMUA || toko.some((t) => t.id === pilih)) ? pilih : ''} aria-label={`Tampilan awal ${u.name}`}
                    onChange={(e) => { const { [u.id]: _, ...lain } = cfg.awal; simpan({ awal: e.target.value ? { ...lain, [u.id]: e.target.value } : lain }, `Tampilan awal ${u.name}: ${nama(e.target.value || bawaan)}`); }}>
                    <option value="">Bawaan: {nama(bawaan)}</option>
                    {toko.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    <option value={SEMUA}>Semua toko</option>
                  </select>
                </label>
              );
            })}
          </div>
          <p className="muted small">Bawaan Admin mengikuti cabang akunnya di tab Staff; Perangkai dan Owner melihat semua toko.</p>
        </>}
      </section>
      <div className="stack">
        <section className="card" data-testid="set-ingat">
          <h3>Pengingat papan akrilik di Kasir</h3>
          <label className="check"><input type="checkbox" checked={cfg.ingat} onChange={(e) => simpan({ ingat: e.target.checked })} data-testid="set-ingat-aktif" /> Tampilkan papan yang belum kembali di tab Kasir</label>
          {cfg.ingat && <Field label="Batas kembali yang diingatkan" hint="Papan yang terlambat selalu tampil" group><Seg value={cfg.ingat_rentang} onChange={(ingat_rentang) => simpan({ ingat_rentang })} options={RENTANG} /></Field>}
        </section>
        <section className="card" data-testid="set-ringkas">
          <h3>Total penjualan harian</h3>
          <label className="check"><input type="checkbox" checked={cfg.ringkas} onChange={(e) => simpan({ ringkas: e.target.checked })} data-testid="set-ringkas-aktif" /> Kasir melihat total penjualan harian tokonya di Shift dan Riwayat</label>
        </section>
        <section className="card" data-testid="set-denda">
          <h3>Denda sewa papan akrilik</h3>
          <div className="cols">
            <Field label="Bunga hilang per kuntum"><MoneyInput value={d.bunga} onChange={(bunga) => setUbah({ ...ubah, bunga })} ariaLabel="Denda bunga hilang per kuntum" /></Field>
            <Field label="Tripod hilang"><MoneyInput value={d.tripod} onChange={(tripod) => setUbah({ ...ubah, tripod })} ariaLabel="Denda tripod hilang" /></Field>
          </div>
          <div className="cols">
            <Field label="Papan rusak atau hilang"><MoneyInput value={d.papan} onChange={(papan) => setUbah({ ...ubah, papan })} ariaLabel="Denda papan rusak atau hilang" /></Field>
            <Field label="Terlambat per 24 jam (% tarif sewa)"><input type="number" min={0} max={1000} value={d.telat} onChange={(e) => setUbah({ ...ubah, telat: Math.min(1000, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} aria-label="Persen denda terlambat" /></Field>
          </div>
          <p className="calc">{contoh ? `Contoh tarif sewa ${rp(55000)}, terlambat 30 jam (dihitung 2 × 24 jam): denda ${rp(contoh)}.` : 'Keterlambatan tidak dikenai denda.'} Isi 0 untuk denda yang tidak ditagih.</p>
          <button className="btn primary" disabled={!berubah} onClick={async () => { await simpan({ denda: d }, 'Tarif denda disimpan'); setUbah({}); }} data-testid="denda-simpan">Simpan tarif denda</button>
          <label className="check"><input type="checkbox" checked={cfg.ajukan} onChange={(e) => simpan({ ajukan: e.target.checked })} data-testid="set-ajukan" /> Kasir boleh mengajukan pemutihan denda ke owner</label>
          <p className="muted small">Hanya owner yang bisa memutihkan denda. Pengajuan kasir tampil di Produksi akun owner dan dikirim ke email owner.</p>
        </section>
      </div>
    </div>
  );
}
