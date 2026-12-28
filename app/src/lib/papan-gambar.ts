// v1.28: gambar ucapan papan (lembar A4 siap cetak dan pratinjau papan) dari tata letak `papan.ts`. Huruf berlisensi OFL (@fontsource).
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url';
import kaushan from '@fontsource/kaushan-script/files/kaushan-script-latin-400-normal.woff2?url';
import bevan from '@fontsource/bevan/files/bevan-latin-400-normal.woff2?url';
import vibes from '@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url';
import playfair from '@fontsource/playfair-display/files/playfair-display-latin-900-normal.woff2?url';
import cinzel from '@fontsource/cinzel/files/cinzel-latin-800-normal.woff2?url';
import { drawDefault } from './card';
import { A4, bulatKecil, HURUF, PAPAN, type Font, type HurufId, type LatarId, type Letak, type Papan, type Tata, type Ukur } from './papan';

const BERKAS: Record<Font, string> = { pacifico, kaushan, bevan, vibes, playfair, cinzel };
export const LATAR: Record<LatarId, { label: string; dasar: string; teks: string }> = {
  transparan: { label: 'Transparan', dasar: '', teks: '#000000' }, t1: { label: 'Klasik', dasar: '#fbf7f1', teks: '#3b1f36' },
  t2: { label: 'Bunga', dasar: '#fdeef2', teks: '#7a2a4a' }, t3: { label: 'Elegan', dasar: '#4a2545', teks: '#f1dfb1' },
};
const siap = new Map<Font, Promise<unknown>>();
export const muatHuruf = (id: HurufId) => Promise.all([...new Set(Object.values(HURUF[id]).slice(1) as Font[])].map((f) => {
  if (!siap.has(f)) siap.set(f, new FontFace(`kb-${f}`, `url(${BERKAS[f]})`).load().then((x) => document.fonts.add(x)));
  return siap.get(f)!;
}));
const kanvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
let alat: CanvasRenderingContext2D | null = null;
const tersimpan = new Map<string, { w: number; a: number; d: number; kiri: number }>();
/** Ukuran tinta sebenarnya per 1 em (bukan kotak huruf), agar kertas tidak terbuang. */
function ukurTinta(f: Font, t: string) {
  const k = `${f}|${t}`;
  if (!tersimpan.has(k)) {
    alat ||= kanvas(8, 8).getContext('2d')!;
    alat.font = `200px "kb-${f}"`;
    const m = alat.measureText(t);
    tersimpan.set(k, { w: (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) / 200, a: m.actualBoundingBoxAscent / 200, d: m.actualBoundingBoxDescent / 200, kiri: m.actualBoundingBoxLeft / 200 });
  }
  return tersimpan.get(k)!;
}
export const ukurHuruf: Ukur = ukurTinta;

function tulis(g: CanvasRenderingContext2D, t: Tata, l: Pick<Letak, 'i' | 'x' | 'y' | 'w' | 'h' | 'putar'>, warna: string) { // satuan mm
  const b = t.baris[l.i], m = ukurTinta(b.font, b.teks), em = t.em * b.k;
  g.save();
  g.translate(l.x, l.y);
  if (l.putar) { g.translate(l.w, 0); g.rotate(Math.PI / 2); }
  g.scale(em / 200, em / 200);
  g.fillStyle = warna; g.font = `200px "kb-${b.font}"`; g.textBaseline = 'alphabetic';
  g.fillText(b.teks, m.kiri * 200, m.a * 200);
  g.restore();
}
function latar(g: CanvasRenderingContext2D, id: LatarId, x: number, y: number, W: number, H: number, k: number) { // desain dihitung per piksel, lalu ditempel dalam mm
  const a = kanvas(W * k, H * k);
  drawDefault(a.getContext('2d')!, id as 't1', a.width, a.height);
  g.drawImage(a, x, y, W, H);
}
const kotak = (g: CanvasRenderingContext2D, l: { x: number; y: number; w: number; h: number }, m: number) => { g.beginPath(); g.roundRect(l.x - m, l.y - m, l.w + 2 * m, l.h + 2 * m, 1.5); };

/** Satu lembar A4. `tegak` = putar lembar mendatar agar sesuai arah kertas di printer. */
export function gambarLembar(p: Papan, t: Tata, n: number, dpi: number, tegak = false): HTMLCanvasElement {
  const k = dpi / 25.4, W = t.mendatar ? A4.h : A4.w, H = t.mendatar ? A4.w : A4.h, L = LATAR[p.latar] || LATAR.transparan, b = PAPAN[p.papan];
  const c = kanvas((tegak && t.mendatar ? H : W) * k, (tegak && t.mendatar ? W : H) * k), g = c.getContext('2d')!;
  if (tegak && t.mendatar) {
    const isi = gambarLembar(p, t, n, dpi);
    g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(isi, 0, 0);
    return c;
  }
  const garis = () => { g.strokeStyle = '#b9b9b9'; g.lineWidth = 0.2; g.setLineDash([1.5, 1.5]); g.stroke(); g.setLineDash([]); };
  g.scale(k, k);
  if (p.cara === 'utuh') {
    const bulat = bulatKecil(p.papan);
    if (bulat) { g.beginPath(); g.arc(W / 2, H / 2, b.w / 2, 0, Math.PI * 2); g.save(); g.clip(); }
    if (L.dasar) latar(g, p.latar, (W - (bulat ? b.w : W)) / 2, (H - (bulat ? b.w : H)) / 2, bulat ? b.w : W, bulat ? b.w : H, k);
    if (bulat) { g.restore(); g.beginPath(); g.arc(W / 2, H / 2, b.w / 2, 0, Math.PI * 2); garis(); }
  }
  for (const l of t.lembar[n]) {
    if (p.cara === 'potong') { kotak(g, l, 1.8); if (L.dasar) { g.fillStyle = L.dasar; g.fill(); } else garis(); }
    tulis(g, t, l, L.teks);
  }
  return c;
}

/** Pratinjau komposisi jadi di papan, sesuai skala. */
export function gambarPapan(p: Papan, t: Tata, lebar: number): HTMLCanvasElement {
  const b = PAPAN[p.papan], k = lebar / Math.max(b.w, b.h), c = kanvas(b.w * k, b.h * k), g = c.getContext('2d')!, L = LATAR[p.latar] || LATAR.transparan;
  g.scale(k, k);
  g.beginPath(); if (b.bulat) g.arc(b.w / 2, b.h / 2, b.w / 2 - 1, 0, Math.PI * 2); else g.roundRect(1, 1, b.w - 2, b.h - 2, 12);
  g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#cfc6cd'; g.lineWidth = 2 / k; g.stroke();
  if (p.cara === 'utuh' && L.dasar) {
    const s = bulatKecil(p.papan) ? b.w : 0, W = s || (t.mendatar ? A4.h : A4.w), H = s || (t.mendatar ? A4.w : A4.h);
    g.save(); g.clip(); latar(g, p.latar, (b.w - W) / 2, (b.h - H) / 2, W, H, k); g.restore();
  }
  const y0 = b.bulat || p.cara === 'utuh' ? (b.h - t.tumpuk.h) / 2 : b.h * 0.05 + (b.h * 0.8 - t.tumpuk.h) / 2; // papan persegi: bunga di bawah
  t.baris.forEach((x, i) => {
    const m = ukurTinta(x.font, x.teks), em = t.em * x.k, w = m.w * em, h = (m.a + m.d) * em, l = { i, x: (b.w - w) / 2, y: y0 + t.tumpuk.y[i], w, h, putar: false };
    if (p.cara === 'potong' && L.dasar) { kotak(g, l, 1.8); g.fillStyle = L.dasar; g.fill(); }
    tulis(g, t, l, L.teks);
  });
  return c;
}
