// v1.11: gambar rincian pesanan (PNG) untuk konfirmasi ulang ke pelanggan sebelum transaksi disimpan.
// Tabel digambar ke <canvas> 1080 px agar format tidak berantakan di WhatsApp (teks biasa bergeser pada font berbeda).
// Bagikan: Android = lembar bagikan native (ThermalPrinter.shareImage); browser = Web Share bila bisa berbagi berkas,
// selain itu gambar disalin ke clipboard (bisa ditempel di WA Web/Desktop) dan diunduh.
import { db } from './db';
import { isNative } from './session';
import { getDeviceConfig, activeOutletId } from './store';
import { ThermalPrinter } from './print';
import { cartTotals } from './calc';
import { visibleParts } from './catalog';
import { fmtDateTime } from './format';
import type { OrderItem } from './types';
import { toast } from '../components/ui';

export interface ShareRow { name: string; qty: number; price: number; amount: number; subs?: string[] }
export interface ShareDoc {
  store: string;
  outlet?: string;
  contact?: string; // "WA 0851-8441-6864"
  title: string;
  status: string;
  at: string; // ISO
  customer?: string;
  rows: ShareRow[];
  summary: { label: string; value: string; strong?: boolean }[];
  info: { label: string; value: string }[];
  footer: string[];
}

const rpN = (n: number) => Math.round(n).toLocaleString('id-ID');
export const rpS = (n: number) => `Rp ${rpN(n)}`;

/** Nomor 08… dikelompokkan 4 digit agar mudah dibaca: 085184416864 → 0851-8441-6864. */
export function prettyPhone(p?: string) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 10 ? d.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3') : String(p || '');
}

/** Baris tabel dari isi keranjang (sub-baris = rincian add-on dan catatan item). */
export function rowsFromItems(items: OrderItem[]): ShareRow[] {
  return items.map((it) => ({
    name: it.name,
    qty: it.qty,
    price: it.price,
    amount: it.qty * it.price - (it.discount || 0),
    subs: [
      ...visibleParts(it.parts).map((p) => `${p.kind === 'kurang' ? '' : '+ '}${p.label}${p.amount ? ` ${rpN(p.amount)}` : p.kind === 'wajib' || p.kind === 'opsional' ? ' (gratis)' : ''}`),
      ...(it.discount ? [`potongan ${rpN(it.discount)}`] : []),
      ...(it.note ? [it.note] : []),
    ],
  }));
}

// ---------------- tata letak murni (diuji) ----------------
export type Measure = (text: string, font: string) => number;
export const W = 1080;
const PAD = 56;
const FONT = '"Plus Jakarta Sans", "Segoe UI", Roboto, Arial, sans-serif';
export const F = {
  store: `800 44px ${FONT}`, sub: `500 26px ${FONT}`, title: `800 34px ${FONT}`, small: `500 24px ${FONT}`,
  th: `700 24px ${FONT}`, td: `600 28px ${FONT}`, tsub: `500 23px ${FONT}`, total: `800 36px ${FONT}`, foot: `500 22px ${FONT}`,
};
export const COLOR = { plum: '#4a2545', ink: '#2b1d2a', ink2: '#6f6370', line: '#e5e2e4', paper: '#f7f3f5', white: '#ffffff', amber: '#a15c07', amberBg: '#fdf1dc' };
const COL = { item: PAD, qty: 640, price: 840, amount: W - PAD };

export type Op =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill: string; r?: number }
  | { t: 'text'; x: number; y: number; text: string; font: string; color: string; align?: 'left' | 'right' | 'center' }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width?: number };

/** Pecah teks per kata agar muat di lebar `max`. */
export function wrap(text: string, max: number, font: string, measure: Measure): string[] {
  const words = String(text).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next, font) <= max || !cur) cur = next;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

/** Susun gambar sebagai daftar operasi gambar; tinggi gambar mengikuti isi. */
export function layoutShare(doc: ShareDoc, measure: Measure): { height: number; ops: Op[]; texts: string[] } {
  const ops: Op[] = [];
  const texts: string[] = [];
  const text = (x: number, y: number, s: string, font: string, color: string = COLOR.ink, align: 'left' | 'right' | 'center' = 'left') => {
    ops.push({ t: 'text', x, y, text: s, font, color, align });
    texts.push(s);
  };
  let y = 0;
  // kop
  const headH = doc.outlet || doc.contact ? 150 : 110;
  ops.push({ t: 'rect', x: 0, y: 0, w: W, h: headH, fill: COLOR.plum });
  text(PAD, 66, doc.store, F.store, COLOR.white);
  if (doc.outlet || doc.contact) text(PAD, 112, [doc.outlet, doc.contact].filter(Boolean).join(' · '), F.sub, '#eadbe6');
  y = headH + 64;
  text(PAD, y, doc.title, F.title);
  const pillW = measure(doc.status, F.small) + 36;
  ops.push({ t: 'rect', x: W - PAD - pillW, y: y - 34, w: pillW, h: 46, fill: COLOR.amberBg, r: 23 });
  text(W - PAD - pillW / 2, y - 2, doc.status, F.small, COLOR.amber, 'center');
  y += 42;
  text(PAD, y, `${fmtDateTime(doc.at)} WIB${doc.customer ? ` · ${doc.customer}` : ''}`, F.small, COLOR.ink2);
  y += 40;
  // kepala tabel
  ops.push({ t: 'rect', x: PAD - 16, y, w: W - 2 * PAD + 32, h: 54, fill: COLOR.paper, r: 10 });
  y += 36;
  text(COL.item, y, 'Item', F.th, COLOR.ink2);
  text(COL.qty, y, 'Qty', F.th, COLOR.ink2, 'center');
  text(COL.price, y, 'Harga', F.th, COLOR.ink2, 'right');
  text(COL.amount, y, 'Jumlah', F.th, COLOR.ink2, 'right');
  y += 30;
  // baris
  doc.rows.forEach((r, i) => {
    y += 16;
    const lines = wrap(`${i + 1}. ${r.name}`, COL.qty - COL.item - 60, F.td, measure);
    y += 30;
    text(COL.qty, y, String(r.qty), F.td, COLOR.ink, 'center');
    text(COL.price, y, rpN(r.price), F.td, COLOR.ink, 'right');
    text(COL.amount, y, rpN(r.amount), F.td, COLOR.ink, 'right');
    lines.forEach((ln, k) => { if (k) y += 36; text(COL.item, y, ln, F.td); });
    for (const sub of r.subs || []) {
      for (const ln of wrap(sub, COL.price - COL.item - 140, F.tsub, measure)) { y += 32; text(COL.item + 28, y, ln, F.tsub, COLOR.ink2); }
    }
    y += 18;
    ops.push({ t: 'line', x1: PAD, y1: y, x2: W - PAD, y2: y, color: COLOR.line, width: 2 });
  });
  // ringkasan
  y += 12;
  for (const s of doc.summary) {
    y += s.strong ? 52 : 40;
    text(560, y, s.label, s.strong ? F.title : F.td, s.strong ? COLOR.ink : COLOR.ink2);
    text(COL.amount, y, s.value, s.strong ? F.total : F.td, COLOR.ink, 'right');
  }
  // keterangan
  if (doc.info.length) {
    y += 34;
    ops.push({ t: 'line', x1: PAD, y1: y, x2: W - PAD, y2: y, color: COLOR.line, width: 2 });
    for (const inf of doc.info) {
      y += 42;
      text(PAD, y, inf.label, F.small, COLOR.ink2);
      wrap(inf.value, W - 2 * PAD - 230, F.td, measure).forEach((ln, k) => { if (k) y += 36; text(PAD + 230, y, ln, F.td); });
    }
  }
  // penutup
  y += 40;
  ops.push({ t: 'rect', x: PAD - 16, y, w: W - 2 * PAD + 32, h: 30 + doc.footer.length * 32, fill: COLOR.paper, r: 12 });
  for (const ft of doc.footer) { y += 34; text(W / 2, y, ft, F.foot, COLOR.ink2, 'center'); }
  y += 44;
  return { height: Math.ceil(y), ops, texts };
}

// ---------------- render & bagikan ----------------
function canvasMeasure(): Measure {
  const c = document.createElement('canvas').getContext('2d')!;
  return (s, font) => { c.font = font; return c.measureText(s).width; };
}

export async function renderPng(doc: ShareDoc): Promise<{ blob: Blob; height: number; texts: string[] }> {
  try { await (document as any).fonts?.ready; } catch { /* abaikan */ }
  const { height, ops, texts } = layoutShare(doc, canvasMeasure());
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = COLOR.white;
  g.fillRect(0, 0, W, height);
  g.textBaseline = 'alphabetic';
  for (const op of ops) {
    if (op.t === 'rect') {
      g.fillStyle = op.fill;
      g.beginPath();
      if (op.r && typeof (g as any).roundRect === 'function') (g as any).roundRect(op.x, op.y, op.w, op.h, op.r);
      else g.rect(op.x, op.y, op.w, op.h);
      g.fill();
    } else if (op.t === 'line') {
      g.strokeStyle = op.color;
      g.lineWidth = op.width || 1;
      g.beginPath();
      g.moveTo(op.x1, op.y1);
      g.lineTo(op.x2, op.y2);
      g.stroke();
    } else {
      g.font = op.font;
      g.fillStyle = op.color;
      g.textAlign = op.align || 'left';
      g.fillText(op.text, op.x, op.y);
    }
  }
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Gambar gagal dibuat'))), 'image/png'));
  return { blob, height, texts };
}

const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

export type ShareOutcome = 'shared' | 'copied' | 'downloaded' | 'cancel';

export async function shareBlob(blob: Blob, name: string, text = ''): Promise<ShareOutcome> {
  if (isNative()) {
    await ThermalPrinter.shareImage({ data: await toBase64(blob), name, text });
    return 'shared';
  }
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as any;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], text }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancel'; }
  }
  let copied = false;
  try { await nav.clipboard.write([new (window as any).ClipboardItem({ 'image/png': blob })]); copied = true; } catch { /* clipboard gambar tidak didukung */ }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return copied ? 'copied' : 'downloaded';
}

/** v1.13: simpan berkas (template .xlsx, log .log): Android → lembar bagikan (simpan ke Drive/Files/WA); browser → unduhan. */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  if (isNative()) { await ThermalPrinter.shareImage({ data: await toBase64(blob), name, text: '' }); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Kop toko: nama toko, cabang aktif, nomor WA cabang. */
export async function storeHeader(outletId?: string) {
  const st = await db.settings.get('toko');
  const cfg = await getDeviceConfig();
  const out = await db.outlets.get(outletId || activeOutletId(cfg));
  const wa = out?.wa || out?.phone || st?.phone || '';
  return { store: st?.store_name || 'Kasir Buket', outlet: out?.name, contact: wa ? `WA ${prettyPhone(wa)}` : undefined };
}

export const SHARE_FOOTER = ['Mohon dicek kembali. Balas OK bila pesanan sudah sesuai.', 'Rincian ini belum merupakan bukti pembayaran.'];

/** Bagikan gambar; dalam mode uji (window.__KB_TEST__) hanya dicatat di window.__KB_SHARELOG__. */
export async function shareDoc(doc: ShareDoc): Promise<ShareOutcome> {
  const { blob, height, texts } = await renderPng(doc);
  const w = window as any;
  if (w.__KB_TEST__) {
    (w.__KB_SHARELOG__ ||= []).unshift({ width: W, height, bytes: blob.size, texts, png: await toBase64(blob) });
    return 'shared';
  }
  const name = `rincian-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.png`;
  return shareBlob(blob, name, `Rincian pesanan ${doc.store}`);
}

/** Dari panel keranjang: hanya item dan total (ongkir, diskon, DP diisi di layar Pembayaran). */
export async function shareCart(items: OrderItem[]) {
  const head = await storeHeader();
  const t = cartTotals(items);
  const doc: ShareDoc = {
    ...head, title: 'RINCIAN PESANAN', status: 'BELUM DIBAYAR', at: new Date().toISOString(), customer: undefined,
    rows: rowsFromItems(items),
    summary: [
      ...(t.item_discount ? [{ label: 'Subtotal', value: rpS(t.subtotal) }, { label: 'Potongan', value: `−${rpS(t.item_discount)}` }] : []),
      { label: 'Total', value: rpS(t.total), strong: true },
    ],
    info: [],
    footer: ['Belum termasuk ongkir bila diantar.', ...SHARE_FOOTER],
  };
  return notify(await shareDoc(doc));
}

export function notify(o: ShareOutcome) {
  const msg: Record<ShareOutcome, string> = {
    shared: 'Rincian siap dibagikan',
    copied: 'Gambar rincian disalin; tempel (Ctrl+V) di WhatsApp. Salinan juga diunduh.',
    downloaded: 'Gambar rincian diunduh; lampirkan di WhatsApp.',
    cancel: 'Batal dibagikan',
  };
  toast(msg[o], o === 'cancel' ? 'info' : 'ok');
  return o;
}

