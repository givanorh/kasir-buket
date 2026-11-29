// v1.12: pemilih varian bertingkat untuk produk daftar harga (ditampilkan di panel keranjang Kasir).
// Tingkat = bagian varian (dipisah " · ", mis. 25 cm › Cutting Sticker XL › Full Bunga) › jumlah tangkai/lembar › pembeda add-on wajib
// (mis. Thumbelina 10 tangkai tanpa/dengan Lace). Tingkat dengan satu pilihan dilewati otomatis.
import { useMemo, useState } from 'react';
import { cascade, catalogItem, levelsOf, optionLabel, PECAHAN, priceItem, RENTAL, type CatalogProduct, type Choice } from '../lib/catalog';
import { num, rp } from '../lib/format';
import type { OrderItem } from '../lib/types';

export function Configurator({ items, initial, onAdd, onCancel }: {
  items: CatalogProduct[];
  initial?: { product: CatalogProduct; choice?: Choice; qty?: number; note?: string };
  onAdd: (it: OrderItem) => void;
  onCancel: () => void;
}) {
  const [sel, setSel] = useState<string[]>(() => (initial ? levelsOf(initial.product) : []));
  const [ch, setCh] = useState<Choice>(initial?.choice || {});
  const [qty, setQty] = useState(initial?.qty || 1);
  const [note, setNote] = useState(initial?.note || '');
  const { steps, product } = useMemo(() => cascade(items, sel), [items, sel]);
  const c = product?.catalog;
  // nilai bawaan pilihan khusus
  const choice: Choice = {
    ...ch,
    ...(c?.uang ? { uang: ch.uang || { sumber: 'pelanggan' } } : {}),
    ...(c?.sewa ? { sewa: ch.sewa || { hari: 1, kampus: null } } : {}),
  };
  const priced = product && c ? priceItem(c, product.price, choice) : null;
  const pick = (k: number, v: string) => setSel([...steps.slice(0, k).map((s) => s.value), v]);
  const head = items[0]?.catalog;
  const uangInvalid = c?.uang && choice.uang?.sumber === 'toko' && !choice.uang.pecahan;
  return (
    <div className="cfg" data-testid="configurator">
      <div className="cfg-head">
        <b>{head?.group}</b>
        {head?.deskripsi && <span className="muted small">{head.deskripsi}</span>}
      </div>
      {steps.map((s) => (s.options.length > 1 ? (
        <div key={s.level} className="cfg-step">
          <div className="chips small" role="group" aria-label={`Pilihan ${s.level + 1}`} data-testid={`cfg-level-${s.level}`}>
            {s.options.map((o) => (
              <button key={o.value} className={s.value === o.value ? 'on' : ''} onClick={() => pick(s.level, o.value)}>
                {optionLabel(o.value, s.options)}<i>{num(o.min)}</i>
              </button>
            ))}
          </div>
        </div>
      ) : null))}
      {product && c && priced && (
        <div className="stack">
          <div className="cfg-name" data-testid="cfg-name">{product.name}</div>
          {c.opsional.length > 0 && (
            <div className="chips small" data-testid="cfg-opsional">
              {c.opsional.map((a) => {
                const on = !!choice.opsional?.includes(a.name);
                return <button key={a.name} className={on ? 'on' : ''} onClick={() => setCh({ ...ch, opsional: on ? (ch.opsional || []).filter((x) => x !== a.name) : [...(ch.opsional || []), a.name] })}>+ {a.name} <i>{a.price ? num(a.price) : 'gratis'}</i></button>;
              })}
            </div>
          )}
          {c.plastik_opsional && (
            <label className="check"><input type="checkbox" checked={!!choice.plastik} onChange={(e) => setCh({ ...ch, plastik: e.target.checked })} data-testid="cfg-plastik" /> Pakai plastik</label>
          )}
          {c.uang && (
            <div className="stack" data-testid="cfg-uang">
              <div className="chips small">
                <button className={choice.uang?.sumber !== 'toko' ? 'on' : ''} onClick={() => setCh({ ...ch, uang: { sumber: 'pelanggan' } })}>Uang dari pelanggan</button>
                <button className={choice.uang?.sumber === 'toko' ? 'on' : ''} onClick={() => setCh({ ...ch, uang: { sumber: 'toko', pecahan: ch.uang?.pecahan } })} data-testid="cfg-uang-toko">Uang dari toko (+{num(15000)})</button>
              </div>
              {choice.uang?.sumber === 'toko' && (
                <div className="chips small" aria-label="Pecahan uang" data-testid="cfg-pecahan">
                  {PECAHAN.map((p) => <button key={p} className={choice.uang?.pecahan === p ? 'on' : ''} onClick={() => setCh({ ...ch, uang: { sumber: 'toko', pecahan: p } })}>{num(p)}</button>)}
                </div>
              )}
            </div>
          )}
          {c.sewa && (
            <div className="stack" data-testid="cfg-sewa">
              <div className="cols">
                <label className="field"><span>Lama sewa (× 24 jam)</span>
                  <input type="number" min={1} value={choice.sewa?.hari || 1} onChange={(e) => setCh({ ...ch, sewa: { ...choice.sewa!, hari: Math.max(1, Number(e.target.value) || 1) } })} data-testid="cfg-hari" />
                </label>
                <label className="field"><span>Tujuan</span>
                  <select value={choice.sewa?.kampus || ''} onChange={(e) => setCh({ ...ch, sewa: { ...choice.sewa!, kampus: e.target.value || null } })} data-testid="cfg-kampus">
                    <option value="">Ambil sendiri / antar (ongkir pulang-pergi)</option>
                    {RENTAL.kampus.map((k) => <option key={k} value={k}>{k} (+{num(RENTAL.kampusSurcharge)}, gratis antar-jemput)</option>)}
                  </select>
                </label>
              </div>
              <span className="muted small">Wajib meninggalkan kartu identitas asli. Denda: bunga hilang {num(RENTAL.flowerFine)}/kuntum, tripod {num(RENTAL.tripodFine)}, papan rusak/hilang {num(RENTAL.boardFine)}.</span>
            </div>
          )}
          <div className="sum cfg-sum" data-testid="cfg-rincian">
            <div className="row"><span>Harga dasar</span><span>{num(priced.base)}</span></div>
            {priced.parts.map((p, i) => (
              <div key={i} className={`row ${p.show === false ? 'muted' : ''}`}><span>+ {p.label}{p.show === false ? ' (gratis, harga dasar ≤ 300.000)' : ''}</span><span>{p.amount ? num(p.amount) : 'gratis'}</span></div>
            ))}
            <div className="row total"><span>Harga satuan</span><b data-testid="cfg-harga">{rp(priced.unit)}</b></div>
          </div>
          <div className="cols">
            <label className="field"><span>Jumlah</span><input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} data-testid="cfg-qty" /></label>
            <label className="field"><span>Catatan item</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="warna, pita, dll" /></label>
          </div>
        </div>
      )}
      <div className="btns">
        <button className="btn ghost" onClick={onCancel}>Batal</button>
        <button className="btn primary grow" disabled={!product || !!uangInvalid} data-testid="cfg-tambah"
          onClick={() => product && onAdd({ ...catalogItem(product, choice, qty), ...(note.trim() ? { note: note.trim() } : {}) })}>
          {initial ? 'Simpan perubahan' : `Tambah${priced ? ` · ${rp(priced.unit * qty)}` : ''}`}
        </button>
      </div>
    </div>
  );
}
