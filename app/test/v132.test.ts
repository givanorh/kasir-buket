// v1.32: antrean Produksi per toko, pengingat sewa akrilik di Kasir, dan pemutihan denda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDenda, prodCfg, saringToko, sewaIngat, tokoAktif, tokoAwal, tokoPesanan, wewenangDenda } from '../src/lib/produksi.ts';
import { rentalFines } from '../src/lib/catalog.ts';
import type { Order, Outlet } from '../src/lib/types.ts';

const outlets = [{ id: 'out-c1', name: 'Cabang 1' }, { id: 'outlet-utama', name: 'Toko Utama' }, { id: 'out-tutup', name: 'Lama', active: false }] as Outlet[];
const toko = tokoAktif(outlets);
const putri = { id: 'u-putri', role: 'kasir', outlet_id: 'out-c1' } as const;
const tiara = { id: 'u-tiara', role: 'kasir', outlet_id: 'outlet-utama' } as const;
const dinda = { id: 'u-dinda', role: 'kasir' } as const; // akun lama tanpa cabang = toko utama
const mirna = { id: 'u-mirna', role: 'perangkai', outlet_id: 'outlet-utama' } as const;
const vano = { id: 'u-vano', role: 'owner', outlet_id: 'outlet-utama' } as const;

test('tampilan awal: kasir ke tokonya sendiri, perangkai dan owner ke semua toko', () => {
  assert.deepEqual(toko.map((t) => t.id), ['outlet-utama', 'out-c1'], 'toko utama di depan, toko nonaktif tidak ikut');
  const awal = (me: Parameters<typeof tokoAwal>[0]) => tokoAwal(me, prodCfg(undefined), toko);
  assert.deepEqual([putri, tiara, dinda, mirna, vano].map(awal), ['out-c1', 'outlet-utama', 'outlet-utama', 'semua', 'semua']);
  assert.equal(awal({ id: 'x', role: 'kasir', roles: ['kasir', 'perangkai'], outlet_id: 'out-c1' }), 'out-c1', 'kasir merangkap perangkai tetap ke tokonya');
});

test('owner mengatur tampilan awal per akun; toko yang sudah tidak aktif kembali ke bawaan', () => {
  const cfg = prodCfg({ awal: { 'u-mirna': 'out-c1', 'u-putri': 'semua', 'u-tiara': 'out-tutup' } });
  assert.deepEqual([mirna, putri, tiara].map((m) => tokoAwal(m, cfg, toko)), ['out-c1', 'semua', 'outlet-utama']);
  assert.equal(tokoAwal(putri, prodCfg({ pisah: false }), toko), 'semua', 'pemisahan dimatikan = satu antrean');
  assert.equal(tokoAwal(putri, prodCfg(undefined), toko.slice(0, 1)), 'semua', 'satu toko tidak perlu dipisah');
});

test('setiap pesanan masuk tepat satu toko; toko tak dikenal masuk toko utama agar tidak hilang', () => {
  const os = [{ id: 'a', outlet_id: 'out-c1' }, { id: 'b', outlet_id: 'outlet-utama' }, { id: 'c' }, { id: 'd', outlet_id: 'out-tutup' }] as Order[];
  assert.deepEqual(os.map((o) => tokoPesanan(o, toko)), ['out-c1', 'outlet-utama', 'outlet-utama', 'outlet-utama']);
  const n = (t: string) => saringToko(os, t, toko).length;
  assert.equal(n('out-c1') + n('outlet-utama'), n('semua'));
});

const J = 3600e3, kini = new Date(2026, 11, 30, 19, 27).getTime();
const sewa = (id: string, due: number, p: Partial<Order> = {}) => ({ id, rental: { start: new Date(due - 24 * J).toISOString(), due_back: new Date(due).toISOString(), days: 1, id_type: 'KTP', id_name: 'x', returned_at: null }, ...p }) as Order;

test('pengingat sewa: terlambat dan jatuh tempo hari ini; besok hanya bila diatur', () => {
  const os = [
    sewa('besok', new Date(2026, 11, 31, 9).getTime()), sewa('malam', new Date(2026, 11, 30, 21).getTime()), sewa('pagi', new Date(2026, 11, 30, 10).getTime()),
    sewa('telat', new Date(2026, 11, 27, 14, 22).getTime()), sewa('lusa', new Date(2027, 0, 2, 9).getTime()),
    sewa('batal', kini - J, { void: true }), sewa('hapus', kini - J, { deleted: true }), sewa('sembunyi', kini - J, { history_hidden: true }),
    { ...sewa('kembali', kini - J), rental: { ...sewa('x', kini - J).rental!, returned_at: new Date(kini).toISOString() } },
    { id: 'biasa' } as Order,
  ];
  const ids = (r: 'hari' | 'besok' | 'semua') => { const x = sewaIngat(os, kini, r); return [x.telat, x.hari, x.nanti].map((g) => g.map((o) => o.id)); };
  assert.deepEqual(ids('hari'), [['telat', 'pagi'], ['malam'], []]);
  assert.deepEqual(ids('besok'), [['telat', 'pagi'], ['malam'], ['besok']]);
  assert.deepEqual(ids('semua')[2], ['besok'], 'papan yang belum mulai disewa (lusa) belum perlu ditagih');
});

test('tarif denda mengikuti pengaturan owner; bawaan sama dengan sebelumnya', () => {
  const f = { flowersLost: 3, tripodLost: true, boardLost: false, lateMs: 25 * J, perDay: 55000 };
  assert.equal(rentalFines(f).total, 240000, '30.000 + 100.000 + 2 × 55.000');
  assert.equal(rentalFines(f, prodCfg(undefined).denda).total, 240000);
  const d = prodCfg({ denda: { bunga: 5000, tripod: 0, telat: 50 } }).denda;
  assert.deepEqual(d, { bunga: 5000, tripod: 0, papan: 400000, telat: 50 });
  assert.equal(rentalFines(f, d).total, 70000, '15.000 + 0 + 2 × 27.500');
  assert.deepEqual(rentalFines(f, { bunga: 0, tripod: 0, papan: 0, telat: 0 }).lines, [], 'tarif 0 = tidak ditagih');
  assert.equal(prodCfg({ denda: { bunga: -1, telat: NaN } as never }).denda.bunga, 10000, 'angka tidak sah memakai bawaan');
});

test('pemutihan denda: owner langsung, kasir mengajukan (bisa dimatikan), perangkai tidak', () => {
  const denda = { id: 'd', ref_order_id: 'o1' } as Order, on = prodCfg(undefined), off = prodCfg({ ajukan: false });
  assert.ok(isDenda(denda) && !isDenda({ id: 'o1' } as Order));
  assert.deepEqual([vano, putri, mirna].map((m) => wewenangDenda(m, on)), ['putih', 'ajukan', null]);
  assert.deepEqual([vano, putri].map((m) => wewenangDenda(m, off)), ['putih', null]);
});
