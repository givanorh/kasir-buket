// v1.28: cetak langsung ke printer WiFi lewat IPP (Internet Printing Protocol, RFC 8010/8011) tanpa dialog Android.
// Murni: menyusun & membaca pesan biner, serta gambar PWG Raster (PWG 5102.4) dan URF (AirPrint). Pengiriman: `ThermalPrinter.httpPost`.
type Nilai = string | number | boolean | [number, number] | Atribut;
export interface Atribut { [k: string]: [tag: number, ...Nilai[]] }
export const T = { int: 0x21, bool: 0x22, enum: 0x23, col: 0x34, text: 0x41, name: 0x42, key: 0x44, uri: 0x45, charset: 0x47, lang: 0x48, mime: 0x49 };
export const OP = { print: 0x0002, job: 0x0009, printer: 0x000b };

const teks = new TextEncoder();
const angka = (n: number, b: number) => Array.from({ length: b }, (_, i) => (n >>> (8 * (b - 1 - i))) & 255);
export function gabung(parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function atribut(a: Atribut, anggota = false): (Uint8Array | number[])[] {
  const out: (Uint8Array | number[])[] = [];
  const isi = (tag: number, nama: string, v: Uint8Array | number[]) => { const n = teks.encode(nama); out.push([tag], angka(n.length, 2), n, angka(v.length, 2), v); };
  for (const [nama, [tag, ...nilai]] of Object.entries(a)) {
    if (anggota) isi(0x4a, '', teks.encode(nama));
    nilai.forEach((v, i) => {
      const n = i || anggota ? '' : nama;
      if (tag === T.col) { isi(tag, n, []); out.push(...atribut(v as Atribut, true)); isi(0x37, '', []); }
      else isi(tag, n, tag === T.bool ? [v ? 1 : 0] : typeof v === 'number' ? angka(v, 4) : teks.encode(String(v)));
    });
  }
  return out;
}
export const permintaan = (op: number, id: number, operasi: Atribut, tugas?: Atribut, data?: Uint8Array) => gabung([
  [2, 0], angka(op, 2), angka(id, 4), [1],
  ...atribut({ 'attributes-charset': [T.charset, 'utf-8'], 'attributes-natural-language': [T.lang, 'en'], ...operasi }),
  ...(tugas ? [[2], ...atribut(tugas)] : []), [3], data || [],
]);

/** Jawaban printer: kode status + semua atribut (isi koleksi dilewati). */
export function baca(b: Uint8Array): { status: number; a: Record<string, (string | number | boolean)[]> } {
  if (b.length < 9) throw new Error('Jawaban printer tidak dikenali');
  const v = new DataView(b.buffer, b.byteOffset, b.length), dec = new TextDecoder();
  const a: Record<string, (string | number | boolean)[]> = {};
  let at = 8, nama = '', dalam = 0;
  while (at < b.length) {
    const tag = b[at++];
    if (tag === 3) break;
    if (tag < 0x10) continue;
    const nl = v.getUint16(at), n = dec.decode(b.subarray(at + 2, at + 2 + nl)); at += 2 + nl;
    const vl = v.getUint16(at), x = at + 2; at = x + vl;
    if (tag === T.col) { dalam++; continue; }
    if (tag === 0x37) { dalam--; continue; }
    if (dalam) continue;
    if (n) { nama = n; a[nama] = []; }
    if (tag >= 0x40) a[nama]?.push(dec.decode(b.subarray(x, x + vl)));
    else if (tag === T.bool) a[nama]?.push(!!b[x]);
    else if (tag >= 0x20 && vl >= 4) a[nama]?.push(v.getInt32(x)); // resolusi: nilai mendatar
  }
  return { status: v.getUint16(2), a };
}

export interface Gambar { w: number; h: number; data: Uint8ClampedArray | Uint8Array; abu?: boolean } // RGBA; abu = cetak hitam-putih (1 kanal)
/** Kompresi baris PWG/URF: baris kembar dihitung sekali, lalu deret piksel sama / berbeda. `kali` = perbesar bulat (300 → 600 dpi). */
function padat(g: Gambar, kali: number): Uint8Array {
  const n = g.abu ? 1 : 3, W = g.w * kali, H = g.h * kali;
  let buf = new Uint8Array(1 << 16), at = 0;
  const muat = (k: number) => { if (at + k > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, at + k)); b.set(buf); buf = b; } };
  const d = g.data;
  const baris = (y: number) => { // tanpa alokasi per piksel: satu A4 300 dpi = 8,7 juta piksel
    const out = new Uint8Array(W * n);
    for (let x = 0, s = y * g.w * 4, o = 0; x < g.w; x++, s += 4) {
      const al = d[s + 3], p = 255 - al; // transparan = kertas putih
      const r = al === 255 ? d[s] : (d[s] * al) / 255 + p, h = al === 255 ? d[s + 1] : (d[s + 1] * al) / 255 + p, b = al === 255 ? d[s + 2] : (d[s + 2] * al) / 255 + p;
      for (let k = 0; k < kali; k++) if (n === 1) out[o++] = Math.round(0.299 * r + 0.587 * h + 0.114 * b); else { out[o++] = Math.round(r); out[o++] = Math.round(h); out[o++] = Math.round(b); }
    }
    return out;
  };
  const kembar = (a: Uint8Array, b: Uint8Array) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false; return true; };
  const sama = (a: Uint8Array, i: number, j: number) => { for (let k = 0; k < n; k++) if (a[i * n + k] !== a[j * n + k]) return false; return true; };
  let cur = g.h ? baris(0) : new Uint8Array(0);
  for (let y = 0; y < H;) {
    let ulang = 1, next = cur;
    while (y + ulang < H && ulang < 256) {
      if ((y + ulang) % kali === 0) { next = baris((y + ulang) / kali); if (!kembar(next, cur)) break; }
      ulang++;
    }
    muat(1 + W * (n + 1)); buf[at++] = ulang - 1;
    for (let x = 0; x < W;) {
      let r = 1;
      while (x + r < W && r < 128 && sama(cur, x, x + r)) r++;
      if (r > 1 || x + 1 >= W) { buf[at++] = r - 1; buf.set(cur.subarray(x * n, x * n + n), at); at += n; x += r; continue; }
      while (x + r < W && r < 128 && !(x + r + 1 < W && sama(cur, x + r, x + r + 1))) r++;
      buf[at++] = 257 - r; buf.set(cur.subarray(x * n, (x + r) * n), at); at += r * n; x += r;
    }
    y += ulang; cur = next;
  }
  return buf.slice(0, at);
}
/** PWG Raster, satu gambar per halaman. `mm` = ukuran kertas. */
export const pwg = (gs: Gambar[], dpi: number, mm: { w: number; h: number }, kali = 1): Uint8Array => gabung([teks.encode('RaS2'), ...gs.map((g) => halamanPwg(g, dpi, mm, kali))]);
function halamanPwg(g: Gambar, dpi: number, mm: { w: number; h: number }, kali: number): Uint8Array {
  const h = new Uint8Array(1796), v = new DataView(h.buffer), n = g.abu ? 1 : 3;
  h.set(teks.encode('PwgRaster'));
  const pt = (x: number) => Math.round((x / 25.4) * 72);
  const isi: [number, number][] = [[276, dpi], [280, dpi], [340, 1], [352, pt(mm.w)], [356, pt(mm.h)], [372, g.w * kali], [376, g.h * kali], [384, 8], [388, 8 * n], [392, g.w * kali * n],
    [400, g.abu ? 18 : 19], [420, n], [452, 1], [456, 1], [460, 1]];
  for (const [o, x] of isi) v.setUint32(o, x);
  return gabung([h, padat(g, kali)]);
}
/** URF (Apple Raster), format wajib printer AirPrint. */
export const urf = (gs: Gambar[], dpi: number, kali = 1): Uint8Array =>
  gabung([teks.encode('UNIRAST'), [0], angka(gs.length, 4), ...gs.flatMap((g) => [[g.abu ? 8 : 24, g.abu ? 0 : 1, 1, 4], angka(0, 8), angka(g.w * kali, 4), angka(g.h * kali, 4), angka(dpi, 4), angka(0, 8), padat(g, kali)])]);

export interface Mampu { nama: string; format: 'image/pwg-raster' | 'image/urf' | 'image/jpeg'; dpi: number; kertas: string[]; warna: boolean }
/** Pilih format & resolusi dari jawaban Get-Printer-Attributes. null = printer tidak bisa menerima cetak langsung. */
export function kemampuan(a: ReturnType<typeof baca>['a']): Mampu | null {
  const f = (a['document-format-supported'] || []).map(String), u = (a['urf-supported'] || []).map(String);
  const format = (['image/pwg-raster', 'image/urf', 'image/jpeg'] as const).find((x) => f.includes(x));
  if (!format) return null;
  const res = format === 'image/urf' ? u.filter((x) => /^RS\d/.test(x)).flatMap((x) => x.slice(2).split('-').map(Number)) : ((format === 'image/pwg-raster' && a['pwg-raster-document-resolution-supported']) || a['printer-resolution-supported'] || []).map(Number);
  const ada = res.filter((x) => x >= 150 && x <= 1200).sort((x, y) => x - y);
  return { nama: String(a['printer-make-and-model']?.[0] || a['printer-name']?.[0] || 'Printer'), format, dpi: format === 'image/jpeg' ? 300 : ada.find((x) => x >= 300) || ada.at(-1) || 300, kertas: (a['media-type-supported'] || []).map(String), warna: a['color-supported']?.[0] !== false };
}
/** Alasan printer berhenti, dalam bahasa sehari-hari. */
export function alasan(xs: (string | number | boolean)[] = []): string {
  const s = xs.join(' ');
  return /media-(empty|needed)|input-tray-missing/.test(s) ? 'Kertas habis atau belum terpasang' : /media-jam/.test(s) ? 'Kertas macet' : /cover-open|door-open/.test(s) ? 'Tutup printer terbuka'
    : /marker-supply-empty/.test(s) ? 'Tinta habis' : /marker-waste/.test(s) ? 'Penampung tinta penuh' : /media-size|media-mismatch/.test(s) ? 'Ukuran kertas di printer berbeda' : /offline|shutdown|paused|stopped/.test(s) ? 'Printer berhenti atau offline' : '';
}
