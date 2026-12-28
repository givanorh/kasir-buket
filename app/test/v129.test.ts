// v1.29: rekap beban perangkai (harian, mingguan, tahunan) untuk owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rekapBeban, rentangBeban } from '../src/lib/beban';
import type { Order } from '../src/lib/types';

const florists = [{ id: 'u-iin', name: 'Iin' }, { id: 'u-naz', name: 'Nazra' }];
const kini = new Date(2026, 11, 28, 15, 0); // Senin
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
let n = 0;
const o = (due: string, florist: string, extra: Partial<Order> = {}, buket = 1): Order => ({
  id: `o${n++}`, no: 'x', due_at: due, created_at: due, fulfillment: 'ambil', production_status: 'selesai', void: false,
  florist: florists.find((f) => f.id === florist)?.name || '', florist_id: florist || null,
  items: [{ name: 'Round', qty: buket, price: 1, cost: 0, discount: 0, type: 'buket' }, { name: 'Plastik', qty: 9, price: 1, cost: 0, discount: 0, type: 'addon', product_id: 'addon-plastik' }], ...extra,
} as unknown as Order);
const angka = (r: ReturnType<typeof rekapBeban>, key: string) => { const b = r.baris.find((x) => x.key === key)!; return (['hari', 'minggu', 'tahun'] as const).map((p) => [b.jumlah[p].buket, b.jumlah[p].belum]); };

test('rentang: minggu Senin sampai Minggu, tahun kalender; Minggu malam masih minggu yang sama', () => {
  const r = rentangBeban(kini);
  assert.deepEqual(r.minggu.map((d) => d.getDate()), [28, 4]);
  assert.deepEqual(rentangBeban(new Date(2026, 11, 27, 23, 59)).minggu.map((d) => d.getDate()), [21, 28]);
  assert.deepEqual(r.tahun.map((d) => d.getFullYear()), [2026, 2027]);
  assert.equal(r.hari[1].getTime() - r.hari[0].getTime(), 864e5);
});

test('buket dihitung menurut jadwal, add-on tidak dihitung, batas hari dan tahun tepat', () => {
  const r = rekapBeban([
    o(at(2026, 12, 28, 0), 'u-iin', { production_status: 'antri' }, 2),
    o(at(2026, 12, 28, 23), 'u-iin', { production_status: 'siap' }),
    o(at(2026, 12, 29, 0), 'u-iin', { production_status: 'dirangkai' }),
    o(at(2026, 12, 27, 23), 'u-iin'),
    o(at(2026, 1, 1, 0), 'u-iin'),
    o(at(2025, 12, 31, 23), 'u-iin'),
    o(at(2027, 1, 2), 'u-naz', { production_status: 'antri' }), // minggu ini, tetapi tahun depan
  ], florists, kini);
  assert.deepEqual(angka(r, 'u-iin'), [[3, 2], [4, 3], [6, 3]]);
  assert.deepEqual(angka(r, 'u-naz'), [[0, 0], [1, 1], [0, 0]]);
  for (const p of ['hari', 'minggu', 'tahun'] as const) assert.equal(r.total[p].buket, r.baris.reduce((s, b) => s + b.jumlah[p].buket, 0), 'jumlah kolom = total');
});

test('batal, dihapus dari Riwayat, dan Ready tidak dihitung; belum ditunjuk hanya yang masih harus dirangkai', () => {
  const h = at(2026, 12, 28);
  const r = rekapBeban([
    o(h, 'u-iin', { void: true }), o(h, 'u-iin', { production_status: 'batal' }), o(h, 'u-iin', { history_hidden: true }), o(h, 'u-iin', { deleted: true } as Partial<Order>),
    o(h, '', { fulfillment: 'sekarang' }), o(h, '', { production_status: 'selesai' }),
  ], florists, kini);
  assert.deepEqual(r.baris.map((b) => b.name), ['Iin', 'Nazra'], 'perangkai aktif selalu tampil walau 0');
  assert.equal(r.total.tahun.buket, 0);
  const b = rekapBeban([o(h, '', { production_status: 'antri' }, 3)], florists, kini);
  assert.equal(b.baris.at(-1)!.name, 'Belum ditunjuk');
  assert.deepEqual(angka(b, '-'), [[3, 3], [3, 3], [3, 3]]);
});

test('perangkai yang akunnya sudah nonaktif tetap ada di rekap; nama lama tanpa akun masuk ke orang yang sama', () => {
  const h = at(2026, 12, 28);
  const r = rekapBeban([o(h, '', { florist: 'Sari', florist_id: 'u-keluar' }), o(h, '', { florist: 'Iin Ruslinda', florist_id: null })], florists, kini);
  assert.deepEqual(r.baris.map((b) => [b.name, b.jumlah.hari.buket]), [['Iin', 1], ['Nazra', 0], ['Sari', 1]]);
  const lama = rekapBeban([o(h, '', { florist: 'iin', florist_id: null })], [{ name: 'Iin' }], kini);
  assert.deepEqual(lama.baris.map((b) => [b.name, b.jumlah.hari.buket]), [['Iin', 1]]);
});
