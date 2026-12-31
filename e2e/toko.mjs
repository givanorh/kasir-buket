// Uji end-to-end v1.32: antrean Produksi per toko, pengingat papan akrilik di Kasir, dan pemutihan denda.
// Jalankan: node e2e/toko.mjs   (butuh Playwright + Chromium; app/dist sudah dibangun)
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from '../server/src/index.js';
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || path.join(ROOT, 'e2e', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const assert = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('• OK', m); n++; };
const sandi = randomBytes(8).toString('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-toko-'));
const { server, store } = createServer({ dataDir: dir, staticDir: path.join(ROOT, 'app/dist'), noBackup: true });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const api = async (p, body, token) => {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};
const rec = (id) => JSON.parse(store.db.prepare("SELECT data FROM records WHERE c = 'orders' AND id = ?").get(id).data);
const dendaDari = (id) => store.db.prepare("SELECT data FROM records WHERE c = 'orders'").all().map((r) => JSON.parse(r.data)).find((o) => o.ref_order_id === id);
const sampai = async (cek, m) => { for (let i = 0; i < 60; i++) { if (cek()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error('GAGAL menunggu: ' + m); };

// ---------- data awal ----------
await api('/api/setup', { storeName: 'BuketStabat Langkat', ownerName: 'Vano Uji', username: 'vano', password: sandi });
const owner = (await api('/api/auth/login', { username: 'vano', password: sandi, deviceId: 'dev-seed' })).token;
const push = (...changes) => api('/api/sync/push', { changes }, owner).then((r) => { const e = r.results.find((x) => x.error); if (e) throw new Error(JSON.stringify(e)); });
const C1 = 'out-cabang-1', U = 'outlet-utama', J = 3600e3;
await push({ c: 'outlets', id: U, patch: { name: 'BSL Toko Utama', active: true, wa: '080000000001' } }, { c: 'outlets', id: C1, patch: { name: 'BSL Cabang 1', active: true, wa: '080000000002' } });
const akun = {};
for (const [name, role, outlet_id] of [['Putri', 'kasir', C1], ['Tiara', 'kasir', U], ['Dinda', 'kasir', U], ['Mirna', 'perangkai', U]])
  akun[name] = (await api('/api/users', { name, username: name.toLowerCase(), password: sandi, role, outlet_id }, owner)).id;
const now = Date.now(), iso = (t) => new Date(t).toISOString();
const wib = new Date(now + 7 * J), akhirHari = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), 23, 59) - 7 * J;
const tadi = Math.max(now - J, akhirHari - 24 * J + 90e3); // satu jam lalu, tetapi tetap hari ini bila uji dijalankan lewat tengah malam
let urut = 0;
const pesanan = (id, outlet_id, customer_name, p = {}) => ({ c: 'orders', id, patch: {
  no: `261230-TK${String(++urut).padStart(3, '0')}`, outlet_id, customer_name, items: [{ name: 'Hand Bouquet Karton Butterfly Thumbelina 10 kuntum', qty: 1, price: 150000, cost: 0, discount: 0, type: 'buket' }],
  subtotal: 150000, item_discount: 0, order_discount: 0, extra_fee: 0, total: 150000, cost_total: 0, fulfillment: 'ambil', due_at: iso(akhirHari), production_status: 'antri', florist: 'Mirna', florist_id: akun.Mirna, source: 'app', created_at: iso(tadi), ...p } });
const sewa = (id, outlet_id, nama, kembali) => {
  const p = pesanan(id, outlet_id, nama, { customer_phone: '081200000000', items: [{ name: 'Papan Ucapan Akrilik Biasa · sewa 24 jam', qty: 1, price: 85000, base_price: 55000, cost: 0, discount: 0, choice: { sewa: { hari: 1 } } }], total: 85000, subtotal: 85000, due_at: iso(kembali - 24 * J), production_status: 'selesai', rental: { start: iso(kembali - 24 * J), due_back: iso(kembali), days: 1, id_type: 'Lainnya', id_name: nama, returned_at: null } });
  return [p, { c: 'payments', id: `pay-${id}`, patch: { order_id: id, outlet_id, method: 'Tunai', amount: 85000, kind: 'lunas', created_at: iso(kembali - 24 * J) } }];
};
await push(
  pesanan('ord-u1', U, 'Wulan'), pesanan('ord-u2', U, 'Bagas', { production_status: 'siap' }), pesanan('ord-u3', U, 'Sari'),
  pesanan('ord-c1', C1, 'Rina'), pesanan('ord-c2', C1, 'Dewi', { production_status: 'dirangkai' }),
  ...sewa('sewa-pelita', U, 'Pelita Uji', now - 77 * J), ...sewa('sewa-gading', U, 'Gading', now - 55 * J), ...sewa('sewa-hari', U, 'Kemala', akhirHari), ...sewa('sewa-c1', C1, 'Bunga', now - 5 * J),
);

await push({ c: 'payments', id: 'pay-u1-dp', patch: { order_id: 'ord-u1', outlet_id: U, method: 'Tunai', amount: 50000, kind: 'dp', created_at: iso(tadi) } });

const browser = await chromium.launch();
async function buka(username, viewport = { width: 386, height: 780 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, timezoneId: 'Asia/Jakarta', locale: 'id-ID', hasTouch: viewport.width < 800 });
  await ctx.addInitScript(() => { window.__KB_TEST__ = true; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.error('pageerror', username, e); process.exitCode = 1; });
  await p.goto(BASE);
  await p.getByLabel('Username').fill(username);
  await p.getByLabel('Kata sandi').fill(sandi);
  await p.getByRole('button', { name: 'Masuk', exact: true }).click();
  await p.getByTestId('user-menu').waitFor();
  return p;
}
const kartu = (p) => p.getByTestId('bc-pelanggan').locator('b').allTextContents().then((xs) => xs.sort().join(', '));
const pilihan = (p) => p.getByTestId('pilih-toko').locator('[aria-checked=true]').textContent();
const foto = (p, f) => p.waitForTimeout(500).then(() => p.screenshot({ path: path.join(SHOTS, f) }));
const produksi = async (p) => { await p.goto(BASE + '/#/produksi'); await p.getByTestId('prod-card').first().waitFor(); };

try {
  // ---------- 1. antrean per toko ----------
  const putri = await buka('putri');
  await produksi(putri);
  await putri.getByTestId('bc-pelanggan').filter({ hasText: 'Rina' }).waitFor();
  assert((await pilihan(putri)) === 'BSL Cabang 1 2' && (await kartu(putri)) === 'Dewi, Rina', 'Putri: tampilan awal toko kedua, hanya pesanan BSL Cabang 1');
  assert((await putri.getByTestId('due-alert').textContent()).includes('2 pesanan'), 'Putri: peringatan pesanan hari ini menghitung tokonya saja, sama dengan papan');
  assert((await putri.getByTestId('sewa-aktif').textContent()).includes('Bunga') && !(await putri.getByTestId('sewa-aktif').textContent()).includes('Pelita'), 'daftar sewa akrilik ikut terpisah per toko');
  await foto(putri, '50-produksi-putri.png');
  await putri.getByTestId('pilih-toko').getByRole('radio', { name: /Toko Utama/ }).click();
  assert((await kartu(putri)) === 'Bagas, Sari, Wulan', 'Putri bisa mengecek antrean toko utama');
  await putri.goto(BASE + '/#/riwayat');
  await produksi(putri);
  assert((await pilihan(putri)).startsWith('BSL Cabang 1'), 'membuka Produksi lagi kembali ke toko sendiri');
  const tiara = await buka('tiara'), dinda = await buka('dinda');
  for (const [p, nama] of [[tiara, 'Tiara'], [dinda, 'Dinda']]) {
    await produksi(p);
    assert((await pilihan(p)) === 'BSL Toko Utama 3' && (await kartu(p)) === 'Bagas, Sari, Wulan', `${nama}: tampilan awal toko utama`);
  }
  const mirna = await buka('mirna');
  await produksi(mirna);
  assert((await pilihan(mirna)) === 'Semua 5' && (await mirna.getByTestId('bc-toko').count()) === 5, 'Mirna (perangkai): semua toko, tiap kartu bertanda nama toko');
  await foto(mirna, '51-produksi-perangkai.png');

  // ---------- 1b. total penjualan harian ----------
  const angka = (p, k) => p.getByTestId(`ringkas-${k}`).textContent().then((s) => Number(s.replace(/\D/g, '')));
  await tiara.goto(BASE + '/#/shift');
  await tiara.getByTestId('ringkas-hari').waitFor();
  await tiara.getByTestId('ringkas-hari').filter({ hasText: '6 transaksi' }).waitFor();
  assert((await angka(tiara, 'total')) === 705000 && (await angka(tiara, 'sisa')) === 400000 && (await angka(tiara, 'tunai')) === 50000 && /BSL Toko Utama/.test(await tiara.getByTestId('ringkas-hari').textContent()), 'Tiara: Shift memuat total penjualan harian tokonya (6 transaksi, Rp 705.000)');
  await foto(tiara, '59-shift-ringkas.png');
  assert((await mirna.goto(BASE + '/#/riwayat'), await mirna.getByTestId('order-row').first().waitFor(), await mirna.getByTestId('ringkas-hari').count()) === 0, 'perangkai tidak melihat total penjualan');
  await produksi(mirna);
  const bos = await buka('vano');
  await bos.goto(BASE + '/#/riwayat');
  await bos.getByTestId('ringkas-hari').filter({ hasText: '9 transaksi' }).waitFor();
  const perToko = await bos.getByTestId('ringkas-toko').allTextContents();
  assert((await angka(bos, 'total')) === 1090000 && /705\.000/.test(perToko[0]) && /385\.000/.test(perToko[1]), 'owner: Riwayat memuat total semua toko dan rincian per toko');
  await foto(bos, '60-riwayat-ringkas.png');
  await bos.getByRole('button', { name: 'Hari sebelumnya' }).click();
  await bos.getByTestId('ringkas-hari').filter({ hasText: '0 transaksi' }).waitFor();
  assert((await bos.getByTestId('order-row').count()) === 0 && await bos.getByRole('button', { name: 'Hari berikutnya' }).isEnabled(), 'tanggal bisa digeser; daftar transaksi ikut tanggalnya');
  await bos.goto(BASE + '/#/laporan');
  await bos.getByTestId('kpis').filter({ hasText: '1.090.000' }).waitFor();
  assert(true, 'angkanya sama dengan Penjualan bersih di Laporan');
  await bos.context().close();

  // ---------- 2. pengingat papan akrilik di Kasir ----------
  await tiara.goto(BASE + '/#/kasir');
  await tiara.getByTestId('sewa-alert').waitFor();
  assert(/2 terlambat · 1 hari ini/.test(await tiara.getByTestId('sewa-alert').textContent()) && (await tiara.getByTestId('sewa-badge').textContent()) === '3', 'Tiara: Kasir mengingatkan 2 terlambat dan 1 kembali hari ini, angka 3 di tab Kasir');
  await foto(tiara, '52-kasir-pengingat.png');
  await putri.goto(BASE + '/#/kasir');
  await putri.getByTestId('sewa-alert').waitFor();
  assert(/: 1 terlambat|· 1 terlambat/.test(await putri.getByTestId('sewa-alert').textContent()) && (await putri.getByTestId('sewa-badge').textContent()) === '1', 'Putri: hanya papan dari tokonya');
  await tiara.goto(BASE + '/#/shift');
  assert((await tiara.getByTestId('sewa-alert').count()) === 0, 'pengingat hanya di tab Kasir');
  assert((await mirna.getByTestId('sewa-badge').count()) === 0, 'perangkai tidak mendapat pengingat');

  await tiara.setViewportSize({ width: 1280, height: 800 });
  await tiara.goto(BASE + '/#/kasir');
  await tiara.getByRole('button', { name: 'Buka shift' }).click();
  await tiara.getByTestId('sewa-alert').waitFor();
  await foto(tiara, '52-kasir-pengingat-tablet.png');
  await produksi(tiara); await foto(tiara, '50-produksi-tablet.png');
  await tiara.setViewportSize({ width: 386, height: 780 });

  // ---------- 3. kasir mengajukan pemutihan, owner menyetujui ----------
  await tiara.goto(BASE + '/#/kasir');
  await tiara.getByTestId('sewa-alert').locator('.due-open').click();
  assert(/Pelita Uji.*lewat 3 hari · denda Rp\s220\.000/.test(await tiara.getByTestId('sewa-telat').textContent()), 'rincian: lama terlambat dan denda berjalan (4 × 24 jam × 55.000)');
  await foto(tiara, '53-daftar-papan.png');
  await tiara.getByTestId('sewa-baris').filter({ hasText: 'Pelita' }).getByTestId('sewa-kembalikan').click();
  await tiara.getByTestId('denda-putih').click();
  assert((await tiara.getByTestId('denda-putih').textContent()) === 'Ajukan pemutihan' && await tiara.getByTestId('simpan-kembali').isDisabled(), 'kasir: pemutihan berupa pengajuan dan wajib beralasan');
  await tiara.getByRole('button', { name: 'Papan kembali tepat waktu, telat dicatat' }).click();
  await foto(tiara, '54-ajukan-pemutihan.png');
  await tiara.getByTestId('simpan-kembali').click();
  await sampai(() => rec('sewa-pelita').rental.returned_at && dendaDari('sewa-pelita'), 'pengembalian Pelita');
  const d1 = dendaDari('sewa-pelita');
  assert(d1.total === 220000 && !d1.void && d1.cancel_request.status === 'pending' && d1.cancel_request.by_name === 'Tiara' && d1.outlet_id === U, 'papan tercatat kembali; denda Rp 220.000 menunggu owner');
  await tiara.getByTestId('sewa-alert').filter({ hasText: '1 terlambat' }).waitFor();
  await produksi(tiara);
  const kd = tiara.getByTestId('prod-card').filter({ hasText: 'DENDA SEWA' });
  await kd.waitFor();
  assert(/Pemutihan denda menunggu owner/.test(await kd.textContent()) && (await kd.getByTestId('btn-putihkan').count()) === 0, 'kartu denda bertanda menunggu owner');
  await kd.scrollIntoViewIfNeeded(); await foto(tiara, '55-kartu-denda.png');

  const vano = await buka('vano');
  await produksi(vano);
  assert((await pilihan(vano)).startsWith('Semua'), 'owner: semua toko');
  await vano.getByTestId('cancel-requests').waitFor();
  assert(/pemutihan denda.*denda sewa Rp\s220\.000.*Tiara/s.test(await vano.getByTestId('cancel-requests').textContent()), 'owner melihat pengajuan Tiara beserta alasan');
  await foto(vano, '56-persetujuan-owner.png');
  await vano.getByTestId('setujui-batal').click();
  await sampai(() => dendaDari('sewa-pelita').void, 'persetujuan owner');
  assert(/^Pemutihan denda oleh Vano Uji: Papan kembali tepat waktu.*diajukan Tiara/.test(dendaDari('sewa-pelita').void_reason), `alasan tercatat: ${dendaDari('sewa-pelita').void_reason}`);
  await kd.waitFor({ state: 'detached' });
  assert(true, 'kartu denda hilang dari papan Tiara');

  // ---------- 4. owner menolak; owner memutihkan dari kartu ----------
  await tiara.getByTestId('sewa-aktif').locator('.trow').filter({ hasText: 'Gading' }).getByTestId('btn-kembali').click();
  await tiara.getByTestId('denda-nanti').click();
  await tiara.getByTestId('simpan-kembali').click();
  await kd.getByTestId('btn-putihkan').click();
  await tiara.getByTestId('alasan-batal').fill('Jalan banjir');
  await tiara.getByTestId('kirim-batal').click();
  vano.once('dialog', (x) => x.accept('Sudah dihubungi 2 kali'));
  await vano.getByTestId('cancel-requests').getByRole('button', { name: 'Tolak' }).click();
  await kd.filter({ hasText: 'Pemutihan ditolak owner: Sudah dihubungi 2 kali' }).waitFor();
  assert(!dendaDari('sewa-gading').void && await kd.getByTestId('btn-bayar-pelunasan').isVisible(), 'ditolak: denda tetap ditagih, kasir melihat alasan owner');
  const kv = vano.getByTestId('prod-card').filter({ hasText: 'DENDA SEWA' });
  await kv.getByTestId('btn-putihkan').click();
  await vano.getByTestId('alasan-batal').fill('Pelanggan tetap');
  await vano.getByTestId('kirim-batal').click();
  await sampai(() => dendaDari('sewa-gading').void, 'owner memutihkan dari kartu');
  assert(dendaDari('sewa-gading').void_reason === 'Pemutihan denda oleh Vano Uji: Pelanggan tetap', 'owner memutihkan denda yang sudah ditagih');
  await vano.getByTestId('sewa-aktif').locator('.trow').filter({ hasText: 'Bunga' }).getByTestId('btn-kembali').click();
  await vano.getByTestId('denda-putih').click();
  await vano.getByRole('button', { name: 'Kesalahan dari toko' }).click();
  await foto(vano, '57-owner-putihkan.png');
  await vano.getByTestId('simpan-kembali').click();
  await sampai(() => dendaDari('sewa-c1')?.void && rec('sewa-c1').rental.returned_at, 'pemutihan langsung');
  assert(dendaDari('sewa-c1').cancel_request.decided_by_name === 'Vano Uji' && rec('sewa-c1').rental.fine_total === 0 && dendaDari('sewa-c1').outlet_id === C1, 'owner memutihkan langsung saat papan kembali; tercatat batal di toko asalnya');

  // ---------- 5. semua setelan di Pengaturan owner ----------
  await vano.goto(BASE + '/#/pengaturan');
  await vano.getByRole('radio', { name: 'Produksi & sewa' }).click();
  await vano.getByLabel('Tampilan awal Putri').waitFor();
  assert((await vano.getByLabel('Tampilan awal Putri').locator('option').first().textContent()) === 'Bawaan: BSL Cabang 1' && (await vano.getByTestId('set-awal').count()) === 5, 'setelan memuat tampilan awal tiap akun');
  await foto(vano, '58-pengaturan.png');
  await vano.screenshot({ path: path.join(SHOTS, '58-pengaturan-penuh.png'), fullPage: true });
  await vano.getByLabel('Tampilan awal Mirna').selectOption({ label: 'BSL Cabang 1' });
  await mirna.getByTestId('pilih-toko').locator('[aria-checked=true]').filter({ hasText: 'BSL Cabang 1' }).waitFor();
  assert((await kartu(mirna)) === 'Dewi, Rina', 'tampilan awal Mirna diubah owner, langsung berlaku di HP Mirna');
  await push(...sewa('sewa-telat2', U, 'Intan', now - 30 * J));
  await tiara.goto(BASE + '/#/kasir');
  await tiara.getByTestId('sewa-alert').filter({ hasText: '1 terlambat · 1 hari ini' }).waitFor();
  await vano.getByLabel('Persen denda terlambat').fill('50');
  await vano.getByLabel('Denda bunga hilang per kuntum').fill('5000');
  await vano.getByTestId('denda-simpan').click();
  await vano.getByTestId('set-ajukan').click();
  await tiara.getByTestId('sewa-alert').locator('.due-open').click();
  await tiara.getByTestId('sewa-telat').filter({ hasText: /denda Rp\s55\.000/ }).waitFor();
  await tiara.getByTestId('sewa-telat').getByTestId('sewa-kembalikan').click();
  await tiara.getByTestId('bunga-hilang').fill('2');
  assert(/65\.000/.test(await tiara.getByTestId('total-denda').textContent()), 'tarif baru: 2 × 5.000 + 2 × 50% × 55.000 = Rp 65.000');
  await tiara.getByTestId('denda-putih').waitFor({ state: 'detached' });
  assert(true, 'pengajuan kasir dimatikan owner: pilihan pemutihan hilang di Kasir');
  await tiara.getByRole('button', { name: 'Batal', exact: true }).click();
  await vano.getByTestId('set-ingat-aktif').click();
  await tiara.getByTestId('sewa-alert').waitFor({ state: 'detached' });
  assert((await tiara.getByTestId('sewa-badge').count()) === 0, 'pengingat dimatikan owner');
  await vano.getByTestId('set-ringkas-aktif').click();
  await tiara.goto(BASE + '/#/shift');
  await tiara.getByTestId('kas-kecil').waitFor();
  await tiara.getByTestId('ringkas-hari').waitFor({ state: 'detached' });
  assert(true, 'total penjualan harian kasir bisa dimatikan owner');
  await vano.getByTestId('set-pisah').click();
  await produksi(putri);
  await putri.getByTestId('pilih-toko').waitFor({ state: 'detached' });
  assert((await kartu(putri)).split(', ').length >= 5, 'pemisahan dimatikan: satu antrean seperti sebelumnya');
  console.log(`\nSEMUA UJI TOKO LULUS (${n} pemeriksaan)`);
} catch (e) {
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: path.join(SHOTS, `gagal-${i}.png`) }).catch(() => {});
  console.error(e.stack || e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.closeAllConnections?.(); server.close(); store.db.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* folder sementara */ }
}
