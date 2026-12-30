// v1.32: ringkasan penjualan harian di Shift dan Riwayat; angkanya wajib sama dengan Laporan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/lib/calc.ts';
import { ringkasHari } from '../src/lib/ringkas.ts';
import type { Order, Payment } from '../src/lib/types.ts';

const from = new Date(2026, 11, 30, 0, 0, 0, 0), to = new Date(2026, 11, 30, 23, 59, 59, 999);
const jam = (h: number, tgl = 30) => new Date(2026, 11, tgl, h).toISOString();
const o = (id: string, total: number, created_at: string, p: Partial<Order> = {}) => ({ id, no: id, total, subtotal: total, item_discount: 0, order_discount: 0, extra_fee: 0, cost_total: 0, items: [], created_at, outlet_id: 'outlet-utama', ...p }) as unknown as Order;
const b = (id: string, order_id: string, amount: number, method: string, created_at: string, p: Partial<Payment> = {}) => ({ id, order_id, amount, method, created_at, outlet_id: 'outlet-utama', ...p }) as Payment;

const orders = [
  o('lunas', 160000, jam(10)), o('dp', 1000000, jam(11)), o('batal', 90000, jam(12), { void: true }), o('hapus-riwayat', 50000, jam(13), { history_hidden: true }),
  o('kemarin', 300000, jam(15, 29)), o('besok', 70000, jam(1, 31)),
];
const payments = [
  b('p1', 'lunas', 160000, 'Tunai', jam(10)), b('p2', 'dp', 400000, 'QRIS', jam(11)), b('p3', 'batal', 90000, 'Tunai', jam(12), { void: true }),
  b('p4', 'kemarin', 100000, 'Tunai', jam(15, 29)), b('p5', 'kemarin', 200000, 'Transfer', jam(16)), b('p6', 'dp', 100000, 'Tunai', jam(9, 31)),
];

test('ringkasan harian: penjualan, uang diterima, dan sisa tagihan', () => {
  assert.deepEqual(ringkasHari(orders, payments, from, to), { trx: 3, penjualan: 1210000, sisa: 550000, tunai: 160000, nonTunai: 600000, lama: 200000 });
});

test('sama dengan Laporan pada tanggal yang sama', () => {
  const s = ringkasHari(orders, payments, from, to);
  const r = buildReport({ orders, payments, cashMoves: [], from, to });
  assert.deepEqual([s.trx, s.penjualan, s.sisa, s.tunai + s.nonTunai], [r.count, r.netSales, r.outstandingForPeriodOrders, r.cashInTotal]);
  assert.equal(s.penjualan, r.paidForPeriodOrders + s.sisa);
});

test('hari tanpa transaksi bernilai nol', () => {
  assert.deepEqual(ringkasHari(orders, payments, new Date(2026, 11, 1), new Date(2026, 11, 1, 23, 59)), { trx: 0, penjualan: 0, sisa: 0, tunai: 0, nonTunai: 0, lama: 0 });
});
