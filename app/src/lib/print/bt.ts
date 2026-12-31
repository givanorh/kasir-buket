// v1.32.2: pemilihan printer Bluetooth di aplikasi Android (murni, tanpa I/O).
import type { DeviceConfig, PrinterConfig } from '../store';

/** `type` dari Android: 1 klasik, 2 BLE saja, 3 keduanya. `printer` = kelas perangkat Bluetooth "imaging". */
export interface AlatBt { name: string; address: string; type?: number; printer?: boolean }

const NAMA_PRINTER = /print|thermal|receipt|struk|\bpos|pos\b|rpp|mtp|mpt|ppt|eppos|iware|panda|zjiang|\bzj|\bxp-|\bgp-|\bvsc|bluetooth ?printer|\b(58|80)(mm)?\b/i;
export const miripPrinter = (d: AlatBt) => !!d.printer || NAMA_PRINTER.test(d.name || '');
/** Yang mirip printer di atas, sisanya (headset, jam, speaker) di bawah; urutan asli dipertahankan. */
export const urutPrinter = (list: AlatBt[]) => [...list.filter(miripPrinter), ...list.filter((d) => !miripPrinter(d))];
/** Satu-satunya perangkat mirip printer → dipilihkan. Lebih dari satu atau tidak ada → pengguna yang memilih. */
export const printerTunggal = (list: AlatBt[]) => { const p = list.filter(miripPrinter); return p.length === 1 ? p[0] : undefined; };

/**
 * "Dialog cetak sistem" tidak mengenal printer Bluetooth thermal, dan di WebView Android JavaScript tidak bisa memicu cetak (dokumentasi Android).
 * Setelan itu (dulu bawaan) dibaca sebagai Bluetooth yang belum dipilih, sehingga kasir mendapat pesan yang jelas.
 */
export function untukAndroid(cfg: DeviceConfig): DeviceConfig {
  const ubah = (p: PrinterConfig): PrinterConfig => (p.mode === 'system' ? { ...p, mode: 'bluetooth' } : p);
  return { ...cfg, printers: { kasir: ubah(cfg.printers.kasir), produksi: ubah(cfg.printers.produksi) } };
}
/** Printer sudah bisa dituju langsung dari perangkat ini. */
export const siapDituju = (p: Pick<PrinterConfig, 'mode' | 'address' | 'host'>) => (p.mode === 'bluetooth' && !!p.address) || (p.mode === 'lan' && !!p.host);
