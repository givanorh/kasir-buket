import test from 'node:test';
import assert from 'node:assert/strict';
import { miripPrinter, printerTunggal, siapDituju, untukAndroid, urutPrinter } from '../src/lib/print/bt.ts';
import { DEFAULT_DEVICE_CONFIG, type DeviceConfig } from '../src/lib/store.ts';
import { canBeStation, printerHere } from '../src/lib/print/index.ts';

const alat = (name: string, address: string, printer = false) => ({ name, address, type: 1, printer });

test('v1.32.2: printer dikenali dari nama atau kelas perangkat, headset & jam tidak', () => {
  for (const n of ['RPP02N', 'MTP-II', 'POS-58', 'Thermal Printer', 'BlueTooth Printer', 'EPPOS58D', 'XP-P323B', 'GP-1324D', 'IWARE MP-58', 'PANDA PRJ-58D']) assert.ok(miripPrinter({ name: n, address: 'A' }), n);
  for (const n of ['Galaxy Buds2 Pro', 'Galaxy Watch5', 'JBL GO 3', 'Avanza', 'Mi Band 7', '']) assert.ok(!miripPrinter({ name: n, address: 'A' }), n);
  assert.ok(miripPrinter(alat('Q80', 'A', true)), 'kelas perangkat = printer');
});

test('v1.32.2: printer di urutan atas; dipilihkan hanya bila tepat satu', () => {
  const buds = alat('Galaxy Buds2', '1'), a = alat('RPP02N', '2'), b = alat('POS-58', '3');
  assert.deepEqual(urutPrinter([buds, a, b]).map((d) => d.address), ['2', '3', '1']);
  assert.equal(printerTunggal([buds, a])?.address, '2');
  assert.equal(printerTunggal([buds, a, b]), undefined);
  assert.equal(printerTunggal([buds]), undefined);
});

test('v1.32.2: Android tidak memakai dialog cetak sistem; setelan lain tidak berubah', () => {
  const c = untukAndroid(DEFAULT_DEVICE_CONFIG);
  assert.deepEqual([c.printers.kasir.mode, c.printers.produksi.mode], ['bluetooth', 'relay']);
  assert.equal(DEFAULT_DEVICE_CONFIG.printers.kasir.mode, 'system', 'bawaan web tetap');
  const toko: DeviceConfig = { ...DEFAULT_DEVICE_CONFIG, printers: { kasir: { mode: 'bluetooth', address: 'AA', name: 'RPP', width: 58, copies: 2 }, produksi: { mode: 'lan', host: '192.168.1.5', width: 80, copies: 1 } } };
  assert.deepEqual(untukAndroid(toko), toko, 'tablet yang sudah diatur');
});

test('v1.32.2: printer yang belum dipilih tidak dianggap siap', () => {
  assert.deepEqual([{ mode: 'bluetooth' }, { mode: 'bluetooth', address: 'A' }, { mode: 'lan' }, { mode: 'lan', host: 'h' }, { mode: 'relay' }].map((p) => siapDituju(p as never)), [false, true, false, true, false]);
  const kosong = untukAndroid(DEFAULT_DEVICE_CONFIG);
  assert.equal(printerHere(kosong, true), null);
  assert.equal(canBeStation({ ...kosong, printers: { ...kosong.printers, produksi: { mode: 'bluetooth', width: 58, copies: 1 } } }), false);
});
