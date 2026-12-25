import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/session';
import { resizePhoto } from '../lib/photo';
import { Field, Modal, toast } from './ui';

interface IgPhoto { count: number; index: number; data: string }

/** v1.24: dua sumber foto produk: berkas dari perangkat atau tautan postingan Instagram publik. Hasil = data URL 4:5. */
export function PhotoSource({ inputId, has, disabled, onPhoto, onOpen }: { inputId?: string; has: boolean; disabled?: boolean; onPhoto: (photo: string) => void | Promise<void>; onOpen?: (open: boolean) => void }) {
  const [ig, setOpen] = useState(false);
  const setIg = (open: boolean) => { setOpen(open); onOpen?.(open); };
  return (
    <div className="photo-source">
      <label className={`btn small ${disabled ? 'disabled' : ''}`} data-testid="foto-upload">{has ? 'Ganti: upload file' : 'Upload file'}
        <input id={inputId} type="file" accept="image/*" hidden disabled={disabled} onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try { await onPhoto(await resizePhoto(file)); } catch { toast('Foto tidak bisa dibaca. Pakai berkas JPG atau PNG.', 'err'); }
        }} />
      </label>
      <button type="button" className="btn small" disabled={disabled} onClick={() => setIg(true)} data-testid="foto-instagram">Link Instagram</button>
      {ig && createPortal(<InstagramPicker onClose={() => setIg(false)} onPhoto={onPhoto} />, document.body)}
    </div>
  );
}

function InstagramPicker({ onClose, onPhoto }: { onClose: () => void; onPhoto: (photo: string) => void | Promise<void> }) {
  const [url, setUrl] = useState('');
  const [got, setGot] = useState<{ count: number; index: number; photo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function ambil(index?: number) {
    if (busy || !url.trim()) return;
    setBusy(true); setErr('');
    try {
      const r = await api<IgPhoto>('/api/photo/instagram', { body: { url: url.trim(), index }, timeout: 30000 });
      setGot({ count: r.count, index: r.index, photo: await resizePhoto(await (await fetch(r.data)).blob()) });
    } catch (e) { setGot(null); setErr((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Modal title="Foto dari Instagram" onClose={onClose}
      footer={<button className="btn primary grow" disabled={!got || busy} data-testid="ig-pakai"
        onClick={async () => { await onPhoto(got!.photo); onClose(); }}>Pakai foto ini</button>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void ambil(); }}>
        <Field label="Link postingan" hint="Di Instagram: ketuk Bagikan › Salin tautan. Akun harus publik; pakai foto milik toko atau yang sudah diizinkan.">
          <input type="url" inputMode="url" autoComplete="off" value={url} onChange={(e) => { setUrl(e.target.value); setGot(null); setErr(''); }} placeholder="https://www.instagram.com/p/…" data-testid="ig-url" />
        </Field>
        <button className="btn" disabled={busy || !url.trim()} data-testid="ig-ambil">{busy ? 'Mengambil foto…' : 'Ambil foto'}</button>
        {err && <div className="note warn small" data-testid="ig-galat">{err}</div>}
        {got && <>
          {got.count > 1 && <div className="chips small" role="group" aria-label="Pilih foto">
            {Array.from({ length: got.count }, (_, i) => <button type="button" key={i} className={i === got.index ? 'on' : ''} disabled={busy} onClick={() => ambil(i)}>Foto {i + 1}</button>)}
          </div>}
          <img className="ig-preview" src={got.photo} alt="Pratinjau foto produk, rasio 4:5" data-testid="ig-preview" />
        </>}
      </form>
    </Modal>
  );
}
