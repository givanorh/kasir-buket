import { useState } from 'react';
import { catalogOptions, isPembeda, priceItem, PLASTIK_FREE_MAX, RENTAL, type Addon, type CatalogDraft, type CatalogInfo, type CatalogProduct } from '../lib/catalog';
import { num, rp } from '../lib/format';
import { Field, MoneyInput } from './ui';
import { Icon } from './icons';

const NEW = '__baru__';

/** Dropdown dari pilihan yang ada; "＋ Tambah baru…" berubah menjadi kolom ketik (tombol ▾ kembali ke daftar). */
export function Combo({ label, value, options, onChange, placeholder, required, testid, hint, fresh }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void; placeholder?: string; required?: boolean; testid?: string; hint?: string; fresh?: boolean;
}) {
  const [typing, setTyping] = useState(!!fresh);
  const custom = typing || !options.length || (!!value && !options.includes(value));
  return (
    <Field label={label} hint={hint}>
      {custom ? (
        <div className="combo">
          <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={typing} data-testid={testid} />
          {options.length > 0 && <button type="button" className="icon-btn" title="Pilih dari daftar" aria-label={`Pilih ${label} dari daftar`} onClick={() => { setTyping(false); onChange(''); }}>▾</button>}
        </div>
      ) : (
        <select value={value} onChange={(e) => { if (e.target.value === NEW) { setTyping(true); onChange(''); } else onChange(e.target.value); }} data-testid={testid}>
          <option value="">{required ? '— pilih —' : '— tidak ada —'}</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={NEW}>＋ Tambah baru…</option>
        </select>
      )}
    </Field>
  );
}

function AddonRows({ title, kind, rows, names, priceOf, onChange, hint }: {
  title: string; kind: 'wajib' | 'opsional'; rows: Addon[]; names: string[]; priceOf: (n: string) => number | undefined; onChange: (r: Addon[]) => void; hint: string;
}) {
  const set = (i: number, p: Partial<Addon>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="stack addon-rows" data-testid={`pf-${kind}`}>
      <div className="section-title">{title} <span className="muted small">{hint}</span></div>
      {rows.map((r, i) => (
        <div key={i} className="addon-row">
          <Combo label="Nama add-on" value={r.name} options={names} placeholder="mis. Lace" testid={`pf-${kind}-nama-${i}`}
            onChange={(name) => set(i, { name, ...(priceOf(name) !== undefined && !r.price ? { price: priceOf(name)! } : {}) })} />
          <Field label="Harga"><MoneyInput value={r.price} onChange={(price) => set(i, { price })} ariaLabel={`Harga ${r.name || 'add-on'}`} /></Field>
          <button type="button" className="icon-btn" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Hapus add-on ${r.name}`}><Icon name="close" size={16} /></button>
          {kind === 'opsional' && <div className="addon-kasir">
            <label className="check"><input type="checkbox" checked={!!r.kasir} onChange={(e) => set(i, { kasir: e.target.checked })} data-testid={`pf-opsional-kasir-${i}`} /> Bisa dipilih di Kasir</label>
            {r.kasir && <label className="check">Modal <MoneyInput value={r.cost || 0} onChange={(cost) => set(i, { cost })} ariaLabel={`Modal ${r.name || 'add-on'}`} /></label>}
          </div>}
        </div>
      ))}
      <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...rows, { name: '', price: 0 }])} data-testid={`pf-${kind}-tambah`}>＋ {kind === 'wajib' ? 'Pembeda varian' : 'Tambahan varian'}</button>
    </div>
  );
}

export function CatalogEditor({ draft, setDraft, products, catalog, sizeOnly, variantOnly }: { sizeOnly?: boolean; variantOnly?: boolean; draft: CatalogDraft; setDraft: (d: CatalogDraft) => void; products: CatalogProduct[]; catalog: CatalogInfo }) {
  const opt = catalogOptions(products, draft);
  const up = (p: Partial<CatalogDraft>) => setDraft({ ...draft, ...p });
  const setLevel = (k: number, v: string) => up({ levels: draft.levels.map((x, j) => (j === k ? v : j > k ? '' : x)) });
  const names = opt.addons.map((a) => a.name);
  const priceOf = (n: string) => opt.addons.find((a) => a.name === n)?.price;
  const pembeda = isPembeda(catalog, products);
  const priced = draft.harga > 0 ? priceItem(catalog, draft.harga, {}, { kasir: true, pembeda }) : null;
  const [levelCount, showLevels] = useState(() => Math.max(1, draft.levels.filter(Boolean).length + (variantOnly && draft.levels[0] ? 1 : 0)));
  const [freshLevel] = useState(() => (variantOnly ? draft.levels.findIndex((x) => !x) : -1)); // kolom nama varian baru langsung bisa diketik
  const [showSize, setShowSize] = useState(!!draft.jumlah || draft.satuan === 'lembar' || !!variantOnly);
  return (
    <div className="stack cat-editor" data-testid="pf-varian">
      {sizeOnly ? <>
        <div className="cols">
          <Field label={'Jumlah '+draft.satuan} hint="Isi dalam satu buket">
            <input type="number" min={1} step={1} inputMode="numeric" placeholder="Mis. 15" value={draft.jumlah || ''} onChange={e=>up({jumlah:Number(e.target.value)})} data-testid="pf-jumlah"/>
          </Field>
          <Field label="Harga dasar per buket"><MoneyInput value={draft.harga} onChange={harga=>up({harga})} ariaLabel="Harga dasar"/></Field>
        </div>
        <span className="muted small">Atur tambahan seperti edelweiss sesuai ukuran baru jika diperlukan.</span>
      </> : <>
      {!variantOnly && <><div className="section-title">Jenis & varian</div>
      <div className="cols">
        <Combo label="Jenis buket" required value={draft.jenis} options={opt.jenis} placeholder="mis. Hand Bouquet" onChange={(jenis) => up({ jenis, bahan: '', levels: draft.levels.map(() => '') })} testid="pf-jenis" />
        <Combo label="Bahan / wrapping" value={draft.bahan} options={opt.bahan} placeholder="mis. Cello, Jute" onChange={(bahan) => up({ bahan, levels: draft.levels.map(() => '') })} testid="pf-bahan" />
      </div></>}
      <div className="cols">
        {draft.levels.slice(0, levelCount).map((v, k) => (
          <Combo key={k} fresh={k === freshLevel} label={k ? 'Pilihan lanjutan ' + k : variantOnly ? 'Nama varian' : 'Varian'} value={v} options={opt.levels[k] || []}
            placeholder={k ? 'Mis. Medium' : 'Mis. Mawar & Lily'} onChange={x => setLevel(k, x)} testid={'pf-varian-' + k} />
        ))}
        <Field label="Harga dasar per buket" hint="Harga untuk 1 buket lengkap">
          <MoneyInput value={draft.harga} onChange={harga => up({ harga })} ariaLabel="Harga dasar" />
        </Field>
      </div>
      <div className="row-btns">
        {levelCount < draft.levels.length && <button className="btn small" disabled={!draft.levels[levelCount - 1].trim()} onClick={() => showLevels(levelCount + 1)}>+ Pilihan lanjutan</button>}
        {!showSize && <button className="btn small" data-testid="pf-size" onClick={() => setShowSize(true)}>+ Ukuran berdasarkan jumlah</button>}
      </div>
      {showSize && <div className="cols3">
        <Field label="Isi per buket" hint="Pembeda ukuran di katalog"><input type="number" min={0} value={draft.jumlah || ''} onChange={(e) => up({ jumlah: Math.max(0, Number(e.target.value) || 0) })} placeholder="Mis. 12" data-testid="pf-jumlah" /></Field>
        <Field label="Satuan isi">
          <select value={draft.satuan} onChange={(e) => up({ satuan: e.target.value as 'kuntum' | 'lembar' })} data-testid="pf-satuan">
            <option value="kuntum">kuntum</option>
            <option value="lembar">lembar uang (buket uang)</option>
          </select>
        </Field>
        <button className="btn ghost" onClick={() => { setShowSize(false); up({ jumlah: 0, satuan: 'kuntum' }); }}>Hapus ukuran</button>
      </div>}
      </>}
      <details className="cash-choice" data-testid="pf-advanced">
      <summary>Pembeda harga, sewa & katalog pelanggan</summary>
      <AddonRows title="Pembeda varian" kind="wajib" hint={pembeda || !draft.wajib.length ? 'untuk varian kembar, mis. tanpa/dengan Lace' : 'tidak ditagih: masukkan ke Harga dasar, atau buat varian kembar tanpa add-on ini'} rows={draft.wajib} names={names} priceOf={priceOf} onChange={(wajib) => up({ wajib })} />
      <AddonRows title="Tambahan khusus varian ini" kind="opsional" hint="mis. edelweiss per ukuran. Untuk semua pesanan pakai Kelola › Add-on checkout" rows={draft.opsional} names={names} priceOf={priceOf} onChange={(opsional) => up({ opsional })} />
      <div className="cols">
        <Field label="Plastik di halaman pelanggan" hint={`Gratis & tidak ditulis bila harga dasar ≤ ${num(PLASTIK_FREE_MAX)}`}><MoneyInput value={draft.plastik} onChange={(plastik) => up({ plastik })} ariaLabel="Harga plastik" /></Field>
        <div className="stack" style={{ gap: 6, justifyContent: 'center' }}>
          <label className="check"><input type="checkbox" checked={!!draft.plastik_opsional} onChange={(e) => up({ plastik_opsional: e.target.checked })} /> Plastik opsional (mis. Jilbab)</label>
          <label className="check"><input type="checkbox" checked={!!draft.sewa} onChange={(e) => up({ sewa: e.target.checked })} /> Sewa per 24 jam</label>
          <label className="check"><input type="checkbox" checked={draft.publik !== false} onChange={(e) => up({ publik: e.target.checked })} /> Tampil di halaman pelanggan /pesan</label>
        </div>
      </div>
      {draft.satuan === 'lembar' && <div className="cols">
        <label className="check"><input type="checkbox" checked={draft.tanpa_bunga !== undefined} onChange={(e) => up({ tanpa_bunga: e.target.checked ? 0 : undefined })} data-testid="pf-tanpa-bunga" /> Bisa dipesan tanpa bunga</label>
        {draft.tanpa_bunga !== undefined && <Field label="Potongan tanpa bunga" hint="0 = harga tetap"><MoneyInput value={draft.tanpa_bunga} onChange={(tanpa_bunga) => up({ tanpa_bunga })} ariaLabel="Potongan tanpa bunga" /></Field>}
      </div>}
      {draft.sewa && <div className="cols">
        <Field label="Tarif sewa kampus per 24 jam" hint={`Untuk ${RENTAL.kampus.join(', ')}. Tujuan lain memakai Harga dasar`}><MoneyInput value={draft.sewa_kampus ?? draft.harga} onChange={(sewa_kampus) => up({ sewa_kampus })} ariaLabel="Tarif sewa kampus" /></Field>
        <Field label="Antar + jemput kampus" hint="Sekali per papan, masuk harga item"><MoneyInput value={draft.antar_kampus ?? RENTAL.kampusDelivery} onChange={(antar_kampus) => up({ antar_kampus })} ariaLabel="Antar jemput kampus" /></Field>
      </div>}
      </details>
      {priced && (
        <div className="sum cfg-sum" data-testid="pf-rincian">
          <div className="row"><span>Harga dasar</span><span>{num(priced.base)}</span></div>
          {priced.parts.map((p, i) => <div key={i} className={`row ${p.show === false ? 'muted' : ''}`}><span>+ {p.label}{p.show === false ? ' (gratis)' : ''}</span><span>{p.amount ? num(p.amount) : 'gratis'}</span></div>)}
          {catalog.opsional.length > 0 && <div className="row muted"><span>Opsional: {catalog.opsional.map((a) => `${a.name} +${num(a.price)}`).join(', ')}</span><span /></div>}
          <div className="row total"><span>Harga di kasir sebelum add-on toko</span><b data-testid="pf-harga-satuan">{rp(priced.unit)}</b></div>
        </div>
      )}
    </div>
  );
}
