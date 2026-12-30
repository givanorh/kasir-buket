// v1.12: pemilih varian bertingkat untuk produk daftar harga (dialog tersendiri).
// Tingkat = bagian varian (dipisah " · ", mis. 25 cm › Cutting Sticker XL › Full Bunga) › jumlah kuntum/lembar › pembeda add-on wajib
// (mis. Thumbelina 10 kuntum tanpa/dengan Lace). Tingkat dengan satu pilihan dilewati otomatis.
// v1.13: foto & deskripsi varian di atas pilihan; add-on wajib tampil abu-abu (selalu ikut); owner bisa ganti foto
// SKU dan menjadikannya thumbnail kartu grup.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { baseLabel, cardThumb, cascade, catalogItem, isMixed, isPembeda, kasirAddons, pathOf, skuKey, optionLabel, partRow, PECAHAN, photoFrom, priceItem, sewaKe, tarifSewa, TUJUAN_SEWA, unitLabel, visibleParts, type CatalogProduct, type Choice, type TujuanSewa } from '../lib/catalog';
import { num, rp } from '../lib/format';
import { useProdCfg } from '../lib/toko';
import { setGroupThumb, setSkuPhoto } from '../lib/photo';
import { PhotoSource } from './PhotoSource';
import { Icon } from './icons';
import { toast } from './ui';
import type { OrderItem } from '../lib/types';

export function Configurator({ card, items, initial, onAdd, onCancel, owner, thumbs, uangToko = true, tujuan = TUJUAN_SEWA }: {
  card: string; // nama kartu di Kasir (v1.25: bisa memuat beberapa bahan)
  items: CatalogProduct[];
  initial?: { product: CatalogProduct; choice?: Choice; qty?: number; note?: string };
  onAdd: (it: OrderItem) => void;
  onCancel: () => void;
  owner?: boolean;
  thumbs: Record<string, string>;
  uangToko?: boolean; // v1.24.3: pilihan "Uang dari toko" ditawarkan
  tujuan?: TujuanSewa[]; // v1.28: tujuan antar-jemput tetap dari setelan ongkir
}) {
  const { denda } = useProdCfg();
  const [sel, setSel] = useState<string[]>(() => (initial ? pathOf(initial.product, items) : []));
  const [ch, setCh] = useState<Choice>(initial?.choice || {});
  const [qty, setQty] = useState(initial?.qty || 1);
  const [note, setNote] = useState(initial?.note || '');
  const { steps, product } = useMemo(() => cascade(items, sel), [items, sel]);
  const c = product?.catalog;
  // nilai bawaan pilihan khusus
  const choice: Choice = {
    ...ch,
    ...(c?.uang ? { uang: ch.uang || { sumber: 'pelanggan' } } : {}),
    ...(c?.sewa ? { sewa: sewaKe(ch.sewa?.hari || 1, ch.sewa?.kampus, tujuan, product!) } : {}),
    tanpa_bunga: (c?.uang && c.tanpa_bunga !== undefined && ch.tanpa_bunga) || undefined, // ukuran lain bisa tidak menawarkannya
  };
  const opts = { kasir: true, pembeda: !!c && isPembeda(c, items) };
  const priced = product && c ? priceItem(c, product.price, choice, opts) : null;
  const pick = (k: number, v: string) => setSel([...steps.slice(0, k).map((s) => s.value), v]);
  // kartu gabungan: setelah bahan dipilih, judul dan foto mengikuti bahan itu
  const mixed = isMixed(items);
  const scope = mixed && steps[0]?.value ? items.filter((p) => p.catalog!.bahan === steps[0].value) : items;
  const head = scope[0]?.catalog;
  const title = scope === items ? card : head?.group;
  const thumbId = thumbs[card];
  const uangInvalid = c?.uang && choice.uang?.sumber === 'toko' && !choice.uang.pecahan;
  // foto: milik SKU terpilih → (buket uang) pinjaman ukuran lain → thumbnail grup; dua yang terakhir diberi tanda asalnya
  const thumb = cardThumb(scope, thumbs, title || card);
  const own = product?.photo || undefined;
  const pinjam = product ? photoFrom(product, items) : {};
  const photo = pinjam.photo || thumb.photo;
  // tombol tetap tampil selama owner belum memilih foto ini secara eksplisit (tanpa pilihan, kartu memakai foto pertama)
  const isThumb = !!own && !!thumbId && !!product && skuKey(thumbId) === skuKey(product.id);
  const desc = (product as (CatalogProduct & { description?: string }) | null)?.description || c?.deskripsi || head?.deskripsi || '';
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [picking, setPicking] = useState(false); // jendela Foto dari Instagram terbuka di atas pemilih varian
  useEffect(() => {
    const prev = document.activeElement;
    const dialog = document.querySelector<HTMLElement>('.variant-window');
    dialog?.focus({preventScroll: true});
    return () => { if (prev instanceof HTMLElement) prev.focus({preventScroll: true}); };
  }, []);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (zoom || picking) return;
      if (e.key === 'Escape') onCancel();
      if (e.key !== 'Tab') return;
      const buttons = [...document.querySelectorAll<HTMLElement>('.variant-window :is(button,input,select,textarea,summary):not(:disabled)')].filter(el => el.getClientRects().length);
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement?.classList.contains('variant-window'))) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [zoom, picking, onCancel]);
  async function savePhoto(data: string) {
    if (!product) return;
    setBusyPhoto(true);
    try {
      await setSkuPhoto(product.id, data);
      toast(c && unitLabel(c) ? `Foto ${unitLabel(c)} disimpan` : 'Foto varian disimpan');
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusyPhoto(false); }
  }
  return (
    <div className="modal-bg variant-bg" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
    <div className="modal variant-window cfg" role="dialog" aria-modal="true" aria-label={initial?.qty ? 'Ubah item' : 'Pilih varian'} tabIndex={-1} data-testid="configurator">
      <div className="modal-head"><h2>{initial?.qty ? 'Ubah item' : 'Pilih varian'}</h2>
        <button className="icon-btn" onClick={onCancel} aria-label="Tutup pilihan"><Icon name="close" /></button>
      </div>
      <div className="modal-body variant-body">
      <div className="cfg-media">
        <button type="button" className={`cfg-photo ${photo ? '' : 'ph'} ${photo && !own ? 'borrowed' : ''}`} style={photo ? { backgroundImage: `url(${photo})` } : undefined} data-testid="cfg-foto"
          onClick={() => photo && setZoom(photo)} aria-label={photo ? 'Perbesar foto' : 'Belum ada foto'} disabled={!photo}>
          {!photo && (head?.jenis || '?').slice(0, 1).toUpperCase()}
          {photo && !own && product && <span className="cfg-photo-tag">{pinjam.from ? `foto ${unitLabel(pinjam.from.catalog!)}` : 'foto grup'}</span>}
        </button>
        <div className="cfg-head">
          <b data-testid="cfg-judul">{title}</b>
          {desc && <span className="muted small" data-testid="cfg-deskripsi">{desc}</span>}
          {owner && product && (
            <details className="photo-tools"><summary>Kelola foto</summary><div className="cfg-owner">
              <div data-testid="cfg-ganti-foto"><PhotoSource has={!!own} disabled={busyPhoto} onPhoto={savePhoto} onOpen={setPicking} /></div>
              {own && (isThumb
                ? <span className="muted small" data-testid="cfg-thumb-aktif">Thumbnail grup</span>
                : <button className="btn small ghost" onClick={async () => { await setGroupThumb(card, product.id); toast('Foto ini menjadi thumbnail kartu grup'); }} data-testid="cfg-jadikan-thumb">Jadikan foto thumbnail</button>)}
            </div></details>
          )}
        </div>
      </div>
      <div className="variant-options stack">
      {steps.map((s) => (s.show ? (
        <div key={s.level} className="cfg-step">
          <div className="cfg-step-title">{s.title}</div>
          <div className="chips small" role="group" aria-label={s.title} data-testid={`cfg-level-${s.level}`}>
            {s.options.map((o) => (
              <button key={o.value} className={s.value === o.value ? 'on' : ''} onClick={() => pick(s.level, o.value)}>
                {optionLabel(o.value, s.options)}<i>{num(o.min)}</i>
              </button>
            ))}
          </div>
        </div>
      ) : null))}
      {c && kasirAddons(c).length > 0 && (
        <div className="cfg-step">
          <div className="cfg-step-title">Tambahan (opsional)</div>
          <div className="chips small" role="group" aria-label="Tambahan" data-testid="cfg-opsional">
            {kasirAddons(c).map((a) => {
              const on = !!ch.opsional?.includes(a.name);
              return <button key={a.name} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setCh({ ...ch, opsional: on ? ch.opsional!.filter((x) => x !== a.name) : [...(ch.opsional || []), a.name] })}>{on ? '✓' : '+'} {a.name}<i>{num(a.price)}</i></button>;
            })}
          </div>
        </div>
      )}
      {product && c && priced && (
        <div className="stack cfg-step">
          <div className="cfg-name" data-testid="cfg-name">{product.name}</div>
          {/* Harga = harga dasar daftar harga. Tambahan (plastik, kartu, pita, bunga, dll) dipilih di checkout. */}
          {c.uang && c.tanpa_bunga !== undefined && (
            <div className="chips small">
              <button className={choice.tanpa_bunga ? 'on' : ''} aria-pressed={!!choice.tanpa_bunga} onClick={() => setCh({ ...ch, tanpa_bunga: !choice.tanpa_bunga })} data-testid="cfg-tanpa-bunga">{choice.tanpa_bunga ? '✓ ' : ''}Tanpa bunga<i>{c.tanpa_bunga ? num(-c.tanpa_bunga) : 'harga tetap'}</i></button>
            </div>
          )}
          {c.uang && (uangToko || choice.uang?.sumber === 'toko') && (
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
                  <select value={choice.sewa?.kampus || ''} onChange={(e) => setCh({ ...ch, sewa: { hari: choice.sewa!.hari, kampus: e.target.value || null } })} data-testid="cfg-kampus">
                    <option value="">Tujuan lain / ambil sendiri (sewa {num(product.price)}, ongkir × 2)</option>
                    {tujuan.map((x) => <option key={x.nama} value={x.nama}>{x.nama} (sewa {num(tarifSewa(x, product))} + antar-jemput {num(x.antar)})</option>)}
                  </select>
                </label>
              </div>
              <span className="muted small">Wajib meninggalkan kartu identitas asli. Denda: bunga hilang {num(denda.bunga)}/kuntum, tripod {num(denda.tripod)}, papan rusak/hilang {num(denda.papan)}.</span>
            </div>
          )}
          <div className="sum cfg-sum" data-testid="cfg-rincian">
            {(c.uang || c.sewa || visibleParts(priced.parts).length > 0) && <div className="row"><span>{baseLabel(c, 'Harga varian')}</span><span>{num(priced.base)}</span></div>}
            {visibleParts(priced.parts).map(partRow).map((p, i) => <div key={i} className="row"><span>{p.label}</span><span>{p.value}</span></div>)}
            <div className="row total"><span>Harga satuan</span><b data-testid="cfg-harga">{rp(priced.unit)}</b></div>
          </div>
          <div className="cols">
            <label className="field"><span>Jumlah</span><input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} data-testid="cfg-qty" /></label>
            <label className="field"><span>Catatan item</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="warna, pita, dll" /></label>
          </div>
        </div>
      )}
      </div></div>
      {zoom && <PhotoZoom src={zoom} title={product?.name || title || ''} onClose={() => setZoom(null)} />}
      <div className="modal-foot btns">
        <button className="btn ghost" onClick={onCancel}>Batal</button>
        <button className="btn primary grow" disabled={!product || !!uangInvalid} data-testid="cfg-tambah"
          onClick={() => product && onAdd({ ...catalogItem(product, choice, qty, opts), ...(note.trim() ? { note: note.trim() } : {}) })}>
          {`${initial?.qty ? 'Simpan perubahan' : 'Tambah'}${priced ? ` · ${rp(priced.unit * qty)}` : ''}`}
        </button>
      </div>
    </div></div>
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
