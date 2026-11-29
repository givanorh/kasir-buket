// v1.12: pemilih varian bertingkat untuk produk daftar harga (ditampilkan di panel keranjang Kasir).
// Tingkat = bagian varian (dipisah " · ", mis. 25 cm › Cutting Sticker XL › Full Bunga) › jumlah tangkai/lembar › pembeda add-on wajib
// (mis. Thumbelina 10 tangkai tanpa/dengan Lace). Tingkat dengan satu pilihan dilewati otomatis.
// v1.13: foto & deskripsi varian di atas pilihan; add-on wajib tampil abu-abu (selalu ikut); owner bisa ganti foto
// SKU dan menjadikannya thumbnail kartu grup.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cascade, catalogItem, groupThumb, levelsOf, skuKey, optionLabel, PECAHAN, photoHolder, photoOf, priceItem, RENTAL, type CatalogProduct, type Choice } from '../lib/catalog';
import { num, rp } from '../lib/format';
import { resizePhoto, setGroupThumb, setSkuPhoto } from '../lib/photo';
import { toast } from './ui';
import type { OrderItem, Product } from '../lib/types';

export function Configurator({ items, initial, onAdd, onCancel, owner, thumbId }: {
  items: CatalogProduct[];
  initial?: { product: CatalogProduct; choice?: Choice; qty?: number; note?: string };
  onAdd: (it: OrderItem) => void;
  onCancel: () => void;
  owner?: boolean;
  thumbId?: string;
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
  // foto: SKU terpilih (buket uang: foto bersama) → thumbnail grup sebagai cadangan
  const thumb = groupThumb(items, thumbId);
  const own = product ? photoOf(product, items) : undefined;
  const photo = own || thumb.photo;
  const holder = product ? photoHolder(product, items) : null;
  // tombol tetap tampil selama owner belum memilih foto ini secara eksplisit (tanpa pilihan, kartu memakai foto pertama)
  const isThumb = !!own && !!thumbId && !!holder && skuKey(thumbId) === skuKey(holder.id);
  const desc = (product as (CatalogProduct & { description?: string }) | null)?.description || c?.deskripsi || head?.deskripsi || '';
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  async function upload(file?: File) {
    if (!file || !product) return;
    setBusyPhoto(true);
    try {
      await setSkuPhoto(product as Product & CatalogProduct, items as (Product & CatalogProduct)[], await resizePhoto(file));
      toast(c?.uang ? `Foto disimpan untuk semua SKU ${c.varian}` : 'Foto varian disimpan');
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusyPhoto(false); }
  }
  return (
    <div className="cfg" data-testid="configurator">
      <div className="cfg-media">
        <button type="button" className={`cfg-photo ${photo ? '' : 'ph'} ${photo && !own ? 'borrowed' : ''}`} style={photo ? { backgroundImage: `url(${photo})` } : undefined} data-testid="cfg-foto"
          onClick={() => photo && setZoom(photo)} aria-label={photo ? 'Perbesar foto' : 'Belum ada foto'} disabled={!photo}>
          {!photo && (head?.jenis || '?').slice(0, 1).toUpperCase()}
          {photo && !own && product && <span className="cfg-photo-tag">foto grup</span>}
        </button>
        <div className="cfg-head">
          <b>{head?.group}</b>
          {desc && <span className="muted small" data-testid="cfg-deskripsi">{desc}</span>}
          {owner && product && (
            <div className="cfg-owner">
              <label className={`btn small ghost ${busyPhoto ? 'disabled' : ''}`} data-testid="cfg-ganti-foto">{own ? 'Ganti foto' : 'Tambah foto'}
                <input type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {own && (isThumb
                ? <span className="muted small" data-testid="cfg-thumb-aktif">Thumbnail grup</span>
                : <button className="btn small ghost" onClick={async () => { await setGroupThumb(head!.group, holder!.id); toast('Foto ini menjadi thumbnail kartu grup'); }} data-testid="cfg-jadikan-thumb">Jadikan foto thumbnail</button>)}
            </div>
          )}
        </div>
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
          {c.wajib.length > 0 && (
            <div className="chips small cfg-wajib" data-testid="cfg-wajib" title="Add-on wajib varian ini: selalu ikut dihitung">
              {c.wajib.map((a) => <button key={a.name} disabled aria-pressed="true">✓ {a.name} <i>{a.price ? num(a.price) : 'gratis'}</i></button>)}
              <span className="muted small">add-on wajib</span>
            </div>
          )}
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
      {zoom && <PhotoZoom src={zoom} title={product?.name || head?.group || ''} onClose={() => setZoom(null)} />}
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

/** Foto layar penuh (klik di mana saja atau Esc untuk menutup). */
export function PhotoZoom({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="photo-zoom" onClick={onClose} role="dialog" aria-label={`Foto ${title}`} data-testid="foto-besar">
      <img src={src} alt={title} />
      <span>{title}</span>
    </div>,
    document.body,
  );
}
