// v1.11: edit kartu/catatan, aturan DP 50%, stasiun cetak, gambar rincian, cabang aktif, WA bawaan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minDownPayment } from '../src/lib/dp.ts';
import { canEditText, recentlyEdited } from '../src/lib/rules.ts';
import { autoRetryDue, stationHealth } from '../src/lib/print/index.ts';
import { layoutShare, prettyPhone, rowsFromItems, wrap, type ShareDoc } from '../src/lib/share.ts';
import { DEFAULT_WA, storeCfg, waSeeds } from '../src/lib/settings.ts';
import { activeOutletId } from '../src/lib/store.ts';
import { buildTiket } from '../src/lib/print/receipts.ts';
import { layout } from '../src/lib/print/escpos.ts';
import type { Order, OrderItem } from '../src/lib/types.ts';

const it = (p: Partial<OrderItem>): OrderItem => ({ name: 'x', qty: 1, price: 0, cost: 0, discount: 0, ...p });

test('DP minimal 50% hanya dari buket berharga dasar ≥ 300.000', () => {
  // contoh: buket 350.000 + hand bouquet 50.000 + ongkir (ongkir bukan item) → DP min 175.000
  const r = minDownPayment([it({ price: 350000 }), it({ price: 50000 })]);
  assert.deepEqual(r, { min: 175000, base: 350000, lines: 1 });
  // tepat 300.000 termasuk (300 ribu ke atas)
  assert.equal(minDownPayment([it({ price: 300000 })]).min, 150000);
  assert.equal(minDownPayment([it({ price: 299999, qty: 3 })]).min, 0);
  // harga dasar katalog menentukan syarat; nilai DP dari harga final baris (dasar + add-on) × qty − potongan
  const v = minDownPayment([it({ base_price: 345000, price: 360000, qty: 2, discount: 20000 })]);
  assert.equal(v.base, 700000);
  assert.equal(v.min, 350000);
  // harga final ≥ 300.000 tetapi dasar < 300.000 → tidak wajib
  assert.equal(minDownPayment([it({ base_price: 250000, price: 305000 })]).min, 0);
  // pembulatan ke atas untuk nilai ganjil
  assert.equal(minDownPayment([it({ price: 300001 })]).min, 150001);
  assert.deepEqual(storeCfg(undefined).dpRule, { cara: 'persen', threshold: 300000, percent: 50, nominal: 100000 });
});

test('edit kartu & catatan: owner selalu; kasir/perangkai selama belum selesai/batal', () => {
  const o = (production_status: Order['production_status'], v = false) => ({ production_status, void: v });
  const kasir = { role: 'kasir' as const }, rangkai = { role: 'perangkai' as const }, owner = { role: 'owner' as const };
  assert.equal(canEditText(rangkai, o('antri')), true);
  assert.equal(canEditText(kasir, o('siap')), true);
  assert.equal(canEditText(rangkai, o('selesai')), false);
  assert.equal(canEditText(kasir, o('antri', true)), false);
  assert.equal(canEditText(owner, o('selesai')), true);
  assert.equal(canEditText(null, o('antri')), false);
  const now = Date.parse('2026-12-01T10:00:00Z');
  assert.equal(recentlyEdited({ text_edited_at: '2026-12-01T01:00:00Z' }, now), true);
  assert.equal(recentlyEdited({ text_edited_at: '2026-11-29T01:00:00Z' }, now), false);
});

test('stasiun cetak: ringkasan kesehatan dan coba ulang otomatis', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  const ago = (m: number) => new Date(now - m * 60000).toISOString();
  assert.equal(stationHealth([], now).state, 'ok');
  assert.equal(stationHealth([{ target: 'produksi', status: 'pending', created_at: ago(1) }], now).state, 'wait');
  const h = stationHealth([
    { target: 'produksi', status: 'pending', created_at: ago(5) },
    { target: 'produksi', status: 'done', created_at: ago(30), printed_at: ago(29) },
    { target: 'produksi', status: 'done', created_at: ago(10), printed_at: ago(9) },
    { target: 'kasir', status: 'error', created_at: ago(5) },
  ], now);
  assert.equal(h.state, 'warn');
  assert.equal(h.stale, 1);
  assert.equal(h.errors, 0, 'job struk kasir tidak dihitung');
  assert.equal(h.lastPrinted, ago(9));
  assert.equal(autoRetryDue(undefined, now), false);
  assert.equal(autoRetryDue({ n: 1, at: now - 31000 }, now), true);
  assert.equal(autoRetryDue({ n: 1, at: now - 5000 }, now), false);
  assert.equal(autoRetryDue({ n: 3, at: now - 99000 }, now), false, 'maks. 3 kali');
});

test('tiket produksi: nama cabang besar dan label REVISI', () => {
  const order = { id: 'o1', no: '261201-KK001', outlet_id: 'outlet-utama', items: [{ name: 'Buket', qty: 1, price: 100000, cost: 0, discount: 0 }], subtotal: 100000, item_discount: 0, order_discount: 0, extra_fee: 0, total: 100000, cost_total: 0, fulfillment: 'ambil', due_at: '2026-12-02T03:00:00Z', production_status: 'antri', created_at: '2026-12-01T03:00:00Z' } as Order;
  const t = layout(buildTiket(order, undefined, { outletName: 'Cabang 1', copyLabel: 'REVISI' }), 58).map((r) => r.text).join('\n');
  assert.match(t, /CABANG 1/);
  assert.match(t, /\*\*\* REVISI \*\*\*/);
  assert.doesNotMatch(t, /Rp|100\.000/);
});

test('gambar rincian: pemecahan baris, tinggi mengikuti isi, sub-baris add-on', () => {
  const measure = (s: string) => s.length * 14;
  assert.deepEqual(wrap('Round Bouquet Cello Bunga 20 tangkai', 200, '', measure), ['Round Bouquet', 'Cello Bunga 20', 'tangkai']);
  const rows = rowsFromItems([it({ name: 'Round Bouquet', qty: 2, price: 305000, parts: [{ label: 'Edelweiss + Tile', amount: 50000, kind: 'opsional' }, { label: 'Plastik', amount: 0, kind: 'plastik', show: false }], note: 'pita pink' })]);
  assert.equal(rows[0].amount, 610000);
  assert.deepEqual(rows[0].subs, ['+ Edelweiss + Tile 50.000', 'pita pink'], 'plastik bertanda show:false tidak ditulis');
  const doc: ShareDoc = { store: 'Zivdec', outlet: 'Cabang 1', contact: `WA ${prettyPhone('085161370160')}`, title: 'RINCIAN PESANAN', status: 'BELUM DIBAYAR', at: '2026-12-01T03:00:00Z', rows, summary: [{ label: 'Total', value: 'Rp 610.000', strong: true }], info: [{ label: 'Pengambilan', value: 'Diambil Rabu' }], footer: ['a', 'b'] };
  const a = layoutShare(doc, measure);
  const b = layoutShare({ ...doc, rows: [...rows, ...rows, ...rows] }, measure);
  assert.ok(b.height > a.height, 'baris lebih banyak → gambar lebih tinggi');
  assert.ok(a.texts.includes('WA 0851-6137-0160') === false && a.texts.some((t) => t.includes('WA 0851-6137-0160')));
  assert.ok(a.texts.includes('610.000') && a.texts.includes('Rp 610.000') && a.texts.includes('BELUM DIBAYAR'));
});

test('cabang aktif: kasir = cabang akun, owner = cabang perangkat; WA bawaan cabang', () => {
  assert.equal(activeOutletId({ outletId: 'outlet-utama' }, { id: 'u', name: 'Putri', username: 'putri', role: 'kasir', outlet_id: 'out-c1' }), 'out-c1');
  assert.equal(activeOutletId({ outletId: 'out-c1' }, { id: 'u', name: 'Vano', username: 'vano', role: 'owner', outlet_id: 'outlet-utama' }), 'out-c1');
  assert.equal(activeOutletId({ outletId: 'outlet-utama' }, { id: 'u', name: 'Tiara', username: 'tiara', role: 'kasir' }), 'outlet-utama');
  assert.deepEqual(waSeeds([{ id: 'outlet-utama' }, { id: 'out-c1' }]), [{ id: 'outlet-utama', wa: DEFAULT_WA.utama }, { id: 'out-c1', wa: DEFAULT_WA.cabang }]);
  assert.deepEqual(waSeeds([{ id: 'outlet-utama', wa: '0811' }, { id: 'out-c1' }]), [{ id: 'out-c1', wa: '085161370160' }]);
  assert.deepEqual(waSeeds([{ id: 'outlet-utama' }, { id: 'a' }, { id: 'b' }]), [{ id: 'outlet-utama', wa: '085184416864' }], 'lebih dari 1 cabang lain: tidak ditebak');
  assert.equal(prettyPhone('085184416864'), '0851-8441-6864');
});
