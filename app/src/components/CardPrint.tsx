// v1.14: cetak kartu ucapan 55 × 91 mm dari Produksi (kolom Siap diambil/antar) dan pengaturan 3 template latar (owner).
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { save } from '../lib/store';
import { cardSizeMm, cardTemplates, cropToCard, FONT_LABEL, guessOrientation, POLOS, printCard, renderCard, saveCardImage, type CardFont, type CardSettings, type CardTemplate } from '../lib/card';
import { Field, Modal, Seg, toast } from './ui';
import { Icon } from './icons';
import type { Order } from '../lib/types';

/** Pengaturan kartu disimpan di koleksi settings, ID "kartu" (terpisah dari "toko" agar gambar tidak ikut setiap perubahan toko). */
export function useCardSettings(): CardSettings | null | undefined {
  return useLiveQuery(async () => ((await db.settings.get('kartu')) as unknown as CardSettings) ?? null, []);
}

function CardCanvas({ tpl, text, scale, ptOverride, onReady, testid }: { tpl: CardTemplate; text: string; scale: number; ptOverride?: number; onReady?: (c: HTMLCanvasElement) => void; testid?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    renderCard(tpl, text, { scale, ptOverride }).then((c) => { if (!alive) return; setSrc(c.toDataURL('image/png')); onReady?.(c); }).catch((e) => toast((e as Error).message, 'err'));
    return () => { alive = false; };
  }, [tpl, text, scale, ptOverride]); // eslint-disable-line
  const mm = cardSizeMm(tpl);
  return <div className={`card-prev ${tpl.orientation}`} style={{ aspectRatio: `${mm.w} / ${mm.h}` }} data-testid={testid}>{src && <img src={src} alt={`Kartu ${tpl.name}`} />}</div>;
}

export function CardPrintModal({ order, onClose }: { order: Pick<Order, 'no' | 'card_message'>; onClose: () => void }) {
  const cs = useCardSettings();
  const tpls = [...cardTemplates(cs), POLOS];
  const [sel, setSel] = useState<CardTemplate['id'] | null>(null);
  const [pt, setPt] = useState<number | null>(null); // null = otomatis
  const [busy, setBusy] = useState(false);
  const full = useRef<HTMLCanvasElement | null>(null);
  const id = sel || cs?.default || 't1';
  const tpl = tpls.find((t) => t.id === id) || tpls[0];
  const text = order.card_message || '';
  async function canvas() { return renderCard(tpl, text, { ptOverride: pt ?? undefined }); }
  async function print() {
    setBusy(true);
    try {
      const c = await canvas();
      full.current = c;
      const r = await printCard(tpl, text, c, pt ?? undefined);
      if (r === 'logged') toast('Kartu ucapan dicetak (mode uji)');
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function saveImg() {
    setBusy(true);
    try { await saveCardImage(await canvas(), `kartu-${order.no}.png`); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  if (cs === undefined) return null;
  const mm = cardSizeMm(tpl);
  return (
    <Modal title={`Print ucapan · #${order.no.split('-').pop()}`} onClose={onClose} wide
      footer={<>
        <button className="btn" onClick={saveImg} disabled={busy} data-testid="kartu-simpan"><Icon name="download" size={18} />Simpan gambar</button>
        <button className="btn primary grow" onClick={print} disabled={busy || !text.trim()} data-testid="kartu-print"><Icon name="print" size={18} />{busy ? 'Menyiapkan…' : `Print kartu ${mm.w} × ${mm.h} mm`}</button>
      </>}>
      <div className="card-print" data-testid="kartu-modal">
        <div className="card-print-main">
          <CardCanvas tpl={tpl} text={text} scale={0.6} ptOverride={pt ?? undefined} testid="kartu-pratinjau" />
        </div>
        <div className="stack">
          <Field group label="Template latar">
            <div className="card-tpls" role="radiogroup">
              {tpls.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={t.id === id} className={t.id === id ? 'on' : ''} onClick={() => setSel(t.id)} data-testid={`kartu-tpl-${t.id}`}>
                  <CardCanvas tpl={t} text={text} scale={0.18} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </Field>
          <Field group label="Ukuran huruf">
            <div className="cols">
              <Seg value={pt === null ? 'auto' : 'manual'} onChange={(v) => setPt(v === 'auto' ? null : tpl.maxPt)} options={[{ value: 'auto', label: 'Otomatis' }, { value: 'manual', label: 'Atur' }]} />
              {pt !== null && <input type="range" min={6} max={24} step={0.5} value={pt} onChange={(e) => setPt(Number(e.target.value))} aria-label="Ukuran huruf (pt)" />}
            </div>
            <span className="field-hint">{pt === null ? `Maksimal ${tpl.maxPt} pt, diperkecil otomatis sampai muat` : `${pt} pt (teks bisa terpotong bila terlalu besar)`}</span>
          </Field>
          <div className="note small">
            <b>Ucapan:</b> “{text || '(kosong)'}”
            <div className="muted">Ubah teks lewat tombol <b>Edit kartu &amp; catatan</b>.</div>
          </div>
          <p className="muted small">Kertas kartu {mm.w} × {mm.h} mm ({tpl.orientation}). Di dialog cetak: ukuran kertas sesuai kartu (atau ukuran khusus {mm.w} × {mm.h} mm), margin <b>Tidak ada</b>, skala <b>100%</b>. Tidak ada printer kartu? <b>Simpan gambar</b> (PNG 300 DPI) lalu cetak di tempat percetakan.</p>
        </div>
      </div>
    </Modal>
  );
}

const SAMPLE = 'Happy graduation, Rina!\nSemoga ilmunya bermanfaat dan sukses selalu.\n\nDari: Keluarga';

/** Pengaturan › Kartu ucapan (owner): ganti gambar latar, orientasi, area teks, huruf, warna, ukuran maksimal. */
export function CardTemplatesTab() {
  const cs = useCardSettings();
  const [list, setList] = useState<CardTemplate[] | null>(null);
  const [def, setDef] = useState<CardTemplate['id']>('t1');
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (cs !== undefined && !list) { setList(cardTemplates(cs)); setDef(cs?.default || 't1'); } }, [cs]); // eslint-disable-line
  if (!list) return null;
  const upd = (id: string, p: Partial<CardTemplate>) => { setList(list.map((t) => (t.id === id ? { ...t, ...p, box: { ...t.box, ...(p.box || {}) } } : t))); setDirty(true); };
  async function upload(t: CardTemplate, file?: File) {
    if (!file) return;
    try {
      const orientation = await guessOrientation(file);
      const r = await cropToCard(file, orientation, t.box);
      upd(t.id, { image: r.image, orientation, color: r.color });
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function persist() {
    await save('settings', 'kartu', { templates: list, default: def } as never);
    setDirty(false);
    toast('Template kartu ucapan disimpan');
  }
  return (
    <div className="stack" data-testid="kartu-pengaturan">
      <p className="muted small">Tiga template latar kartu ucapan ukuran kartu nama 55 × 91 mm. Unggah gambar PNG/JPG desain sendiri (dipotong otomatis ke ukuran kartu, 300 DPI): ukuran ideal 650 × 1075 px (tegak) atau 1075 × 650 px (mendatar), area tengah dikosongkan untuk teks. Tombol <b>Print ucapan</b> ada di Produksi, kolom Siap diambil/antar.</p>
      <div className="card-tpl-grid">
        {list.map((t) => (
          <section key={t.id} className="card" data-testid={`kartu-slot-${t.id}`}>
            <div className="row"><input value={t.name} onChange={(e) => upd(t.id, { name: e.target.value })} aria-label="Nama template" /><label className="check"><input type="radio" name="kartu-default" checked={def === t.id} onChange={() => { setDef(t.id); setDirty(true); }} /> Bawaan</label></div>
            <CardCanvas tpl={t} text={SAMPLE} scale={0.4} />
            <div className="btns">
              <label className="btn small">{t.image ? 'Ganti gambar' : 'Unggah gambar'}<input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { upload(t, e.target.files?.[0]); e.target.value = ''; }} data-testid={`kartu-unggah-${t.id}`} /></label>
              {t.image && <button className="btn small ghost" onClick={() => upd(t.id, { image: undefined })}>Pakai desain bawaan</button>}
            </div>
            <Field group label="Orientasi"><Seg value={t.orientation} onChange={(orientation) => upd(t.id, { orientation })} options={[{ value: 'tegak', label: 'Tegak 55 × 91' }, { value: 'mendatar', label: 'Mendatar 91 × 55' }]} /></Field>
            <div className="cols3">
              <Field label="Teks dari atas (%)"><input type="number" min={0} max={45} value={t.box.top} onChange={(e) => upd(t.id, { box: { ...t.box, top: Math.max(0, Math.min(45, Number(e.target.value) || 0)) } })} /></Field>
              <Field label="Dari bawah (%)"><input type="number" min={0} max={45} value={t.box.bottom} onChange={(e) => upd(t.id, { box: { ...t.box, bottom: Math.max(0, Math.min(45, Number(e.target.value) || 0)) } })} /></Field>
              <Field label="Kiri-kanan (%)"><input type="number" min={0} max={40} value={t.box.side} onChange={(e) => upd(t.id, { box: { ...t.box, side: Math.max(0, Math.min(40, Number(e.target.value) || 0)) } })} /></Field>
            </div>
            <div className="cols3">
              <Field label="Huruf"><select value={t.font} onChange={(e) => upd(t.id, { font: e.target.value as CardFont })}>{(Object.keys(FONT_LABEL) as CardFont[]).map((f) => <option key={f} value={f}>{FONT_LABEL[f]}</option>)}</select></Field>
              <Field label="Warna"><input type="color" value={t.color} onChange={(e) => upd(t.id, { color: e.target.value })} /></Field>
              <Field label="Maks. (pt)"><input type="number" min={6} max={28} step={0.5} value={t.maxPt} onChange={(e) => upd(t.id, { maxPt: Math.max(6, Math.min(28, Number(e.target.value) || 12)) })} /></Field>
            </div>
          </section>
        ))}
      </div>
      <div className="btns"><button className="btn primary" disabled={!dirty} onClick={persist} data-testid="kartu-simpan-template">Simpan template</button></div>
    </div>
  );
}
