// v1.28: ucapan papan akrilik. Murni (tanpa layar): teks → potongan per baris → susunan terpadat di lembar A4 + komposisi di papan.
// Satuan mm. Ukuran huruf dicari sebesar mungkin sehingga semua potongan muat di lembar yang dipilih DAN komposisinya muat di papan.
export interface PapanTeks { ucapan: string; acara: string; nama: string; dari: string }
export type HurufId = 'meriah' | 'elegan' | 'tegas';
export type LatarId = 'transparan' | 't1' | 't2' | 't3';
export type PapanId = '15' | '25' | '50x80' | '80x50';
export interface PapanOpsi { huruf: HurufId; latar: LatarId; cara: 'potong' | 'utuh'; lembar: number; papan: PapanId; watermark: boolean }
export type Papan = PapanTeks & PapanOpsi;
export type Font = 'pacifico' | 'kaushan' | 'bevan' | 'vibes' | 'playfair' | 'cinzel';
export type Peran = 'ucapan' | 'acara' | 'nama' | 'dari' | 'tanda';
export type Ukur = (f: Font, teks: string) => { w: number; a: number; d: number }; // per 1 em: lebar, naik, turun

export const WATERMARK = '@buketstabatlangkat';
/** Paling banyak 3 kombinasi; tiap kombinasi paling banyak 3 jenis huruf. `nama` juga dipakai untuk kata kecil (Atas, From, tanda toko). */
export const HURUF: Record<HurufId, { label: string; ucapan: Font; acara: Font; nama: Font }> = {
  meriah: { label: 'Meriah', ucapan: 'pacifico', acara: 'kaushan', nama: 'bevan' },
  elegan: { label: 'Elegan', ucapan: 'vibes', acara: 'playfair', nama: 'playfair' },
  tegas: { label: 'Tegas', ucapan: 'cinzel', acara: 'cinzel', nama: 'playfair' },
};
export const PAPAN: Record<PapanId, { label: string; w: number; h: number; bulat?: boolean }> = {
  15: { label: '15 cm', w: 150, h: 150, bulat: true },
  25: { label: '25 cm', w: 250, h: 250, bulat: true },
  '50x80': { label: '50 × 80 cm', w: 500, h: 800 },
  '80x50': { label: '80 × 50 cm', w: 800, h: 500 },
};
/** Papan bulat kecil: seluruh lingkaran muat di A4, jadi latar dan guntingnya seukuran papan. */
export const bulatKecil = (id: PapanId) => !!PAPAN[id].bulat && PAPAN[id].w <= 200;
export const PRESET: (Pick<PapanTeks, 'ucapan' | 'acara'> & { id: string; label: string; huruf: HurufId })[] = [
  { id: 'opening', label: 'Grand Opening', ucapan: 'Selamat dan Sukses', acara: 'Atas Grand Opening', huruf: 'meriah' },
  { id: 'wisuda', label: 'Wisuda', ucapan: 'Congratulations', acara: 'On Your Graduation', huruf: 'meriah' },
  { id: 'wedding', label: 'Pernikahan', ucapan: 'Happy Wedding', acara: '', huruf: 'elegan' },
  { id: 'lahir', label: 'Kelahiran', ucapan: 'Turut Berbahagia', acara: 'Atas Lahirnya', huruf: 'meriah' },
  { id: 'duka', label: 'Duka cita', ucapan: 'Turut Berduka Cita', acara: 'Atas Berpulangnya', huruf: 'tegas' },
];
export const SARAN = {
  ucapan: ['Selamat dan Sukses', 'Congratulations', 'Happy Wedding', 'Turut Berbahagia', 'Turut Berduka Cita', 'Selamat Ulang Tahun'],
  acara: ['Atas Grand Opening', 'On Your Graduation', 'Atas Gelar Barunya', 'Atas Lahirnya', 'Atas Pernikahannya', 'Atas Berpulangnya', 'Atas Pelantikannya'],
};
export const UTUH_AWAL: Papan = { ucapan: '', acara: '', nama: '', dari: '', huruf: 'meriah', latar: 'transparan', cara: 'potong', lembar: 2, papan: '50x80', watermark: true };

/** Tepi 5 mm: batas cetak Canon G570 = atas 3, bawah 5, kiri-kanan 3,4 mm. */
export const A4 = { w: 210, h: 297, tepi: 5 };
const JARAK = 4; // jarak gunting antarpotongan
const BAGIAN = ['ucapan', 'acara', 'nama', 'dari'] as const;

export const isiPapan = (p?: Partial<PapanTeks> | null) => !!p && BAGIAN.some((k) => p[k]?.trim());
export const ringkasPapan = (p: Partial<PapanTeks>) => BAGIAN.map((k) => { const t = (p[k] || '').replace(/\s+/g, ' ').trim(); return t && k === 'dari' ? `From: ${t}` : t; }).filter(Boolean).join(' · ');
export const bersihPapan = <T extends Partial<Papan>>(p: T): T => ({ ...p, ...Object.fromEntries(BAGIAN.map((k) => [k, (p[k] || '').trim().slice(0, 160)])) });
export const isPapan = (nama: string) => /^papan ucapan/i.test(nama);
export const papanDari = (nama: string): PapanId => (/\b15\s*cm/i.test(nama) ? '15' : /\b25\s*cm/i.test(nama) ? '25' : '50x80');

/** Bagi teks menjadi k baris dengan baris terpanjang sependek mungkin; baris buatan kasir (Enter) dipakai apa adanya. null = kata kurang. */
export function pecah(teks: string, k: number): string[] | null {
  const manual = teks.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (manual.length > 1) return manual;
  const kata = (manual[0] || '').split(' ').filter(Boolean);
  if (kata.length < k) return null;
  if (k === 1) return [kata.join(' ')];
  let best: string[] | null = null;
  for (let i = 1; i <= kata.length - k + 1; i++) {
    const r = [kata.slice(0, i).join(' '), ...pecah(kata.slice(i).join(' '), k - 1)!];
    if (!best || Math.max(...r.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = r;
  }
  return best;
}

export interface Baris { peran: Peran; teks: string; font: Font; k: number } // k = tinggi huruf relatif terhadap ucapan
function barisDari(p: Papan, n: number[]): Baris[] | null {
  const h = HURUF[p.huruf] || HURUF.meriah;
  const out: Baris[] = [];
  const add = (peran: Peran, teks: string[] | null, font: Font, k: number) => { for (const t of teks || []) out.push({ peran, teks: t, font, k }); return !!teks; };
  const atas = /^atas\s+(?!\S*nya\b)(\S[\s\S]*)$/i.exec(p.acara.trim()); // "Atas Grand Opening" → Atas (kecil) + Grand Opening; "Atas Lahirnya" tetap utuh
  if (p.ucapan.trim() && !add('ucapan', pecah(p.ucapan, n[0]), h.ucapan, 1)) return null;
  if (atas) add('acara', ['Atas'], h.nama, 0.5);
  if (p.acara.trim() && !add('acara', pecah(atas ? atas[1] : p.acara, n[1]), atas ? h.acara : h.nama, atas ? 1.15 : 0.6)) return null;
  if (p.nama.trim() && !add('nama', pecah(p.nama, n[2]), h.nama, 0.9)) return null;
  if (p.dari.trim()) { add('dari', ['From:'], h.nama, 0.4); if (!add('dari', pecah(p.dari, n[3]), h.ucapan, 0.65)) return null; }
  if (out.length && p.watermark) add('tanda', [WATERMARK], h.nama, 0.3);
  return out;
}

export interface Letak { i: number; lembar: number; x: number; y: number; w: number; h: number; putar: boolean }
/** Susun persegi panjang ke paling banyak `maks` lembar W × H, boleh diputar 90° (MaxRects, sisa sisi pendek terkecil). null = tidak muat. */
export function susun(r: { w: number; h: number }[], W: number, H: number, maks: number): Letak[] | null {
  type K = { x: number; y: number; w: number; h: number };
  const e = 1e-6;
  const kunci = [(x: K | { w: number; h: number }) => Math.max(x.w, x.h), (x: { w: number; h: number }) => x.w * x.h, (x: { w: number; h: number }) => Math.min(x.w, x.h)];
  for (const f of kunci) {
    const bebas: K[][] = [];
    const out: Letak[] = [];
    for (const i of r.map((_, j) => j).sort((a, b) => f(r[b]) - f(r[a]))) {
      let best: (Letak & { skor: number }) | null = null;
      const coba = (b: number, k: K) => { for (const putar of [false, true]) {
        const w = putar ? r[i].h : r[i].w, h = putar ? r[i].w : r[i].h;
        if (w > k.w + e || h > k.h + e) continue;
        const skor = Math.min(k.w - w, k.h - h);
        if (!best || skor < best.skor) best = { i, lembar: b, x: k.x, y: k.y, w, h, putar, skor };
      } };
      bebas.forEach((ks, b) => ks.forEach((k) => coba(b, k)));
      if (!best && bebas.length < maks) { bebas.push([{ x: 0, y: 0, w: W, h: H }]); coba(bebas.length - 1, bebas.at(-1)![0]); }
      if (!best) break;
      const { skor: _, ...p } = best as Letak & { skor: number };
      out.push(p);
      const sisa = bebas[p.lembar].flatMap((k) => (p.x >= k.x + k.w - e || p.x + p.w <= k.x + e || p.y >= k.y + k.h - e || p.y + p.h <= k.y + e ? [k] : [
        { ...k, w: p.x - k.x }, { ...k, x: p.x + p.w, w: k.x + k.w - p.x - p.w }, { ...k, h: p.y - k.y }, { ...k, y: p.y + p.h, h: k.y + k.h - p.y - p.h },
      ])).filter((k) => k.w > e && k.h > e);
      bebas[p.lembar] = sisa.filter((a, x) => !sisa.some((b, y) => x !== y && a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e && (x > y || a.w * a.h < b.w * b.h - e)));
    }
    if (out.length === r.length) return out;
  }
  return null;
}

/** Komposisi `w` × `h` mm muat di papan? Bulat: sudutnya di dalam lingkaran; persegi: sisakan tempat untuk bunga. */
export const muatPapan = (t: { w: number; h: number }, id: PapanId) => skalaPapan(t.w, t.h, id) >= 1 - 1e-6;
function skalaPapan(w: number, h: number, id: PapanId) {
  const b = PAPAN[id] || PAPAN['50x80'];
  return b.bulat ? (0.95 * b.w) / Math.hypot(w, h) : Math.min((0.92 * b.w) / w, (0.8 * b.h) / h);
}

export interface Tata { em: number; baris: Baris[]; lembar: Letak[][]; mendatar: boolean; tumpuk: { w: number; h: number; y: number[] } }
/** Tata letak terbaik: coba semua jumlah baris yang wajar, ambil yang hurufnya paling besar. em = tinggi huruf ucapan (mm). */
export function tataPapan(p: Papan, ukur: Ukur): Tata | null {
  const W = A4.w - 2 * A4.tepi, H = A4.h - 2 * A4.tepi, maks = Math.max(1, Math.min(3, p.lembar || 1));
  const dim = (b: Baris) => { const m = ukur(b.font, b.teks); return { w: m.w * b.k, h: (m.a + m.d) * b.k }; };
  const tumpuk = (bs: Baris[]) => {
    let y = 0;
    const ys = bs.map((b, i) => { if (i) y += (bs[i - 1].peran === b.peran ? 0.1 : 0.22); const at = y; y += dim(b).h; return at; });
    return { w: Math.max(...bs.map((b) => dim(b).w)), h: y, y: ys };
  };
  const isi = (bs: Baris[], em: number) => susun(bs.map((b) => { const d = dim(b); return { w: d.w * em + JARAK, h: d.h * em + JARAK }; }), W + JARAK, H + JARAK, maks);
  let best: { em: number; bs: Baris[]; mendatar: boolean } | null = null;
  for (const a of [1, 2]) for (const b of [1, 2]) for (const c of [1, 2, 3]) for (const d of [1, 2, 3]) {
    const bs = barisDari(p, [a, b, c, d]);
    if (!bs?.length) continue;
    const t = tumpuk(bs), papan = skalaPapan(t.w, t.h, p.papan), min = best?.em || 0;
    if (p.cara === 'utuh') {
      for (const mendatar of [false, true]) {
        const em = Math.min(papan, (mendatar ? H : W) * 0.94 / t.w, (mendatar ? W : H) * 0.94 / t.h);
        if (em > (best?.em || 0) * 1.001) best = { em, bs, mendatar };
      }
      continue;
    }
    let hi = Math.min(papan, ...bs.map((x) => { const m = dim(x); return Math.min(H / m.w, W / m.h); }), Math.sqrt((maks * W * H) / bs.reduce((s, x) => s + dim(x).w * dim(x).h, 0)));
    let lo = min * 1.001;
    if (hi <= lo || (lo > 0 && !isi(bs, lo))) continue;
    if (isi(bs, hi)) lo = hi; else for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (isi(bs, m)) lo = m; else hi = m; }
    if (lo > min) best = { em: lo, bs, mendatar: false };
  }
  if (!best) return null;
  let { em, bs } = best;
  if (p.cara === 'utuh') {
    const t = tumpuk(bs), LW = best.mendatar ? A4.h : A4.w, LH = best.mendatar ? A4.w : A4.h;
    const lembar = [bs.map((b, i) => { const d = dim(b); return { i, lembar: 0, x: (LW - d.w * em) / 2, y: (LH - t.h * em) / 2 + t.y[i] * em, w: d.w * em, h: d.h * em, putar: false }; })];
    return { em, baris: bs, lembar, mendatar: best.mendatar, tumpuk: { w: t.w * em, h: t.h * em, y: t.y.map((y) => y * em) } };
  }
  // sisa kertas dipakai membesarkan bagian lain (paling banyak 30%) selama masih muat di lembar dan di papan
  for (const peran of ['nama', 'acara', 'ucapan', 'dari', 'tanda'] as Peran[]) for (const f of [1.3, 1.2, 1.1, 1.05]) {
    const coba = bs.map((b) => (b.peran === peran ? { ...b, k: b.k * f } : b)), t = tumpuk(coba);
    if (skalaPapan(t.w, t.h, p.papan) >= em && isi(coba, em)) { bs = coba; break; }
  }
  const letak = isi(bs, em)!, t = tumpuk(bs);
  const lembar = Array.from({ length: Math.max(...letak.map((l) => l.lembar)) + 1 }, (_, n) => letak.filter((l) => l.lembar === n).map((l) => ({ ...l, x: l.x + A4.tepi, y: l.y + A4.tepi, w: l.w - JARAK, h: l.h - JARAK })));
  return { em, baris: bs, lembar, mendatar: false, tumpuk: { w: t.w * em, h: t.h * em, y: t.y.map((y) => y * em) } };
}
