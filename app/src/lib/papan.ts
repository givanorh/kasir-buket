// v1.28: ucapan papan akrilik. Murni (tanpa layar): teks → potongan per baris → susunan terpadat di lembar A4 + komposisi di papan.
// Satuan mm. Ukuran huruf dicari sebesar mungkin sehingga semua potongan muat di lembar yang dipilih DAN komposisinya muat di papan.
export interface PapanTeks { ucapan: string; acara: string; nama: string; /** v1.28.1, mis. "Semoga makmur sejahtera" */ komentar?: string; dari: string }
export type HurufId = 'meriah' | 'elegan' | 'tegas';
export type LatarId = 'transparan' | 't1' | 't2' | 't3';
export type PapanId = '15' | '25' | '50x80' | '80x50';
export interface PapanOpsi { huruf: HurufId; latar: LatarId; cara: 'potong' | 'utuh'; lembar: number; papan: PapanId; watermark: boolean;
  /** v1.33: "From:" satu baris dengan nama pemesan; kosong = kecil di atasnya */ dari_sebaris?: boolean;
  /** v1.33: huruf pilihan sendiri per bagian, menggantikan kombinasi `huruf`. Komentar kosong = ikut jenis acara, pemesan kosong = ikut nama */
  font_ucapan?: Font; font_acara?: Font; font_nama?: Font; font_komentar?: Font; font_dari?: Font;
  /** v1.34: ukuran sendiri per bagian = tinggi huruf kapital (mm). Salah satu terisi = jumlah lembar mengikuti ukuran, bukan sebaliknya */
  tinggi_ucapan?: number; tinggi_acara?: number; tinggi_nama?: number; tinggi_komentar?: number; tinggi_dari?: number }
export type Papan = PapanTeks & PapanOpsi;
export type Font = 'pacifico' | 'kaushan' | 'bevan' | 'vibes' | 'playfair' | 'cinzel';
export const FONT: Record<Font, string> = { pacifico: 'Pacifico', kaushan: 'Kaushan Script', bevan: 'Bevan', vibes: 'Great Vibes', playfair: 'Playfair Display', cinzel: 'Cinzel' };
export type Peran = 'ucapan' | 'acara' | 'nama' | 'komentar' | 'dari' | 'tanda';
export type Ukur = (f: Font, teks: string) => { w: number; a: number; d: number }; // per 1 em: lebar, naik, turun

export const WATERMARK = '@buketstabatlangkat';
/** Kombinasi siap pakai, masing-masing paling banyak 3 jenis huruf. `nama` juga dipakai untuk pemesan dan kata kecil (Atas, From, tanda toko); `acara` juga untuk komentar. */
export const HURUF: Record<HurufId, { label: string; ucapan: Font; acara: Font; nama: Font }> = {
  meriah: { label: 'Meriah', ucapan: 'pacifico', acara: 'kaushan', nama: 'bevan' },
  elegan: { label: 'Elegan', ucapan: 'vibes', acara: 'playfair', nama: 'playfair' },
  tegas: { label: 'Tegas', ucapan: 'cinzel', acara: 'cinzel', nama: 'playfair' },
};
export type Bagian = 'ucapan' | 'acara' | 'nama' | 'komentar' | 'dari';
/** Huruf yang benar-benar dipakai tiap bagian (v1.33): pilihan sendiri, lalu kombinasi siap pakai. Pemesan mengikuti nama, komentar mengikuti jenis acara. */
export function hurufPapan(p: Partial<PapanOpsi>): Record<Bagian, Font> {
  const h = HURUF[p.huruf as HurufId] || HURUF.meriah, sah = (f?: string) => (f && f in FONT ? (f as Font) : undefined);
  const ucapan = sah(p.font_ucapan) || h.ucapan, acara = sah(p.font_acara) || h.acara, nama = sah(p.font_nama) || h.nama;
  return { ucapan, acara, nama, komentar: sah(p.font_komentar) || acara, dari: sah(p.font_dari) || nama };
}
const KUNCI_FONT = ['font_ucapan', 'font_acara', 'font_nama', 'font_komentar', 'font_dari'] as const;
export const hurufSendiri = (p: Partial<PapanOpsi>) => KUNCI_FONT.some((k) => !!p[k]);
/** Kembali ke kombinasi siap pakai: semua pilihan sendiri dilepas. */
export const pakaiKombinasi = <T extends Partial<Papan>>(p: T, huruf: HurufId): T => { const x = { ...p, huruf }; for (const k of KUNCI_FONT) delete x[k]; return x; };
export const PAPAN: Record<PapanId, { label: string; w: number; h: number; bulat?: boolean }> = {
  15: { label: '15 cm', w: 150, h: 150, bulat: true },
  25: { label: '25 cm', w: 250, h: 250, bulat: true },
  '50x80': { label: '50 × 80 cm', w: 500, h: 800 },
  '80x50': { label: '80 × 50 cm', w: 800, h: 500 },
};
const KUNCI_TINGGI = ['tinggi_ucapan', 'tinggi_acara', 'tinggi_nama', 'tinggi_komentar', 'tinggi_dari'] as const;
export const ukuranSendiri = (p: Partial<PapanOpsi>) => KUNCI_TINGGI.some((k) => Number(p[k]) > 0);
/** Kembali ke ukuran otomatis: semua ukuran sendiri dilepas. */
export const ukuranOtomatis = <T extends Partial<Papan>>(p: T): T => { const x = { ...p }; for (const k of KUNCI_TINGGI) delete x[k]; return x; };
/** Ganti ukuran papan: ukuran sendiri ikut disesuaikan menurut ruang tulis papannya, perbandingan antarbagian tetap. */
export function gantiPapan(p: Papan, papan: PapanId): Papan {
  const ruang = (id: PapanId) => { const b = PAPAN[id] || PAPAN['50x80']; return b.bulat ? 0.67 * b.w : Math.min(0.92 * b.w, 0.8 * b.h); };
  const f = ruang(papan) / ruang(p.papan), x: Papan = { ...p, papan };
  for (const k of KUNCI_TINGGI) if (Number(p[k]) > 0) x[k] = Math.round(p[k]! * f * 10) / 10;
  return x;
}
const LEMBAR_SENDIRI = 12; // paling banyak pada ukuran sendiri; ukuran otomatis 1 sampai 3 sesuai pilihan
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
export const UTUH_AWAL: Papan = { ucapan: '', acara: '', nama: '', komentar: '', dari: '', huruf: 'meriah', latar: 'transparan', cara: 'potong', lembar: 2, papan: '50x80', watermark: true };

/** Tepi 5 mm: batas cetak Canon G570 = atas 3, bawah 5, kiri-kanan 3,4 mm. */
export const A4 = { w: 210, h: 297, tepi: 5 };
const JARAK = 4; // jarak gunting antarpotongan
/** Ukuran kertas (mm), selalu tegak: w ≤ h. Printer menarik sisi pendek lebih dulu. */
export interface Kertas { w: number; h: number }
/** Kertas khusus terkecil yang diterima Canon G570: 55 × 89 mm. */
export const SISA_MIN: Kertas = { w: 55, h: 89 };
export const tegakkan = (w: number, h: number): Kertas => ({ w: Math.floor(Math.min(w, h)), h: Math.floor(Math.max(w, h)) });
export const layakCetak = (k: Kertas) => k.w >= SISA_MIN.w && k.h >= SISA_MIN.h && k.w <= A4.w && k.h <= A4.h;
export const labelKertas = (k: Kertas) => `${(k.w / 10).toLocaleString('id-ID')} × ${(k.h / 10).toLocaleString('id-ID')} cm`;
const BAGIAN = ['ucapan', 'acara', 'nama', 'komentar', 'dari'] as const;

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

/** k = pengali ukuran huruf; `kecil` = "Atas" dan "From:", sebesar tanda toko. */
export interface Baris { peran: Peran; teks: string; font: Font; k: number; kecil?: boolean; /** v1.34: boleh dipotong di antara kata bila lebih panjang dari kertas */ pecah?: boolean }
/**
 * Urutan besar huruf dari pemilik toko (28 Des 2026): nama > jenis acara > ucapan > komentar > tanda toko; "Atas" setara tanda toko.
 * Pemesan (From) disetarakan dengan komentar. Nilai = tinggi tampak relatif terhadap nama.
 */
const BESAR: Record<Peran, number> = { nama: 1, acara: 0.85, ucapan: 0.72, komentar: 0.5, dari: 0.5, tanda: 0.32 };
/** Varian: jenis acara & ucapan lebih kecil (urutan tetap), dipakai bila kata panjang di sana menahan besar huruf nama. */
const BESAR_NAMA: Record<Peran, number> = { ...BESAR, acara: 0.66, ucapan: 0.56 };
const URUT: Peran[] = ['nama', 'acara', 'ucapan', 'komentar', 'dari', 'tanda'];
/** Tinggi tampak satu jenis huruf (rata-rata huruf kapital dan huruf kecil): ukuran yang sama terlihat berbeda antarjenis huruf. */
export const tampak = (ukur: Ukur, f: Font) => (ukur(f, 'H').a + ukur(f, 'x').a) / 2;
/**
 * v1.34: ukuran sendiri → tinggi tampak (mm) tiap bagian. Bagian yang belum diatur mengikuti perbandingan bawaan terhadap bagian yang sudah;
 * tulisan kecil (Atas, From:, tanda toko) = 0,32 × nama, paling besar 0,7 × tulisan terkecil.
 */
function tampakSendiri(p: Papan, ukur: Ukur): Record<Peran, number> {
  const h = hurufPapan(p), v: Partial<Record<Peran, number>> = {};
  for (const b of BAGIAN) { const mm = Number(p[`tinggi_${b}`]); if (mm > 0) v[b] = (Math.min(300, Math.max(3, mm)) / ukur(h[b], 'H').a) * tampak(ukur, h[b]); }
  const acuan = URUT.find((r) => v[r])!, dasar = v[acuan]! / BESAR[acuan];
  const semua = Object.fromEntries(BAGIAN.map((b) => [b, v[b] ?? dasar * BESAR[b]])) as Record<Bagian, number>;
  const terkecil = Math.min(...BAGIAN.filter((b) => p[b]?.trim()).map((b) => semua[b]));
  return { ...semua, tanda: Math.min(semua.nama * BESAR.tanda, terkecil * 0.7) };
}
function barisDari(p: Papan, n: number[], ukur: Ukur, besar = BESAR): Baris[] | null {
  const h = hurufPapan(p);
  const out: Baris[] = [], ukuran = ukuranSendiri(p) ? tampakSendiri(p, ukur) : besar;
  const add = (peran: Peran, teks: string[] | null, font: Font, kecil = false) => { for (const t of teks || []) out.push({ peran, teks: t, font, k: ukuran[kecil ? 'tanda' : peran] / tampak(ukur, font), kecil }); return !!teks; };
  const atas = /^atas\s+(\S[\s\S]*)$/i.exec(p.acara.trim()); // "Atas Grand Opening" → Atas (kecil) + Grand Opening
  if (p.ucapan.trim() && !add('ucapan', pecah(p.ucapan, n[0]), h.ucapan)) return null;
  if (atas) add('acara', ['Atas'], h.nama, true);
  if (p.acara.trim() && !add('acara', pecah(atas ? atas[1] : p.acara, n[1]), h.acara)) return null;
  if (p.nama.trim() && !add('nama', pecah(p.nama, n[2]), h.nama)) return null;
  if (p.komentar?.trim() && !add('komentar', pecah(p.komentar, n[3]), h.komentar)) return null;
  const dari = p.dari.trim() ? pecah(p.dari, n[4]) : [];
  if (!dari) return null;
  if (dari.length && p.dari_sebaris) dari[0] = `From: ${dari[0]}`; else if (dari.length) add('dari', ['From:'], h.nama, true);
  add('dari', dari, h.dari);
  if (out.length && p.watermark) add('tanda', [WATERMARK], h.nama);
  return out;
}
/** Semua pembagian baris yang wajar; teks yang barisnya sudah diatur kasir (Enter) atau kosong tidak dibagi lagi. */
function pembagian(p: Papan): number[][] {
  const longgar = ukuranSendiri(p) ? 1 : 0; // ukuran tetap: tulisan besar butuh lebih banyak baris, dan mencobanya murah
  const pilihan = ([['ucapan', 2 + longgar], ['acara', 2 + longgar], ['nama', p.cara === 'utuh' ? 3 : 4], ['komentar', 3 + 2 * longgar], ['dari', p.dari_sebaris ? 1 : 2 + longgar]] as const).map(([k, maks]) => {
    const t = (p[k] || '').trim();
    return Array.from({ length: t.includes('\n') ? 1 : Math.max(1, Math.min(maks, t.split(/\s+/).length)) }, (_, i) => i + 1);
  });
  return pilihan.reduce<number[][]>((a, xs) => a.flatMap((x) => xs.map((y) => [...x, y])), [[]]);
}

export interface Letak { i: number; lembar: number; x: number; y: number; w: number; h: number; putar: boolean }
type Kotak = { x: number; y: number; w: number; h: number };
type Skor = (k: Kotak, w: number, h: number) => number;
const E = 1e-6;
/** Taruh persegi panjang menurut `urut` di ruang bebas berskor terkecil (MaxRects). `arah[i]` memaksa diputar/tidak. null = tidak muat. */
function taruh(r: { w: number; h: number }[], urut: number[], W: number, H: number, maks: number, skor: Skor, arah?: (boolean | undefined)[]): Letak[] | null {
  const bebas: Kotak[][] = [], out: Letak[] = [];
  for (const i of urut) {
    let best: Letak | null = null, min = Infinity;
    const coba = (b: number, k: Kotak) => { for (const putar of arah?.[i] === undefined ? [false, true] : [arah[i]!]) {
      const w = putar ? r[i].h : r[i].w, h = putar ? r[i].w : r[i].h;
      if (w > k.w + E || h > k.h + E) continue;
      const n = skor(k, w, h);
      if (n < min) { min = n; best = { i, lembar: b, x: k.x, y: k.y, w, h, putar }; }
    } };
    bebas.forEach((ks, b) => ks.forEach((k) => coba(b, k)));
    if (!best && bebas.length < maks) { bebas.push([{ x: 0, y: 0, w: W, h: H }]); coba(bebas.length - 1, bebas.at(-1)![0]); }
    if (!best) return null;
    const p = best as Letak;
    out.push(p);
    const sisa = bebas[p.lembar].flatMap((k) => (p.x >= k.x + k.w - E || p.x + p.w <= k.x + E || p.y >= k.y + k.h - E || p.y + p.h <= k.y + E ? [k] : [
      { ...k, w: p.x - k.x }, { ...k, x: p.x + p.w, w: k.x + k.w - p.x - p.w }, { ...k, h: p.y - k.y }, { ...k, y: p.y + p.h, h: k.y + k.h - p.y - p.h },
    ])).filter((k) => k.w > E && k.h > E);
    bebas[p.lembar] = sisa.filter((a, x) => !sisa.some((b, y) => x !== y && a.x >= b.x - E && a.y >= b.y - E && a.x + a.w <= b.x + b.w + E && a.y + a.h <= b.y + b.h + E && (x > y || a.w * a.h < b.w * b.h - E)));
  }
  return out;
}
const KUNCI = [(x: { w: number; h: number }) => Math.max(x.w, x.h), (x: { w: number; h: number }) => x.w * x.h, (x: { w: number; h: number }) => Math.min(x.w, x.h)];
const urutan = (r: { w: number; h: number }[], f: (x: { w: number; h: number }) => number) => r.map((_, i) => i).sort((a, b) => f(r[b]) - f(r[a]));
/** Susun persegi panjang ke paling banyak `maks` lembar W × H, boleh diputar 90° (sisa sisi pendek terkecil). null = tidak muat. */
export function susun(r: { w: number; h: number }[], W: number, H: number, maks: number): Letak[] | null {
  for (const f of KUNCI) { const s = taruh(r, urutan(r, f), W, H, maks, (k, w, h) => Math.min(k.w - w, k.h - h)); if (s) return s; }
  return null;
}
/** Ragam urutan & arah ke-n: tiga urutan dasar, lalu acak berbenih tetap (hasil selalu sama). */
function ragamUrutan(r: { w: number; h: number }[]) {
  let benih = 7;
  const acak = () => { benih = (benih * 1103515245 + 12345) % 2147483648; return benih / 2147483648; };
  const dasar = KUNCI.map((f) => urutan(r, f));
  return (n: number) => {
    const urut = [...dasar[n % 3]];
    if (n > 2) for (let t = 1 + Math.floor(acak() * 3); t > 0; t--) { const a = Math.floor(acak() * urut.length), b = Math.floor(acak() * urut.length); [urut[a], urut[b]] = [urut[b], urut[a]]; }
    return { urut, arah: n > 2 ? r.map(() => { const x = acak(); return x < 0.35 ? false : x < 0.7 ? true : undefined; }) : undefined };
  };
}
/** Seperti `susun`, tetapi mencoba banyak urutan sampai muat. */
function susunTeliti(r: { w: number; h: number }[], W: number, H: number, maks: number, kali = 240): Letak[] | null {
  const ragam = ragamUrutan(r);
  for (let n = 0; n < kali; n++) {
    const { urut, arah } = ragam(n), s = taruh(r, urut, W, H, maks, n % 2 ? (k, w, h) => (k.y + h) * 1000 + k.x : (k, w, h) => Math.min(k.w - w, k.h - h), arah);
    if (s) return s;
  }
  return null;
}
/**
 * v1.28.1: rapatkan potongan satu lembar menjadi pita setinggi mungkin pendeknya, selebar W, supaya sisanya persegi panjang utuh.
 * Banyak urutan & arah dicoba (acak berbenih tetap: hasil selalu sama), berhenti bila hampir tidak ada celah.
 */
export function rapat(r: { w: number; h: number }[], W: number, H: number, kali = 400): { letak: Letak[]; tinggi: number } | null {
  const batas = Math.max(r.reduce((s, x) => s + x.w * x.h, 0) / W, ...r.map((x) => (Math.max(x.w, x.h) <= W + E ? Math.min(x.w, x.h) : Math.max(x.w, x.h))));
  let best: { letak: Letak[]; tinggi: number } | null = null;
  const ragam = ragamUrutan(r);
  for (let n = 0; n < kali && !(best && best.tinggi <= batas * 1.04); n++) {
    const { urut, arah } = ragam(n);
    const letak = taruh(r, urut, W, best ? best.tinggi - 0.05 : H, 1, (k, w, h) => (k.y + h) * 1000 + k.x + (k.w - w) * 0.01, arah);
    if (letak) best = { letak, tinggi: Math.max(...letak.map((l) => l.y + l.h)) };
  }
  return best;
}

/** Komposisi `w` × `h` mm muat di papan? Bulat: sudutnya di dalam lingkaran; persegi: sisakan tempat untuk bunga. */
export const muatPapan = (t: { w: number; h: number }, id: PapanId) => skalaPapan(t.w, t.h, id) >= 1 - 1e-6;
function skalaPapan(w: number, h: number, id: PapanId) {
  const b = PAPAN[id] || PAPAN['50x80'];
  return b.bulat ? (0.95 * b.w) / Math.hypot(w, h) : Math.min((0.92 * b.w) / w, (0.8 * b.h) / h);
}

/** Garis potong lurus: arah 'y' = mendatar pada y = `di`, 'x' = tegak pada x = `di`; `sisa` = kertas utuh yang tertinggal. */
export interface Potong { arah: 'x' | 'y'; di: number; sisa: Kertas }
const balik = (l: Letak): Letak => ({ ...l, x: l.y, y: l.x, w: l.h, h: l.w, putar: !l.putar });
/** Garis potong yang menyisakan persegi panjang terluas dari area terpakai sampai (x, y). null = sisanya terlalu kecil untuk dicetak lagi. */
function garisPotong(W: number, H: number, x: number, y: number): Potong | null {
  const a: Potong[] = [{ arah: 'y' as const, di: y, sisa: tegakkan(W, H - y) }, { arah: 'x' as const, di: x, sisa: tegakkan(W - x, H) }].filter((k) => layakCetak(k.sisa));
  return a.sort((p, q) => q.sisa.w * q.sisa.h - p.sisa.w * p.sisa.h)[0] || null;
}
/** Rapatkan satu lembar ke salah satu sisi; pilih arah pita yang sisanya paling luas. */
function hematLembar(r: { w: number; h: number }[], asal: Letak[], K: Kertas, kali: number): { letak: Letak[]; potong: Potong | null } {
  const W = K.w - 2 * A4.tepi + JARAK, H = K.h - 2 * A4.tepi + JARAK, isi = asal.map((l) => r[l.i]);
  const y = rapat(isi, W, H, kali), x = rapat(isi, H, W, kali);
  const pilihan = [y && y.letak, x && x.letak.map(balik)].flatMap((ls, n) => {
    if (!ls) return [];
    const tepi = (n ? x!.tinggi : y!.tinggi) + A4.tepi - JARAK / 2;
    const potong = garisPotong(K.w, K.h, n ? tepi : Infinity, n ? Infinity : tepi);
    return [{ letak: ls.map((l) => ({ ...l, i: asal[l.i].i, lembar: asal[0].lembar })), potong }];
  }).sort((a, b) => (b.potong ? b.potong.sisa.w * b.potong.sisa.h : 0) - (a.potong ? a.potong.sisa.w * a.potong.sisa.h : 0));
  return pilihan[0]?.potong ? pilihan[0] : { letak: asal, potong: null };
}

/** Satu potongan kertas = satu baris, atau sebagian baris bila barisnya lebih panjang dari kertas (v1.34). `Letak.i` menunjuk ke daftar ini. */
export interface Potongan { baris: number; teks: string }
/**
 * Batas ukuran sendiri (v1.34). `mentok` = bagian yang sudah sebesar mungkin: 'papan' = selebar papan, 'kata' = kata terpanjangnya selebar kertas.
 * `penuh` = semua tulisan dikecilkan menjadi `em` karena tinggi papan atau kertasnya tidak cukup.
 */
export interface Tata { em: number; mentok?: Partial<Record<Bagian, 'papan' | 'kata'>>; penuh?: 'papan' | 'kertas'; baris: Baris[]; potongan: Potongan[]; lembar: Letak[][]; potong: (Potong | null)[]; kertas: Kertas; pusat?: { x: number; y: number }; mendatar: boolean; tumpuk: { w: number; h: number; y: number[] } }
/**
 * Tata letak terbaik: coba semua jumlah baris yang wajar, ambil yang hurufnya paling besar. em = tinggi tampak huruf nama (mm).
 * v1.28.1: tiap potongan tambahan harus membesarkan huruf ≥ 4% (`s`), agar tidak banyak menggunting; bila beberapa pilihan hampir
 * setara (selisih ≤ 3%), ambil yang kertas sisanya paling luas.
 * v1.34: di papan besar baris yang lebih panjang dari kertas boleh dipotong di antara kata, tiap potongan tambahan dinilai sama dengan
 * baris tambahan. Dengan ukuran sendiri, k = mm dan em = 1 kecuali tulisannya tidak muat.
 */
export function tataPapan(p: Papan, ukur: Ukur, kertas: Kertas = A4): Tata | null {
  const K = { w: kertas.w, h: kertas.h }, W = K.w - 2 * A4.tepi, H = K.h - 2 * A4.tepi, sendiri = ukuranSendiri(p), maks = K.w < A4.w || K.h < A4.h ? 1 : sendiri ? LEMBAR_SENDIRI : Math.max(1, Math.min(3, p.lembar || 1));
  const lingkaran = p.cara === 'utuh' && bulatKecil(p.papan) ? PAPAN[p.papan].w : 0;
  if (lingkaran > W) return null; // papan bulat tercetak utuh, tidak boleh terpotong tepi kertas
  const dim = (b: Baris) => { const m = ukur(b.font, b.teks); return { w: m.w * b.k, h: (m.a + m.d) * b.k }; };
  const tumpuk = (bs: Baris[]) => {
    let y = 0;
    const ys = bs.map((b, i) => { if (i) y += (bs[i - 1].peran === b.peran ? 0.1 : 0.22); const at = y; y += dim(b).h; return at; });
    return { w: Math.max(...bs.map((b) => dim(b).w)), h: y, y: ys };
  };
  /** Baris yang lebih panjang dari kertas dipotong di antara kata, sesedikit mungkin. null = tidak bisa. */
  const bagiBaris = (b: Baris, em: number): string[] | null => {
    const panjang = (t: string) => ukur(b.font, t).w * b.k * em;
    if (panjang(b.teks) <= H + E) return [b.teks];
    if (b.pecah) for (let n = 2, maksKata = b.teks.split(' ').length; n <= maksKata; n++) { const r = pecah(b.teks, n)!; if (r.every((t) => panjang(t) <= H + E)) return r; }
    return null;
  };
  const daftar = (bs: Baris[], em: number): Potongan[] | null => { const r = bs.map((b) => bagiBaris(b, em)); return r.every(Boolean) ? r.flatMap((ts, baris) => ts!.map((teks) => ({ baris, teks }))) : null; };
  const potongan = (bs: Baris[], em: number) => daftar(bs, em)?.map((x) => { const b = bs[x.baris], d = dim({ ...b, teks: x.teks }); return { w: d.w * em + JARAK, h: d.h * em + JARAK }; }) || null;
  /** em terbesar agar tiap potongan muat di kertas: panjang kata (bila boleh dipotong) atau panjang baris. */
  const batasKertas = (bs: Baris[]) => Math.min(...bs.map((b) => Math.min(H / Math.max(...(b.pecah ? b.teks.split(' ') : [b.teks]).map((t) => ukur(b.font, t).w * b.k)), W / dim(b).h)));
  const luas = (r: { w: number; h: number }[]) => r.reduce((s, x) => s + x.w * x.h, 0);
  // `teliti` = coba juga ratusan susunan, dipakai setelah pembagian baris dipilih
  const isi = (bs: Baris[], em: number, teliti = false, m = maks) => { const r = potongan(bs, em); return !r || luas(r) > m * (W + JARAK) * (H + JARAK) + E ? null : susun(r, W + JARAK, H + JARAK, m) || (teliti ? susunTeliti(r, W + JARAK, H + JARAK, m) || susunTeliti(r, H + JARAK, W + JARAK, m)?.map(balik) || null : null); };
  /** Lembar sesedikit mungkin untuk ukuran huruf ini. */
  const lembarMin = (bs: Baris[], em: number) => { let m = Math.max(1, Math.ceil(luas(potongan(bs, em) || []) / ((W + JARAK) * (H + JARAK)) - E)); while (m < maks && !isi(bs, em, true, m)) m++; return m; };
  const rapikan = (bs: Baris[], em: number, kali: number) => {
    const letak = isi(bs, em, true, lembarMin(bs, em))!, r = potongan(bs, em)!;
    const hemat = Array.from({ length: Math.max(...letak.map((l) => l.lembar)) + 1 }, (_, n) => hematLembar(r, letak.filter((l) => l.lembar === n), K, kali));
    return { em, bs, hemat, sisa: hemat.reduce((x, y) => x + (y.potong ? y.potong.sisa.w * y.potong.sisa.h : 0), 0) - (hemat.length - 1) * K.w * K.h };
  };
  const selesai = (bs: Baris[], em: number, hemat: { letak: Letak[]; potong: Potong | null }[]): Tata => {
    const t = tumpuk(bs);
    return { em, baris: bs, potongan: daftar(bs, em)!, lembar: hemat.map((x) => x.letak.map((l) => ({ ...l, x: l.x + A4.tepi, y: l.y + A4.tepi, w: l.w - JARAK, h: l.h - JARAK }))), potong: hemat.map((x) => x.potong),
      kertas: K, mendatar: false, tumpuk: { w: t.w * em, h: t.h * em, y: t.y.map((y) => y * em) } };
  };
  /**
   * v1.34: ukuran huruf dari pengguna. Bagian yang terlalu lebar dikecilkan sendiri; bila tumpukannya terlalu tinggi, semuanya dikecilkan (em < 1).
   * Pembagian baris dipilih yang paling sedikit mengecilkan, lalu yang paling pas di papan dengan potongan sedikit.
   */
  function tataSendiri(): Tata | null {
    const potong = p.cara === 'potong', b = PAPAN[p.papan] || PAPAN['50x80'], lebar = (b.bulat ? 0.93 : 0.92) * b.w;
    type Pilih = { em: number; bs: Baris[]; mendatar: boolean; pokok: number; nilai: number; mentok: NonNullable<Tata['mentok']>; penuh?: Tata['penuh'] };
    const semua: Pilih[] = [];
    for (const n of pembagian(p)) {
      let bs: Baris[] | undefined = barisDari(p, n, ukur)?.map((x) => (potong ? { ...x, pecah: true } : x));
      if (!bs?.length) continue;
      const mentok: NonNullable<Tata['mentok']> = {}, susutnya: number[] = [], tinggi: Partial<Record<Peran, number>> = {};
      for (const r of BAGIAN) {
        const punya: Baris[] = bs.filter((x) => x.peran === r && !x.kecil);
        if (!punya.length) continue;
        const papan = lebar / Math.max(...punya.map((x) => dim(x).w)), kata = potong ? batasKertas(punya) : Infinity, f = Math.min(1, papan, kata) * (1 - 1e-9);
        if (f < 1 - 1e-6) { mentok[r] = papan <= kata ? 'papan' : 'kata'; bs = bs.map((x) => (punya.includes(x) ? { ...x, k: x.k * f } : x)); }
        susutnya.push(f); tinggi[r] = punya[0].k * f * tampak(ukur, punya[0].font);
      }
      const kecil = Math.min((tinggi.nama ?? Infinity) * BESAR.tanda, Math.min(...Object.values(tinggi)) * 0.7);
      bs = bs.map((x) => (x.kecil || x.peran === 'tanda' ? { ...x, k: Math.min(x.k, kecil / tampak(ukur, x.font), potong ? x.k * batasKertas([x]) * (1 - 1e-9) : Infinity) } : x));
      const t = tumpuk(bs), papan = skalaPapan(t.w, t.h, p.papan), rata = susutnya.reduce((x, y) => x + y, 0) / susutnya.length;
      for (const mendatar of potong ? [false] : [false, true]) {
        const kertasnya = potong ? Infinity : Math.min((mendatar ? H : W) * 0.94 / t.w, (mendatar ? W : H) * 0.94 / t.h), em = Math.min(1, papan, kertasnya);
        semua.push({ em, bs, mendatar, pokok: em * rata, nilai: Math.min(1.3, papan) * 0.97 ** bs.length * 0.985 ** (potong ? daftar(bs, em)!.length - bs.length : 0), mentok, penuh: em >= 1 - 1e-6 ? undefined : papan <= kertasnya ? 'papan' : 'kertas' });
      }
    }
    if (!semua.length) return null;
    const pokok = Math.max(...semua.map((x) => x.pokok)), setara = semua.filter((x) => x.pokok >= pokok * 0.999).sort((x, y) => y.nilai - x.nilai).slice(0, 8);
    const jumlah = (x: Pilih) => { const m = lembarMin(x.bs, x.em); return m < maks || isi(x.bs, x.em, true) ? m : maks + 1; };
    const pilih = potong ? setara.map((x) => ({ x, m: jumlah(x) })).sort((x, y) => x.m - y.m || y.x.nilai - x.x.nilai)[0].x : setara[0];
    const { bs, mendatar, mentok } = pilih;
    if (!potong) return { ...jadiUtuh(pilih.em, bs, mendatar), mentok, penuh: pilih.penuh };
    let { em, penuh } = pilih;
    while (!isi(bs, em, true)) { em *= 0.97; penuh = 'kertas'; if (em < 0.02) return null; }
    return { ...selesai(bs, em, rapikan(bs, em, 400).hemat), mentok, penuh };
  }
  type Calon = { bs: Baris[]; hi: number; s: number; besar: Record<Peran, number> }; // s = bobot pilihan: em × s dibandingkan
  const calon: Calon[] = [];
  let best: { em: number; c: Calon; mendatar: boolean } | null = null;
  const nilai = () => (best ? best.em * best.c.s : 0);
  if (sendiri) return tataSendiri();
  const besarnya = !PAPAN[p.papan]?.bulat && p.cara === 'potong', hukum = besarnya && maks > 2 ? 0.985 : 0.96; // kertas ditambah di papan besar = huruf besar lebih penting daripada sedikit guntingan
  for (const besar of [BESAR, BESAR_NAMA]) for (const n of pembagian(p)) for (const boleh of besarnya ? [false, true] : [false]) {
    const bs = barisDari(p, n, ukur, besar)?.map((b) => (boleh ? { ...b, pecah: true } : b));
    if (!bs?.length) continue;
    const c: Calon = { bs, hi: 0, s: hukum ** bs.length * (besar === BESAR ? 1 : 0.85), besar };
    const t = tumpuk(bs), papan = skalaPapan(t.w, t.h, p.papan);
    if (p.cara === 'utuh') {
      for (const mendatar of [false, true]) {
        const em = Math.min(papan, (mendatar ? H : W) * 0.94 / t.w, (mendatar ? W : H) * 0.94 / t.h);
        if (em * c.s > nilai() * 1.001) best = { em, c, mendatar };
      }
      continue;
    }
    let hi = Math.min(papan, batasKertas(bs), Math.sqrt((maks * W * H) / bs.reduce((s, x) => s + dim(x).w * dim(x).h, 0)));
    if (boleh) {
      const tambahan = (daftar(bs, hi)?.length || bs.length) - bs.length;
      if (!tambahan) continue; // sama dengan susunan tanpa memotong baris
      c.s *= hukum ** tambahan;
    }
    let lo = (nilai() * 1.001) / c.s;
    c.hi = hi; calon.push(c);
    if (hi <= lo || (lo > 0 && !isi(bs, lo))) continue;
    if (isi(bs, hi)) lo = hi; else for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (isi(bs, m)) lo = m; else hi = m; }
    if (lo * c.s > nilai()) best = { em: lo, c, mendatar: false };
  }
  if (!best) return null;
  if (p.cara === 'utuh') return jadiUtuh(best.em, best.c.bs, best.mendatar);
  function jadiUtuh(em: number, bs: Baris[], mendatar: boolean): Tata {
    const t = tumpuk(bs), LW = mendatar ? K.h : K.w, LH = mendatar ? K.w : K.h, tw = t.w * em, th = t.h * em;
    // latar penuh memakai seluruh lembar; selain itu dirapatkan ke atas atau ke kiri agar sisanya utuh
    const pakai = lingkaran ? { w: lingkaran, h: lingkaran } : { w: tw, h: th }, penuh = p.latar !== 'transparan' && !lingkaran;
    const potong = penuh ? null : garisPotong(LW, LH, A4.tepi + pakai.w + JARAK / 2, A4.tepi + pakai.h + JARAK / 2);
    const pusat = { x: potong?.arah === 'x' ? A4.tepi + pakai.w / 2 : LW / 2, y: potong?.arah === 'y' ? A4.tepi + pakai.h / 2 : LH / 2 };
    const lembar = [bs.map((b, i) => { const d = dim(b); return { i, lembar: 0, x: pusat.x - (d.w * em) / 2, y: pusat.y - th / 2 + t.y[i] * em, w: d.w * em, h: d.h * em, putar: false }; })];
    return { em, baris: bs, potongan: bs.map((b, baris) => ({ baris, teks: b.teks })), lembar, potong: [potong], kertas: K, pusat, mendatar, tumpuk: { w: tw, h: th, y: t.y.map((y) => y * em) } };
  }
  // kertas membatasi: manfaatkan celah untuk huruf yang lebih besar
  for (const c of [...calon].sort((a, b) => b.hi * b.s - a.hi * a.s).slice(0, 8)) if (c.hi * c.s > nilai() && isi(c.bs, c.hi, true)) { best = { em: c.hi, c, mendatar: false }; break; }
  for (let em = best.em * 1.01; em <= best.c.hi && isi(best.c.bs, em, true); em *= 1.01) best.em = em;
  const top = best;
  const batasPapan = (c: Calon) => { const t = tumpuk(c.bs); return skalaPapan(t.w, t.h, p.papan); };
  /** v1.34: papan besar yang sudah selebar papan: kertas yang tersedia dipakai membesarkan bagian per bagian, nama lebih dulu. */
  const longgar = besarnya && top.em >= 0.98 * batasPapan(top.c);
  if (maks > 1 && !longgar) { // lembar tambahan hanya dipakai bila hurufnya membesar lebih dari 5%
    const x = tataPapan({ ...p, lembar: maks - 1 }, ukur, kertas);
    if (x && x.em >= 0.95 * top.em) return x;
  }
  /** Isi ruang kosong di papan: tiap bagian dibesarkan paling banyak 15% selama muat dan tidak menambah lembar. */
  const besarkan = (c: Calon, em: number) => {
    const m = longgar ? maks : lembarMin(c.bs, em);
    let bs = c.bs, atasnya = Infinity; // urutan besar huruf dijaga: tidak pernah melewati 94% bagian di atasnya
    for (const peran of URUT) {
      const kena = (b: Baris) => (peran === 'tanda' ? b.kecil || b.peran === 'tanda' : b.peran === peran && !b.kecil);
      if (!bs.some(kena)) continue;
      const f = [...(longgar && peran !== 'tanda' ? [1.9, 1.75, 1.6, 1.45, 1.3] : []), 1.15, 1.08].find((x) => {
        const coba = bs.map((b) => (kena(b) ? { ...b, k: b.k * x } : b)), t = tumpuk(coba);
        return c.besar[peran] * x <= atasnya * 0.94 && skalaPapan(t.w, t.h, p.papan) >= em && isi(coba, em, false, m);
      }) || 1;
      if (f > 1) bs = bs.map((b) => (kena(b) ? { ...b, k: b.k * f } : b));
      atasnya = c.besar[peran] * f;
    }
    return bs;
  };
  const utama = (x: { bs: Baris[]; em: number }) => { const r = URUT.find((u) => x.bs.some((b) => b.peran === u && !b.kecil)), b = x.bs.find((y) => y.peran === r && !y.kecil)!; return x.em * b.k * tampak(ukur, b.font); };
  let jadi = rapikan(besarkan(top.c, top.em), top.em, 60);
  for (const c of calon) {
    const em = Math.min(c.hi, (top.em * top.c.s) / c.s);
    if (c === top.c || em * c.s < 0.97 * top.em * top.c.s || !isi(c.bs, em)) continue;
    const x = rapikan(besarkan(c, em), em, 60);
    if (x.sisa > jadi.sisa * 1.03 + 1 && (!besarnya || utama(x) >= 0.98 * utama(jadi))) jadi = x; // papan besar: kertas sisa tidak ditukar dengan nama yang lebih kecil
  }
  jadi = rapikan(jadi.bs, jadi.em, 1200);
  return selesai(jadi.bs, jadi.em, jadi.hemat);
}

/** Tinggi huruf kapital (mm) tiap bagian yang benar-benar tercetak. */
export const tinggiKapital = (t: Tata, ukur: Ukur): Partial<Record<Bagian, number>> => Object.fromEntries(BAGIAN.flatMap((r) => { const b = t.baris.find((x) => x.peran === r && !x.kecil); return b ? [[r, t.em * b.k * ukur(b.font, 'H').a]] : []; }));
/** v1.34: ukuran sendiri dari hasil sekarang dikali `f`, dibulatkan 0,1 mm. */
export const ukuranDari = (t: Tata, ukur: Ukur, f = 1): Partial<PapanOpsi> => Object.fromEntries(Object.entries(tinggiKapital(t, ukur)).map(([r, mm]) => [`tinggi_${r}`, Math.round(mm! * f * 10) / 10]));
/** v1.34: sebesar mungkin di papan ini: semua dibesarkan bersama sampai bagian utamanya (nama) mentok atau tinggi papan habis; bagian yang mentok lebih dulu berhenti di batasnya. */
export function sebesarMungkin(p: Papan, t: Tata, ukur: Ukur, kertas: Kertas = A4): Partial<PapanOpsi> {
  const utama = (URUT.find((r) => t.baris.some((b) => b.peran === r && !b.kecil)) || 'nama') as Bagian;
  const muat = (f: number) => { const x = tataPapan({ ...p, ...ukuranDari(t, ukur, f) }, ukur, kertas); return !!x && !x.penuh && !x.mentok?.[utama]; };
  let lo = 0.2, hi = 12;
  for (let i = 0; i < 12; i++) { const m = Math.sqrt(lo * hi); if (muat(m)) lo = m; else hi = m; }
  return ukuranDari(t, ukur, lo);
}
