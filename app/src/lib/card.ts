// v1.14: cetak kartu ucapan ukuran kartu nama 55 × 91 mm di atas template latar (3 slot, bisa diganti owner).
// Gambar disusun di canvas 300 DPI: 55 mm = 55 / 25,4 × 300 ≈ 650 px; 91 mm ≈ 1075 px. Teks ucapan diperkecil
// otomatis sampai muat di area teks template. Cetak: web = dialog cetak (@page 55 × 91 mm, margin 0);
// Android = layanan cetak Android (PDF satu halaman ukuran kartu, `ThermalPrinter.printImage`).
import { isNative } from './session';
import { ThermalPrinter } from './print';
import { saveFile } from './share';

export type CardFont = 'serif' | 'italic' | 'sans' | 'script';
export type CardOrientation = 'tegak' | 'mendatar';
export interface CardTemplate {
  id: 't1' | 't2' | 't3';
  name: string;
  image?: string; // data URL PNG/JPG hasil unggah owner (sudah dipotong ke ukuran kartu); kosong = desain bawaan
  orientation: CardOrientation;
  box: { top: number; bottom: number; side: number }; // margin area teks dalam % tinggi/lebar kartu
  font: CardFont;
  color: string;
  maxPt: number; // ukuran huruf maksimal (pt); diperkecil otomatis bila teks panjang
}
export interface CardSettings { templates?: Partial<CardTemplate>[]; default?: CardTemplate['id'] }

export const CARD_MM = { w: 55, h: 91 };
export const CARD_DPI = 300;
export const mmToPx = (mm: number, dpi = CARD_DPI) => Math.round((mm / 25.4) * dpi);
export const ptToPx = (pt: number, dpi = CARD_DPI) => (pt / 72) * dpi;
export const MIN_PT = 6;

export const FONT_LABEL: Record<CardFont, string> = { serif: 'Serif klasik', italic: 'Serif miring', sans: 'Sans modern', script: 'Tulisan tangan' };
export const FONT_CSS: Record<CardFont, string> = {
  serif: `"Georgia", "Times New Roman", "Noto Serif", serif`,
  italic: `italic "Georgia", "Times New Roman", "Noto Serif", serif`,
  sans: `"Plus Jakarta Sans", "Segoe UI", Roboto, sans-serif`,
  script: `"Segoe Script", "Brush Script MT", "Dancing Script", cursive`,
};

export const DEFAULT_CARD_TEMPLATES: CardTemplate[] = [
  { id: 't1', name: 'Klasik', orientation: 'tegak', box: { top: 20, bottom: 20, side: 13 }, font: 'serif', color: '#3b1f36', maxPt: 13 },
  { id: 't2', name: 'Bunga', orientation: 'tegak', box: { top: 24, bottom: 24, side: 14 }, font: 'italic', color: '#7a2a4a', maxPt: 13 },
  { id: 't3', name: 'Elegan', orientation: 'tegak', box: { top: 19, bottom: 19, side: 14 }, font: 'serif', color: '#f1dfb1', maxPt: 12 },
];

/** Template efektif per slot: isian owner (settings id "kartu") di atas bawaan. */
export function cardTemplates(s?: CardSettings | null): CardTemplate[] {
  return DEFAULT_CARD_TEMPLATES.map((d) => {
    const o = (s?.templates || []).find((t) => t?.id === d.id) || {};
    return { ...d, ...o, id: d.id, box: { ...d.box, ...(o.box || {}) } };
  });
}

export const cardSizeMm = (t: Pick<CardTemplate, 'orientation'>) => (t.orientation === 'mendatar' ? { w: CARD_MM.h, h: CARD_MM.w } : { w: CARD_MM.w, h: CARD_MM.h });

/**
 * Susun teks ucapan (murni, diuji): pecah per paragraf (baris baru), bungkus per kata, kata terlalu panjang dipecah per huruf.
 * Ukuran huruf dicari dari maxPx turun ke minPx (langkah 1 px) sampai Σ baris × tinggi baris ≤ tinggi area.
 * `measure(px, s)` = lebar teks s pada ukuran px.
 */
export function layoutCardText(text: string, boxW: number, boxH: number, measure: (px: number, s: string) => number, opt: { maxPx: number; minPx: number; lineHeight?: number }) {
  const lh = opt.lineHeight ?? 1.32;
  const paras = String(text || '').replace(/\r/g, '').split('\n').map((p) => p.replace(/\s+/g, ' ').trim());
  const wrap = (px: number) => {
    const lines: string[] = [];
    for (const p of paras) {
      if (!p) { lines.push(''); continue; }
      let cur = '';
      for (const word of p.split(' ')) {
        const next = cur ? `${cur} ${word}` : word;
        if (measure(px, next) <= boxW) { cur = next; continue; }
        if (cur) lines.push(cur);
        if (measure(px, word) <= boxW) { cur = word; continue; }
        // kata lebih lebar dari area: pecah per huruf
        let part = '';
        for (const ch of word) {
          if (measure(px, part + ch) > boxW && part) { lines.push(part); part = ch; } else part += ch;
        }
        cur = part;
      }
      lines.push(cur);
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    while (lines.length && !lines[0]) lines.shift();
    return lines;
  };
  for (let px = Math.floor(opt.maxPx); px >= opt.minPx; px--) {
    const lines = wrap(px);
    if (lines.length * px * lh <= boxH) return { px, lines, lineHeight: px * lh, fits: true };
  }
  const lines = wrap(opt.minPx);
  return { px: opt.minPx, lines, lineHeight: opt.minPx * lh, fits: false };
}

// ---------------- gambar (canvas) ----------------
const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Gambar template tidak bisa dibuka')); i.src = src; });

function flower(g: CanvasRenderingContext2D, x: number, y: number, r: number, petal: string, center: string, rot = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = petal;
  for (let k = 0; k < 5; k++) {
    g.rotate((Math.PI * 2) / 5);
    g.beginPath();
    g.ellipse(0, -r * 0.62, r * 0.42, r * 0.62, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = center;
  g.beginPath();
  g.arc(0, 0, r * 0.26, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
function leaf(g: CanvasRenderingContext2D, x: number, y: number, len: number, rot: number, color: string) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(len / 2, 0, len / 2, len / 5, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Desain latar bawaan (tanpa berkas gambar), digambar sesuai ukuran kartu. */
function drawDefault(g: CanvasRenderingContext2D, id: CardTemplate['id'], W: number, H: number) {
  const u = Math.min(W, H) / 650; // satuan relatif terhadap sisi pendek 650 px
  if (id === 't1') {
    g.fillStyle = '#fbf7f1'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#4a2545'; g.lineWidth = 3 * u; g.strokeRect(30 * u, 30 * u, W - 60 * u, H - 60 * u);
    g.lineWidth = 1.2 * u; g.strokeRect(42 * u, 42 * u, W - 84 * u, H - 84 * u);
    flower(g, W / 2, 105 * u, 30 * u, '#c98aa4', '#4a2545');
    leaf(g, W / 2 + 26 * u, 112 * u, 44 * u, 0.25, '#6f8f6a'); leaf(g, W / 2 - 26 * u, 112 * u, 44 * u, Math.PI - 0.25, '#6f8f6a');
    g.strokeStyle = '#c98aa4'; g.lineWidth = 2 * u;
    g.beginPath(); g.moveTo(W / 2 - 70 * u, H - 105 * u); g.lineTo(W / 2 + 70 * u, H - 105 * u); g.stroke();
  } else if (id === 't2') {
    g.fillStyle = '#fdeef2'; g.fillRect(0, 0, W, H);
    const corners: [number, number, number][] = [[0, 0, 0.3], [W, 0, 1.2], [0, H, -0.6], [W, H, 2.4]];
    for (const [cx, cy, r0] of corners) {
      const dx = cx ? -1 : 1, dy = cy ? -1 : 1;
      leaf(g, cx + dx * 40 * u, cy + dy * 120 * u, 90 * u, dy > 0 ? 1.2 : -1.2, '#8fb08a');
      leaf(g, cx + dx * 120 * u, cy + dy * 40 * u, 90 * u, dx > 0 ? 0.1 : Math.PI - 0.1, '#8fb08a');
      flower(g, cx + dx * 70 * u, cy + dy * 70 * u, 64 * u, '#e59ab4', '#b8436d', r0);
      flower(g, cx + dx * 150 * u, cy + dy * 40 * u, 34 * u, '#f6c3d2', '#d97a9b', r0 + 0.5);
      flower(g, cx + dx * 40 * u, cy + dy * 155 * u, 30 * u, '#f6c3d2', '#d97a9b', r0 + 1);
    }
  } else {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#4a2545'); gr.addColorStop(1, '#2b1d2a');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#d4b26a'; g.lineWidth = 2.5 * u; g.strokeRect(34 * u, 34 * u, W - 68 * u, H - 68 * u);
    for (const [x, y] of [[34, 34], [W / u - 34, 34], [34, H / u - 34], [W / u - 34, H / u - 34]]) {
      g.fillStyle = '#d4b26a';
      g.save(); g.translate(x * u, y * u); g.rotate(Math.PI / 4); g.fillRect(-9 * u, -9 * u, 18 * u, 18 * u); g.restore();
    }
    flower(g, W / 2, 110 * u, 26 * u, '#d4b26a', '#4a2545');
  }
}

/** Kartu siap cetak di canvas 300 DPI. `scale` < 1 untuk pratinjau kecil. */
export async function renderCard(tpl: CardTemplate, text: string, opt: { scale?: number; ptOverride?: number } = {}): Promise<HTMLCanvasElement> {
  const mm = cardSizeMm(tpl);
  const s = opt.scale ?? 1;
  const W = Math.round(mmToPx(mm.w) * s), H = Math.round(mmToPx(mm.h) * s);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  if (tpl.image) {
    const img = await loadImg(tpl.image);
    const k = Math.max(W / img.width, H / img.height); // cover
    g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
  } else drawDefault(g, tpl.id, W, H);
  try { await document.fonts?.load(`${Math.round(ptToPx(12) * s)}px ${FONT_CSS[tpl.font].replace(/^italic /, '')}`); } catch { /* font sistem */ }
  const bx = (W * tpl.box.side) / 100, by = (H * tpl.box.top) / 100;
  const bw = W - 2 * bx, bh = H - by - (H * tpl.box.bottom) / 100;
  const font = (px: number) => (tpl.font === 'italic' ? `italic ${px}px ${FONT_CSS.italic.replace(/^italic /, '')}` : `${px}px ${FONT_CSS[tpl.font]}`);
  const measure = (px: number, str: string) => { g.font = font(px); return g.measureText(str).width; };
  const maxPx = ptToPx(opt.ptOverride || tpl.maxPt) * s;
  const lay = layoutCardText(text, bw, bh, measure, { maxPx, minPx: Math.max(8, ptToPx(MIN_PT) * s), lineHeight: tpl.font === 'script' ? 1.45 : 1.32 });
  g.font = font(lay.px);
  g.fillStyle = tpl.color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const total = lay.lines.length * lay.lineHeight;
  let y = by + (bh - total) / 2 + lay.lineHeight / 2;
  for (const line of lay.lines) { g.fillText(line, W / 2, y); y += lay.lineHeight; }
  return c;
}

/** Luminans relatif rata-rata (0 = hitam, 1 = putih) dari piksel RGBA: L = 0,2126 R + 0,7152 G + 0,0722 B. */
export function meanLuminance(rgba: ArrayLike<number>): number {
  let sum = 0, n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 16) { sum += (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255; n++; }
  return n ? sum / n : 1;
}
/** Warna teks yang terbaca di atas latar: latar terang (L ≥ 0,5) → teks gelap, latar gelap → teks terang. */
export const textColorFor = (lum: number) => (lum >= 0.5 ? '#3b1f36' : '#fdf6e8');

/** Potong gambar unggahan owner ke ukuran kartu (cover, tengah) pada 300 DPI, JPEG; warna teks disarankan dari area teks. */
export async function cropToCard(file: File, orientation: CardOrientation, box = DEFAULT_CARD_TEMPLATES[0].box): Promise<{ image: string; color: string }> {
  const mm = cardSizeMm({ orientation });
  const W = mmToPx(mm.w), H = mmToPx(mm.h);
  const bmp = await createImageBitmap(file);
  const k = Math.max(W / bmp.width, H / bmp.height);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.drawImage(bmp, (W - bmp.width * k) / 2, (H - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
  const x = Math.round((W * box.side) / 100), y = Math.round((H * box.top) / 100);
  const area = g.getImageData(x, y, Math.max(1, W - 2 * x), Math.max(1, H - y - Math.round((H * box.bottom) / 100))).data;
  return { image: c.toDataURL('image/jpeg', 0.88), color: textColorFor(meanLuminance(area)) };
}

/** Orientasi otomatis dari rasio gambar unggahan (lebar > tinggi = mendatar). */
export async function guessOrientation(file: File): Promise<CardOrientation> {
  const b = await createImageBitmap(file);
  return b.width > b.height ? 'mendatar' : 'tegak';
}

const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar'))), 'image/png'));

export interface CardPrintLog { at: string; template: string; text: string; mm: { w: number; h: number }; width: number; height: number; px: number; png: string }

/** Cetak kartu: mode uji dicatat di window.__KB_CARDLOG__; Android lewat layanan cetak; web lewat dialog cetak. */
export async function printCard(tpl: CardTemplate, text: string, canvas: HTMLCanvasElement): Promise<'printed' | 'logged'> {
  const mm = cardSizeMm(tpl);
  const w = window as any;
  if (w.__KB_TEST__) {
    (w.__KB_CARDLOG__ ||= []).unshift({ at: new Date().toISOString(), template: tpl.id, text, mm, width: canvas.width, height: canvas.height, px: 0, png: canvas.toDataURL('image/png').split(',')[1] } satisfies CardPrintLog);
    return 'logged';
  }
  if (isNative()) {
    await ThermalPrinter.printImage({ data: canvas.toDataURL('image/png').split(',')[1], name: 'Kartu ucapan', widthMm: mm.w, heightMm: mm.h });
    return 'printed';
  }
  const url = URL.createObjectURL(await canvasBlob(canvas));
  await new Promise<void>((resolve) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(f);
    const d = f.contentWindow!.document;
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><title>Kartu ucapan</title><style>
      @page { size: ${mm.w}mm ${mm.h}mm; margin: 0 }
      html, body { margin: 0; padding: 0 }
      img { display: block; width: ${mm.w}mm; height: ${mm.h}mm }
    </style></head><body><img src="${url}"></body></html>`);
    d.close();
    const img = d.querySelector('img')!;
    const go = () => setTimeout(() => {
      try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { /* abaikan */ }
      setTimeout(() => { f.remove(); URL.revokeObjectURL(url); resolve(); }, 1000);
    }, 100);
    if (img.complete) go(); else img.onload = go;
  });
  return 'printed';
}

/** Simpan/bagikan gambar kartu (PNG 300 DPI) untuk dicetak di tempat lain. */
export async function saveCardImage(canvas: HTMLCanvasElement, name = 'kartu-ucapan.png') {
  await saveFile(await canvasBlob(canvas), name);
}
