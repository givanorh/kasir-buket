// v1.28: cetak gambar ukuran pasti (kartu 55 × 91 mm, stiker A4). Urutan: printer WiFi langsung (IPP, tanpa dialog) →
// dialog cetak Android → dialog cetak browser.
import { getMeta, setMeta } from './db';
import { alasan, baca, kemampuan, OP, permintaan, pwg, T, urf, type Atribut, type Gambar, type Mampu } from './ipp';
import { ThermalPrinter } from './print';
import { toBase64 } from './print/escpos';
import { isNative } from './session';

export interface PrinterWifi extends Mampu { host: string; port: number; path: string; pakai: { kartu?: string; a4?: string } }
/** Printer WiFi milik perangkat ini (tidak ikut sinkron). */
export const printerWifi = () => getMeta<PrinterWifi | null>('printer_wifi', null);
export const simpanPrinter = (p: PrinterWifi | null) => setMeta('printer_wifi', p);
export const JENIS_KERTAS: Record<string, string> = { stationery: 'Kertas / stiker biasa (doff)', 'photographic-glossy': 'Stiker / kertas foto glossy', 'photographic-high-gloss': 'Kertas foto kilap tinggi', 'photographic-matte': 'Kertas foto doff', 'photographic-semi-gloss': 'Kertas foto semi kilap', labels: 'Stiker (label)', transparency: 'Stiker transparan', cardstock: 'Karton' };

const op = (p: { host: string; port: number; path: string }): Atribut => ({ 'printer-uri': [T.uri, `ipp://${p.host}:${p.port}/${p.path}`], 'requesting-user-name': [T.name, 'kasir'] });
async function kirim(p: { host: string; port: number; path: string }, b: Uint8Array, timeout: number) {
  const r = await ThermalPrinter.httpPost({ url: `http://${p.host}:${p.port}/${p.path}`, data: toBase64(b), timeout });
  if (r.status !== 200) throw new Error(`Printer menjawab HTTP ${r.status}`);
  return baca(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)));
}
/** Tanyai kemampuan printer; melempar galat bila alamatnya bukan printer yang bisa dicetak langsung. */
export async function kenali(at: { host: string; port?: number; path?: string }): Promise<PrinterWifi> {
  const p = { host: at.host.trim(), port: at.port || 631, path: at.path || 'ipp/print' };
  const m = kemampuan((await kirim(p, permintaan(OP.printer, 1, op(p)), 6000)).a);
  if (!m) throw new Error('Printer ditemukan, tetapi tidak menerima cetak langsung');
  const lama = await printerWifi();
  return { ...m, ...p, pakai: lama?.pakai || {} };
}

export interface Tugas { halaman: ((dpi: number) => Promise<HTMLCanvasElement>)[]; mm: { w: number; h: number }; nama: string; jenis: 'kartu' | 'a4'; abu?: boolean }
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Printer menarik kertas dari sisi pendek: gambar mendatar diputar 90°. */
function tegak(c: HTMLCanvasElement) {
  if (c.width <= c.height) return c;
  const o = document.createElement('canvas'); o.width = c.height; o.height = c.width;
  const g = o.getContext('2d')!; g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0);
  return o;
}
async function langsung(p: PrinterWifi, t: Tugas): Promise<string> {
  const kali = Math.max(1, Math.round(p.dpi / 300)), dpi = p.dpi / kali; // digambar ± 300 dpi, diperbesar bulat saat dikirim
  const mm = { w: Math.min(t.mm.w, t.mm.h), h: Math.max(t.mm.w, t.mm.h) }, abu = !!t.abu || !p.warna;
  const isi: Uint8Array[] = [], gs: Gambar[] = [];
  for (const h of t.halaman) {
    const c = tegak(await h(dpi));
    if (p.format === 'image/jpeg') {
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
      const g = o.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0);
      isi.push(Uint8Array.from(atob(o.toDataURL('image/jpeg', 0.95).split(',')[1]), (x) => x.charCodeAt(0)));
    } else gs.push({ w: c.width, h: c.height, data: c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, abu });
  }
  if (gs.length) isi.push(p.format === 'image/urf' ? urf(gs, p.dpi, kali) : pwg(gs, p.dpi, mm, kali));
  const kertas = p.pakai[t.jenis] || (p.kertas.includes('stationery') ? 'stationery' : '');
  const tepi: Atribut = t.jenis === 'kartu' ? Object.fromEntries(['top', 'bottom', 'left', 'right'].map((s) => [`media-${s}-margin`, [T.int, 0]])) : {}; // kartu tanpa tepi
  for (const data of isi) {
    const pesan = permintaan(OP.print, 2, { ...op(p), 'job-name': [T.name, t.nama], 'document-format': [T.mime, p.format] }, {
      copies: [T.int, 1], 'media-col': [T.col, { 'media-size': [T.col, { 'x-dimension': [T.int, Math.round(mm.w * 100)], 'y-dimension': [T.int, Math.round(mm.h * 100)] }], ...tepi, ...(kertas ? { 'media-type': [T.key, kertas] } : {}) }],
      'print-quality': [T.enum, 5], 'print-color-mode': [T.key, abu ? 'monochrome' : 'color'], 'print-scaling': [T.key, p.format === 'image/jpeg' && t.jenis === 'kartu' ? 'fill' : 'none'],
    }, data);
    let r = await kirim(p, pesan, 90000);
    for (let i = 0; i < 40 && (r.status === 0x0507 || r.status === 0x0506); i++) { await tunggu(3000); r = await kirim(p, pesan, 90000); } // masih mencetak tugas sebelumnya
    if (r.status >= 0x0100) throw new Error(`Printer menolak tugas (kode ${r.status.toString(16)})`);
  }
  await tunggu(1500);
  const a = (await kirim(p, permintaan(OP.printer, 3, op(p)), 6000).catch(() => null))?.a;
  return alasan(a?.['printer-state-reasons']);
}

const png = (c: HTMLCanvasElement) => c.toDataURL('image/png').split(',')[1];
/** Hasil: 'langsung' (terkirim ke printer WiFi) atau 'dialog'. `masalah` = pesan printer, mis. kertas habis. */
export async function cetakLembar(t: Tugas): Promise<{ cara: 'langsung' | 'dialog' | 'uji'; masalah?: string }> {
  const w = window as unknown as { __KB_TEST__?: boolean; __KB_LEMBARLOG__?: unknown[] };
  if (w.__KB_TEST__) {
    (w.__KB_LEMBARLOG__ ||= []).unshift({ nama: t.nama, mm: t.mm, png: await Promise.all(t.halaman.map(async (h) => png(await h(100)))) });
    return { cara: 'uji' };
  }
  let masalah = '';
  if (isNative()) {
    const p = await printerWifi();
    if (p) {
      try { return { cara: 'langsung', masalah: await langsung(p, t) }; } catch (e) {
        // alamat printer bisa berganti setelah router dinyalakan ulang: cari lagi berdasarkan nama, lalu ulangi sekali
        const baru = (await ThermalPrinter.discoverPrinters({ ms: 4000 }).catch(() => ({ printers: [] }))).printers.find((x) => x.name === p.nama || x.name.includes(p.nama) || p.nama.includes(x.name));
        if (baru && baru.host !== p.host) { const q = { ...p, host: baru.host, port: baru.port, path: baru.path }; await simpanPrinter(q); try { return { cara: 'langsung', masalah: await langsung(q, t) }; } catch { /* dialog di bawah */ } }
        masalah = `${p.nama} tidak bisa dicetak langsung (${(e as Error).message}). Memakai dialog cetak.`;
      }
    }
    const images: string[] = [];
    for (const h of t.halaman) images.push(png(await h(300)));
    await ThermalPrinter.printImage({ data: images[0], images, name: t.nama, widthMm: t.mm.w, heightMm: t.mm.h });
    return { cara: 'dialog', masalah };
  }
  const urls: string[] = [];
  for (const h of t.halaman) { const c = await h(300); urls.push(URL.createObjectURL(await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar'))), 'image/png')))); }
  await new Promise<void>((resolve) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(f);
    const d = f.contentWindow!.document;
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${t.nama}</title><style>@page { size: ${t.mm.w}mm ${t.mm.h}mm; margin: 0 } html, body { margin: 0; padding: 0 }
      img { display: block; width: ${t.mm.w}mm; height: ${t.mm.h}mm; break-after: page } img:last-child { break-after: auto }</style></head><body>${urls.map((u) => `<img src="${u}">`).join('')}</body></html>`);
    d.close();
    Promise.all([...d.images].map((i) => i.decode().catch(() => undefined))).then(() => {
      try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { /* abaikan */ }
      setTimeout(() => { f.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); resolve(); }, 1000);
    });
  });
  return { cara: 'dialog' };
}
