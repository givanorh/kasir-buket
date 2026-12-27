// v1.24.4: tiket produksi tertunda bisa ditindaklanjuti (cetak di sini, hapus dari antrean, jadikan stasiun cetak).
// Kasus asal: 26 Des 2026, HP Kasir (relay) mengirim 8 tiket, tidak satu pun perangkat menjadi stasiun cetak; tablet mencetak langsung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canBeStation, openTickets, printerHere, stationHealth, ticketNeeded } from '../src/lib/print/index.ts';
import { relayTargets, type DeviceConfig } from '../src/lib/store.ts';

const now = Date.parse('2026-12-27T04:16:00Z');
const ago = (m: number) => new Date(now - m * 60000).toISOString();
const job = (order_id: string, m: number, x: object = {}) => ({ id: `j-${order_id}`, target: 'produksi' as const, kind: 'tiket' as const, order_id, status: 'pending' as const, created_at: ago(m), ...x });
const dev = (produksi: object, kasir: object = {}, stationTargets: ('kasir' | 'produksi')[] = []): DeviceConfig => ({
  outletId: 'outlet-utama', autoPrint: true, stationTargets,
  printers: { kasir: { mode: 'system', width: 58, copies: 1, ...kasir }, produksi: { mode: 'relay', width: 80, copies: 1, ...produksi } },
});

test('tiket pesanan selesai, batal, atau terhapus tidak lagi dianggap tertunda; tiket baru < 2 menit masih menunggu', () => {
  assert.deepEqual([{ production_status: 'antri' }, { production_status: 'siap' }, { production_status: 'selesai' }, { production_status: 'antri', void: true }, { production_status: 'antri', deleted: true }, undefined].map((o) => ticketNeeded(o as any)), [true, true, false, false, false, true]);
  const orders = new Map(Object.entries({ hk1: { production_status: 'selesai' }, hk4: { production_status: 'antri' }, baru: { production_status: 'selesai' } })) as any;
  const jobs = [job('hk1', 1000), job('hk4', 1060), job('baru', 1), job('cetak', 30, { status: 'done', printed_at: ago(29) })];
  const open = openTickets(jobs, orders, now);
  assert.deepEqual(open.map((j) => j.order_id), ['hk4', 'baru']);
  const h = stationHealth([...open, jobs[3]], now);
  assert.deepEqual([h.state, h.stale, h.waiting, h.lastPrinted], ['warn', 1, 2, ago(29)]);
});

test('pesanan Ready tidak pernah mengirim tiket produksi ke stasiun (8 dari 9 tiket tertunda di toko berasal dari sini)', () => {
  const hp = dev({}); // struk dari perangkat ini, tiket lewat stasiun
  assert.deepEqual(['sekarang', 'ambil', 'antar'].map((f) => relayTargets(hp, f as any)), [[], ['produksi'], ['produksi']]);
  assert.deepEqual(relayTargets(dev({}, { mode: 'relay' }), 'sekarang'), ['kasir'], 'struk tetap dikirim');
  assert.deepEqual(relayTargets({ ...hp, autoPrint: false }, 'ambil'), []);
  assert.deepEqual(relayTargets(dev({ mode: 'bluetooth', address: 'AA' }), 'ambil'), [], 'tablet mencetak sendiri');
  assert.equal(ticketNeeded({ production_status: 'siap', fulfillment: 'sekarang' } as any), false, 'Ready belum lunas juga tanpa tiket');
});

test('tiket yang ditutup manual tidak membuat stasiun terlihat aktif', () => {
  const h = stationHealth([job('a', 30, { status: 'done', manual: true, printed_at: ago(1) })], now);
  assert.deepEqual([h.state, h.lastPrinted], ['ok', null]);
});

test('hanya perangkat yang tersambung langsung (Bluetooth/LAN) dan belum menjadi stasiun yang ditawari menjadi stasiun', () => {
  assert.equal(canBeStation(dev({ mode: 'bluetooth', address: 'AA' })), true, 'tablet kasir');
  assert.equal(canBeStation(dev({ mode: 'bluetooth', address: 'AA' }, {}, ['produksi'])), false, 'sudah stasiun');
  assert.deepEqual(['relay', 'system', 'none'].map((mode) => canBeStation(dev({ mode }))), [false, false, false]);
});

test('"Cetak di sini" memakai printer perangkai bila tersambung, lalu printer struk, lalu dialog cetak browser', () => {
  const bt = { mode: 'bluetooth', address: 'BB', width: 80, copies: 3 };
  assert.deepEqual(printerHere(dev(bt), true), { ...bt, copies: 1 });
  assert.equal(printerHere(dev({}, { mode: 'bluetooth', address: 'CC' }), true)?.address, 'CC');
  assert.equal(printerHere(dev({}), false)?.mode, 'system');
  assert.equal(printerHere(dev({}, { mode: 'none' }), false)?.mode, 'system');
  assert.equal(printerHere(dev({}, { mode: 'none' }), true), null, 'aplikasi Android tanpa printer');
});
