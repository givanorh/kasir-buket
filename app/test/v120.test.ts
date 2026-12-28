import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocCosts, bonusOf, bonusRule, bonusShare, DEFAULT_COSTS } from '../src/lib/costs';
import { baseLabel, buildCatalogProduct, catalogItem, draftOf, parsePriceList, priceItem, productsFromRows, rentalFee, templateGrid, type CatalogInfo, type CatalogProduct } from '../src/lib/catalog';
import { parseOrder } from '../src/lib/parse-order';
import type { CostItem } from '../src/lib/types';

const hari = '2026-12-24';
const P = (start: string | undefined, extra: Partial<CostItem> = {}) => ({ id: 'p', kind: 'pegawai', name: 'A', salary: 1_000_000, start, ...extra }) as CostItem;

test('v1.20: bonus menurut masa kerja (contoh owner: budget 2 juta)', () => {
  const rule = { ...bonusRule(DEFAULT_COSTS), amount: 2_000_000 };
  assert.deepEqual([rule.train, rule.full], [3, 12]);
  assert.equal(bonusOf(P('2025-06-24'), hari, rule), 2_000_000, 'A: 1 tahun 6 bulan = penuh');
  assert.equal(bonusOf(P('2026-06-24'), hari, rule), 1_000_000, 'B: 6 bulan = 6/12');
  assert.equal(bonusOf(P('2026-12-03'), hari, rule), 0, 'C: 3 minggu = 0');
  assert.deepEqual(['2026-09-25', '2026-09-24', '2025-12-25', '2025-12-24'].map((s) => bonusShare(s, hari, rule)), [0, 3 / 12, 11 / 12, 1], 'batas: 2 bulan 29 hari, 3 bulan, 11 bulan, 12 bulan');
});

test('v1.20: seluruh komponen bonus dapat diubah owner', () => {
  const rule = { ...bonusRule([]), amount: 1_200_000, train: 1, full: 24 };
  assert.equal(bonusOf(P('2026-06-24'), hari, rule), 300_000, '6/24 × 1.200.000');
  assert.equal(bonusOf(P('2026-06-24', { bonus_year: 2_400_000 }), hari, rule), 600_000, 'budget per pegawai menggantikan budget umum');
  assert.equal(bonusOf(P('2026-12-03', { bonus_fix: 150_000 }), hari, rule), 150_000, 'nilai manual menggantikan hitungan');
  assert.equal(bonusOf(P('2020-01-01', { bonus_fix: 0 }), hari, rule), 0, 'manual Rp 0 = tanpa bonus');
  assert.equal(bonusOf(P('2020-01-01', { bonus_fix: null }), hari, rule), 1_200_000, 'null = kembali otomatis');
  assert.equal(bonusOf(P('2020-01-01'), hari, { ...rule, active: false }), 0, 'Hitung bonus dimatikan');
  // laporan laba rugi: bonus setahun ÷ 12 per bulan
  const a = allocCosts([P('2020-01-01'), { ...rule, full: 12 }], new Date(2026, 9, 1), new Date(2026, 9, 31, 23));
  assert.equal(a.lines.find((l) => l.cat === 'bonus')?.amount, 100_000);
});

test('v1.20: tiket perangkai dobel: salinan dikembalikan ke 1 sekali per perangkat, pengaturan lama dicatat', async () => {
  const { DEFAULT_DEVICE_CONFIG, getDeviceConfig, setDeviceConfig } = await import('../src/lib/store');
  const { resetTicketCopies, printerSummary, printOrder, printLog, ThermalPrinter } = await import('../src/lib/print');
  (globalThis as any).window ??= Object.assign(new EventTarget(), { __KB_TEST__: true });
  (globalThis as any).window.__KB_TEST__ = true;
  assert.ok(ThermalPrinter);
  const base = DEFAULT_DEVICE_CONFIG;
  await setDeviceConfig({ ...base, printers: { kasir: { ...base.printers.kasir, mode: 'system' }, produksi: { ...base.printers.produksi, mode: 'system', copies: 2 } } });
  const order = { id: 'o1', no: '261224-TK3001', items: [{ name: 'Buket', qty: 1, price: 1, discount: 0 }], fulfillment: 'ambil', created_at: '2026-12-24T03:00:00Z', total: 1 } as any;
  assert.equal((await printOrder(order, ['produksi']))[0].copies, 2, 'layar transaksi menyebut jumlah salinan');
  assert.match((await resetTicketCopies())!, /tiket system x2.*salinan tiket diubah 2 menjadi 1/);
  assert.equal((await getDeviceConfig()).printers.produksi.copies, 1);
  const n = printLog.length;
  assert.equal((await printOrder(order, ['produksi']))[0].copies, 1);
  assert.equal(printLog.length, n + 1, 'satu perintah = satu dokumen');
  // owner sengaja menaikkan lagi: tidak direset kedua kali
  const cfg = await getDeviceConfig();
  await setDeviceConfig({ ...cfg, printers: { ...cfg.printers, produksi: { ...cfg.printers.produksi, copies: 3 } } });
  assert.equal(await resetTicketCopies(), null);
  assert.equal((await getDeviceConfig()).printers.produksi.copies, 3);
  assert.match(printerSummary({ ...cfg, printers: { kasir: { ...cfg.printers.kasir, mode: 'bluetooth', address: 'AA' }, produksi: { ...cfg.printers.produksi, mode: 'bluetooth', address: 'AA' } } }), /printer SAMA/);
});

const akrilik = (varian: string, price: number, sewa_kampus: number): CatalogProduct => ({
  id: 'a-' + varian, name: `Papan Ucapan (Sewa) Acrylic ${varian}`, price, active: true,
  catalog: { list: '2611', group: 'Papan Ucapan · (Sewa) Acrylic', jenis: 'Papan Ucapan', bahan: '(Sewa) Acrylic', varian, jumlah: 10, satuan: 'kuntum', wajib: [], opsional: [], plastik: 0, sewa: true, sewa_kampus, antar_kampus: 30000, row: 1 } as CatalogInfo,
});
const biasa = akrilik('Biasa', 65000, 50000), stiker = akrilik('Cutting Sticker', 120000, 105000);

test('v1.20: sewa akrilik kampus = tarif kampus + antar-jemput 30.000; luar kampus = tarif umum, ongkir × 2', () => {
  const harga = (p: CatalogProduct, kampus: string | null, hari = 1) => priceItem(p.catalog!, p.price, { sewa: { hari, kampus } }, { kasir: true }).unit;
  for (const k of ['Almaksum', 'Akbid', 'Unipal']) assert.deepEqual([harga(biasa, k), harga(stiker, k)], [80000, 135000], k);
  assert.deepEqual([harga(biasa, null), harga(stiker, null)], [65000, 120000]);
  assert.equal(harga(biasa, 'Unipal', 3), 3 * 50000 + 30000, 'antar-jemput sekali, bukan per hari');
  assert.equal(harga(biasa, null) + rentalFee(17000, null), 65000 + 2 * 17000);
  assert.equal(rentalFee(17000, 'Unipal'), 0, 'ongkir kampus sudah di harga item');
  const it = catalogItem(biasa, { sewa: { hari: 1, kampus: 'Akbid' } }, 1, { kasir: true });
  assert.deepEqual([it.base_price, it.parts, it.price], [50000, [{ label: 'Antar + jemput Akbid', amount: 30000, kind: 'sewa' }], 80000]);
  assert.deepEqual([baseLabel(it.choice), baseLabel({ uang: {} }), baseLabel({})], ['Sewa 24 jam', 'Jasa', 'Harga dasar']);
});

test('v1.20: tarif kampus ikut template Excel, editor varian, dan parser "al maksum"', () => {
  const grid = templateGrid([biasa, stiker]).map((r) => r.map(String));
  const back = productsFromRows(parsePriceList(grid).rows, '2701').products;
  assert.deepEqual(back.map((p) => [p.price, p.catalog.sewa_kampus, p.catalog.antar_kampus]), [[65000, 50000, undefined], [120000, 105000, undefined]], 'v1.28: antar-jemput pindah ke setelan ongkir');
  const b = buildCatalogProduct({ ...draftOf(biasa), sewa_kampus: 55000, antar_kampus: 0 }, [biasa, stiker], biasa);
  assert.deepEqual([b.errors, b.product.catalog.sewa_kampus, b.product.catalog.antar_kampus], [[], 55000, 0]);
  assert.equal(priceItem(b.product.catalog, b.product.price, { sewa: { hari: 1, kampus: 'Unipal' } }).unit, 55000, 'antar-jemput Rp 0 dihormati');
  assert.deepEqual(parseOrder('sewa akrilik biasa al maksum', [biasa, stiker]).choice.sewa, { hari: 1, kampus: 'Almaksum' });
});
