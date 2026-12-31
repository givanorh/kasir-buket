// Pengiriman ke printer: Bluetooth/LAN (Android), dialog cetak (web), atau relay lewat sinkron ke perangkat lain.
import { registerPlugin } from '@capacitor/core';
import { setStationMode } from '../tab';
import { liveQuery, type Subscription } from 'dexie';
import { db, getMeta, setMeta } from '../db';
import { api, getSession, isNative } from '../session';
import { getDeviceConfig, newId, save, setDeviceConfig, type DeviceConfig, type PrinterConfig } from '../store';
import type { Order, PrintJob, PrintTarget } from '../types';
import { encode, layout, toBase64, type Line } from './escpos';
import { siapDituju, type AlatBt } from './bt';
import { seenRecently } from '../errlog';
import { buildStruk, buildTiket } from './receipts';

export interface ThermalPrinterPlugin {
  listPaired(): Promise<{ devices: AlatBt[]; enabled?: boolean }>;
  /** v1.32.2: `jejak` = cara menyambung yang dipakai, untuk log */
  printBluetooth(o: { address: string; data: string }): Promise<{ jejak?: string } | void>;
  /** v1.32.2: buka layar Bluetooth Android */
  openBluetoothSettings(): Promise<void>;
  printTcp(o: { host: string; port: number; data: string; timeout?: number }): Promise<void>;
  /** v1.11: layar tetap menyala (Mode Stasiun cetak) */
  keepAwake(o: { on: boolean }): Promise<void>;
  /** v1.11: bagikan gambar (base64 PNG) lewat lembar bagikan Android */
  shareImage(o: { data: string; name: string; text?: string }): Promise<void>;
  /** v1.14: cetak gambar (base64 PNG) satu halaman berukuran widthMm × heightMm lewat layanan cetak Android */
  printImage(o: { data?: string; images?: string[]; name?: string; widthMm: number; heightMm: number }): Promise<void>; // v1.28: `images` = beberapa halaman
  /** v1.28: kirim pesan IPP (base64) ke printer di jaringan toko; hanya alamat lokal */
  httpPost(o: { url: string; data: string; timeout?: number }): Promise<{ status: number; data: string }>;
  /** v1.28: cari printer WiFi (mDNS _ipp._tcp) selama `ms` */
  discoverPrinters(o: { ms?: number }): Promise<{ printers: { name: string; host: string; port: number; path: string }[] }>;
  /** v1.17: buka link Google Maps di WebView tersembunyi, tunggu JavaScript Google menulis pin (!3d…!4d…) ke URL */
  resolveMapsUrl(o: { url: string; timeoutMs?: number }): Promise<{ lat: number; lng: number; url: string }>;
  /** v1.18: unduh APK rilis (github.com) lalu buka layar Pasang Android; progres lewat event updateProgress { pct } */
  installApk(o: { url: string; version: string }): Promise<void>;
  addListener(ev: 'updateProgress', fn: (e: { pct: number }) => void): Promise<{ remove: () => void }>;
}
export const ThermalPrinter = registerPlugin<ThermalPrinterPlugin>('ThermalPrinter');

/** Log cetak di memori (untuk pratinjau & pengujian). */
export const printLog: { target: string; mode: string; at: string; lines: string[] }[] = [];
(globalThis as any).__KB_PRINTLOG__ = printLog;

export function previewText(doc: Line[], width: 58 | 80): string[] {
  return layout(doc, width).map((r) => {
    const cols = width === 80 ? 48 : 32;
    const w = r.size === 2 ? Math.floor(cols / 2) : cols;
    const pad = r.align === 'center' ? Math.floor((w - r.text.length) / 2) : r.align === 'right' ? w - r.text.length : 0;
    const t = ' '.repeat(Math.max(0, pad)) + r.text;
    return r.size === 2 ? t.split('').join(' ') : t; // tampilan lebar ganda di pratinjau
  });
}

function printViaBrowser(doc: Line[], width: 58 | 80): Promise<void> {
  return new Promise((resolve) => {
    const lines = layout(doc, width);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const body = lines.map((r) => `<div class="${r.bold ? 'b ' : ''}${r.size === 2 ? 's2 ' : ''}${r.align}">${esc(r.text) || '&nbsp;'}</div>`).join('');
    // ukuran huruf dihitung agar tepat `cols` karakter per baris (lebar karakter Courier = 0,6 em)
    const cols = width === 80 ? 48 : 32;
    const paper = width - 6;
    const fs = (paper / cols / 0.6).toFixed(3);
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @page { size: ${width}mm auto; margin: 0 }
      body { margin: 0; padding: 2mm 3mm; width: ${paper}mm; font-family: 'Courier New', Courier, monospace; font-size: ${fs}mm; line-height: 1.22; color: #000 }
      div { white-space: pre; overflow: hidden }
      .b { font-weight: bold } .s2 { font-size: ${(Number(fs) * 2).toFixed(3)}mm; line-height: 1.1 }
      .center { text-align: center } .right { text-align: right }
    </style></head><body>${body}</body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(f);
    const w = f.contentWindow!;
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => {
      try { w.focus(); w.print(); } catch { /* abaikan */ }
      setTimeout(() => { f.remove(); resolve(); }, 1000);
    }, 150);
  });
}

/** Kirim satu dokumen ke printer sesuai konfigurasi perangkat. */
export async function sendToPrinter(target: string, cfg: PrinterConfig, doc: Line[]): Promise<void> {
  const copies = Math.max(1, Math.min(5, cfg.copies || 1));
  printLog.unshift({ target, mode: cfg.mode, at: new Date().toISOString(), lines: previewText(doc, cfg.width) });
  printLog.length = Math.min(printLog.length, 20);
  for (let i = 0; i < copies; i++) {
    if (cfg.mode === 'bluetooth' || cfg.mode === 'lan') {
      if (!isNative()) throw new Error('Printer Bluetooth/LAN hanya bisa dari aplikasi Android');
      const data = toBase64(encode(doc, cfg.width));
      if (cfg.mode === 'bluetooth') {
        if (!cfg.address) throw new Error('Printer Bluetooth belum dipilih. Buka Pengaturan › Printer');
        await ThermalPrinter.printBluetooth({ address: cfg.address, data });
      } else {
        if (!cfg.host) throw new Error('Alamat IP printer belum diisi');
        await ThermalPrinter.printTcp({ host: cfg.host, port: cfg.port || 9100, data, timeout: 5000 });
      }
    } else if (cfg.mode === 'system') {
      if (isNative()) throw new Error('Aplikasi Android tidak bisa mencetak lewat dialog sistem. Pilih Bluetooth di Pengaturan › Printer');
      if ((window as any).__KB_TEST__) continue; // mode uji otomatis: tanpa dialog cetak
      await printViaBrowser(doc, cfg.width);
    }
  }
}

export async function docFor(order: Order, kind: 'struk' | 'tiket', copyLabel?: string) {
  const st = await db.settings.get('toko');
  if (kind === 'tiket') {
    const outlet = order.outlet_id ? await db.outlets.get(order.outlet_id) : undefined;
    return buildTiket(order, st, { copyLabel, outletName: outlet?.name });
  }
  const pays = await db.payments.where('order_id').equals(order.id).toArray();
  let pointsBalance: number | undefined;
  let memberNo: string | undefined;
  const cust = order.customer_id ? await db.customers.get(order.customer_id) : undefined;
  if (cust?.member) {
    memberNo = cust.phone;
    const mine = (await db.orders.where('customer_id').equals(cust.id).toArray()).filter((o) => !o.void);
    pointsBalance = mine.reduce((s, o) => s + (o.points_earned || 0) - (o.points_redeemed || 0), 0);
  }
  return buildStruk(order, pays, st, { copyLabel, pointsBalance, memberNo });
}

export interface PrintResult { target: PrintTarget; ok: boolean; mode: string; error?: string; copies?: number }

/** v1.32.2: catat hasil cetak ke log server (Pengaturan › Log server) agar gangguan printer bisa dilacak dari jauh. Tanpa alamat printer. */
export function catatCetak(level: 'info' | 'warn', apa: string, cfg: PrinterConfig, hasil: string) {
  const message = `Cetak ${apa} (${cfg.mode}${cfg.mode === 'bluetooth' ? ` "${cfg.name || 'belum dipilih'}"` : ''}): ${hasil}`;
  if (!getSession().token || seenRecently(message)) return;
  api('/api/client-log', { body: { level, message, version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '', page: location.hash }, timeout: 20000 }).catch(() => {});
}

/** Ringkasan pengaturan printer satu perangkat untuk log server (tanpa alamat printer). */
export function printerSummary(cfg: DeviceConfig): string {
  const a = cfg.printers.kasir, b = cfg.printers.produksi;
  const same = a.mode === b.mode && ((a.mode === 'bluetooth' && !!a.address && a.address === b.address) || (a.mode === 'lan' && !!a.host && a.host === b.host));
  return `struk ${a.mode} x${a.copies || 1}, tiket ${b.mode} x${b.copies || 1}, ${same ? 'printer SAMA' : 'printer berbeda'}, stasiun: ${cfg.stationTargets.join('+') || 'tidak'}`;
}
/**
 * v1.20: tiket perangkai tercetak dua kali. Sekali per perangkat, jumlah salinan tiket dikembalikan ke 1 (owner tetap
 * boleh menaikkannya lagi). Mengembalikan ringkasan pengaturan sebelum diubah, atau null bila sudah pernah dijalankan.
 */
export async function resetTicketCopies(): Promise<string | null> {
  if (await getMeta<boolean>('ticket_copies_reset', false)) return null;
  const cfg = await getDeviceConfig();
  const before = printerSummary(cfg);
  const p = cfg.printers.produksi;
  if ((p.copies || 1) > 1) await setDeviceConfig({ ...cfg, printers: { ...cfg.printers, produksi: { ...p, copies: 1 } } });
  await setMeta('ticket_copies_reset', true);
  return `${before}${(p.copies || 1) > 1 ? ` -> salinan tiket diubah ${p.copies} menjadi 1` : ''}`;
}

/**
 * Cetak transaksi ke target yang diminta. Target bermode relay dikirim sebagai print_job
 * (kecuali `skipRelay`, mis. saat checkout yang sudah membuat job di transaksi yang sama).
 */
export async function printOrder(order: Order, targets: PrintTarget[] = ['kasir', 'produksi'], opts: { skipRelay?: boolean; copyLabel?: string } = {}): Promise<PrintResult[]> {
  const cfg = await getDeviceConfig();
  const results: PrintResult[] = [];
  for (const target of targets) {
    const pc = cfg.printers[target];
    const kind = target === 'kasir' ? 'struk' : 'tiket';
    if (pc.mode === 'none') { results.push({ target, ok: true, mode: 'none' }); continue; }
    if (pc.mode === 'relay') {
      if (!opts.skipRelay) {
        await save<PrintJob>('print_jobs', newId('j'), { target, order_id: order.id, kind, status: 'pending', from_device: getSession().deviceId, ...(opts.copyLabel ? { copy_label: opts.copyLabel } : {}) });
      }
      results.push({ target, ok: true, mode: 'relay' });
      continue;
    }
    try {
      await sendToPrinter(target, pc, await docFor(order, kind, opts.copyLabel));
      results.push({ target, ok: true, mode: pc.mode, copies: Math.max(1, pc.copies || 1) });
    } catch (e) {
      const error = (e as Error).message || String(e);
      catatCetak('warn', kind, pc, error);
      results.push({ target, ok: false, mode: pc.mode, error });
    }
  }
  return results;
}

// ---------------- stasiun cetak (mis. HP/tablet di ruang perangkai) ----------------
// Satu stasiun melayani semua cabang (v1.11). Status "printing" hanya disimpan lokal (tidak dikirim ke server) untuk
// menghemat kuota tunnel: per tiket cukup satu tulis sinkron (done/error). Gagal cetak dicoba ulang otomatis
// maks. 3 kali dengan jeda 30 detik (printer mati sebentar, Bluetooth putus).
let stationSub: Subscription | null = null;
let retryTimer: ReturnType<typeof setInterval> | null = null;
const inFlight = new Set<string>();
const attempts = new Map<string, { n: number; at: number }>();
export const STATION_RETRY = { max: 3, waitMs: 30000 };

/** Boleh dicoba ulang otomatis? (murni, diuji) */
export function autoRetryDue(a: { n: number; at: number } | undefined, now: number, max = STATION_RETRY.max, waitMs = STATION_RETRY.waitMs): boolean {
  return !!a && a.n < max && now - a.at >= waitMs;
}

export async function startPrintStation() {
  stopPrintStation();
  const cfg = await getDeviceConfig();
  const targets = cfg.stationTargets.filter((t) => cfg.printers[t].mode !== 'relay' && cfg.printers[t].mode !== 'none');
  if (!targets.length) return;
  setStationMode(true);
  const since = Date.now() - 24 * 3600 * 1000; // job lebih tua dari 24 jam tidak dicetak otomatis
  const run = async (job: PrintJob) => {
    if (!targets.includes(job.target) || inFlight.has(job.id)) return;
    if (new Date(job.created_at || 0).getTime() < since) return;
    inFlight.add(job.id);
    const me = getSession().deviceId;
    try {
      await db.print_jobs.update(job.id, { status: 'printing', printed_by: me }); // lokal saja
      const order = await db.orders.get(job.order_id);
      if (!order) throw new Error('Transaksi belum tersinkron');
      // v1.24.4: saat stasiun baru aktif, tiket lama milik pesanan yang sudah selesai/batal ditutup tanpa dicetak
      if (job.kind === 'tiket' && !ticketNeeded(order) && isStale(job)) { await closeJob(job); return; }
      await sendToPrinter(job.target, cfg.printers[job.target], await docFor(order, job.kind, job.copy_label));
      attempts.delete(job.id);
      await save<PrintJob>('print_jobs', job.id, { status: 'done', printed_by: me, printed_at: new Date().toISOString(), error: '' });
    } catch (e) {
      const a = attempts.get(job.id);
      attempts.set(job.id, { n: (a?.n || 0) + 1, at: Date.now() });
      await save<PrintJob>('print_jobs', job.id, { status: 'error', printed_by: me, error: (e as Error).message });
    } finally {
      inFlight.delete(job.id);
    }
  };
  stationSub = liveQuery(() => db.print_jobs.where('status').equals('pending').toArray()).subscribe(async (jobs) => {
    for (const job of jobs) await run(job);
  });
  retryTimer = setInterval(async () => {
    const errs = await db.print_jobs.where('status').equals('error').toArray();
    for (const j of errs) if (autoRetryDue(attempts.get(j.id), Date.now())) await run(j);
  }, 10000);
}

export function stopPrintStation() {
  setStationMode(false);
  stationSub?.unsubscribe();
  stationSub = null;
  if (retryTimer) clearInterval(retryTimer);
  retryTimer = null;
}

const STALE_MS = 2 * 60 * 1000;
const isStale = (j: Pick<PrintJob, 'created_at'>, now = Date.now(), staleMs = STALE_MS) => now - new Date(j.created_at || now).getTime() > staleMs;
/** Tiket produksi masih diperlukan perangkai? Tidak bila pesanannya Ready, selesai, batal, atau terhapus (murni, diuji). */
export const ticketNeeded = (o?: Pick<Order, 'void' | 'deleted' | 'history_hidden' | 'production_status' | 'fulfillment'>) => !o || (!o.void && !o.deleted && !o.history_hidden && o.fulfillment !== 'sekarang' && o.production_status !== 'selesai');
/** Tiket produksi yang belum tercetak dan masih perlu ditindaklanjuti (murni, diuji). */
export const openTickets = <J extends Pick<PrintJob, 'status' | 'created_at' | 'target' | 'order_id'>>(jobs: J[], orders: Map<string, Order>, now = Date.now()): J[] =>
  jobs.filter((j) => j.target === 'produksi' && j.status !== 'done' && (ticketNeeded(orders.get(j.order_id)) || !isStale(j, now)));

/** Perangkat ini tersambung langsung ke printer perangkai tetapi belum mencetak tiket kiriman perangkat lain. */
export const canBeStation = (cfg: DeviceConfig) => siapDituju(cfg.printers.produksi) && !cfg.stationTargets.includes('produksi');
/** Printer untuk "Cetak di sini": printer perangkai, lalu printer struk, lalu dialog cetak browser. */
export function printerHere(cfg: DeviceConfig, native = isNative()): PrinterConfig | null {
  const { produksi, kasir } = cfg.printers;
  const p = [produksi, kasir].find((x) => siapDituju(x) || (x.mode === 'system' && !native)) || (native ? null : { ...produksi, mode: 'system' as const });
  return p && { ...p, copies: 1 };
}
/** Tutup tiket tanpa mencetak lewat stasiun. */
export const closeJob = (job: PrintJob) => save<PrintJob>('print_jobs', job.id, { status: 'done', manual: true, printed_by: getSession().deviceId, error: '' });
/** Cetak satu tiket tertunda dari perangkat ini, lalu keluarkan dari antrean. */
export async function printJobHere(job: PrintJob): Promise<void> {
  const pc = printerHere(await getDeviceConfig());
  if (!pc) throw new Error('Perangkat ini belum punya printer. Atur di Pengaturan › Printer');
  const order = await db.orders.get(job.order_id);
  if (!order) throw new Error('Transaksi belum tersinkron');
  await sendToPrinter(job.target, pc, await docFor(order, job.kind, job.copy_label));
  await closeJob(job);
}

/** Ringkasan antrean cetak relay milik perangkai lain, untuk indikator stasiun di Kasir (murni, diuji). */
export function stationHealth(jobs: Pick<PrintJob, 'status' | 'created_at' | 'printed_at' | 'target' | 'manual'>[], now = Date.now(), staleMs = STALE_MS) {
  const prod = jobs.filter((j) => j.target === 'produksi');
  const waiting = prod.filter((j) => j.status === 'pending' || j.status === 'printing');
  const stale = waiting.filter((j) => isStale(j, now, staleMs));
  const errors = prod.filter((j) => j.status === 'error');
  const last = prod.filter((j) => j.status === 'done' && j.printed_at && !j.manual).map((j) => j.printed_at!).sort().pop() || null;
  const state: 'ok' | 'wait' | 'warn' = stale.length || errors.length ? 'warn' : waiting.length ? 'wait' : 'ok';
  return { waiting: waiting.length, stale: stale.length, errors: errors.length, lastPrinted: last, state };
}

export async function retryJob(job: PrintJob) {
  await save<PrintJob>('print_jobs', job.id, { status: 'pending', error: '' });
}
