// Uji end-to-end v1.35: sakelar "Tampil di katalog", satu daftar add-on, dan hapus akun oleh owner.
// Jalankan: node e2e/katalog.mjs   (butuh Playwright + Chromium; app/dist sudah dibangun)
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-katalog-'));
const { server, store } = createServer({ dataDir: dir, staticDir: path.join(ROOT, 'app/dist'), noBackup: true });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const api = async (p, body, token) => {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};
const rec = (c, id) => JSON.parse(store.db.prepare('SELECT data FROM records WHERE c = ? AND id = ?').get(c, id)?.data || 'null');
const sampai = async (cek, m) => { for (let i = 0; i < 60; i++) { if (await cek()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error('GAGAL menunggu: ' + m); };
const publik = async () => (await (await fetch(BASE + '/api/public/catalog')).json()).products;

// ---------- data awal ----------
await api('/api/setup', { storeName: 'BuketStabat Langkat', ownerName: 'Vano Uji', username: 'vano', password: sandi });
const owner = (await api('/api/auth/login', { username: 'vano', password: sandi, deviceId: 'dev-seed' })).token;
const push = (...changes) => api('/api/sync/push', { changes }, owner).then((r) => { const e = r.results.find((x) => x.error); if (e) throw new Error(JSON.stringify(e)); });
const sku = (id, varian, jumlah, price, wajib = [], row = 1) => ({ c: 'products', id, patch: { name: `Hand Bouquet Cello ${varian} ${jumlah} kuntum${wajib.length ? ' + Lace' : ''}`, price, cost: 0, type: 'buket', active: true, public: true, category_id: 'cat-hb',
  catalog: { list: '2701', group: 'Hand Bouquet · Cello', jenis: 'Hand Bouquet', bahan: 'Cello', varian, jumlah, satuan: 'kuntum', wajib, opsional: [], plastik: 0, row } } });
await push(
  { c: 'categories', id: 'cat-hb', patch: { name: 'Hand Bouquet', sort: 1 } },
  sku('pl2701-polos', 'Thumbelina', 10, 150000, [], 1), sku('pl2701-lace', 'Thumbelina', 10, 150000, [{ name: 'Lace', price: 25000 }], 2), sku('pl2701-dua', 'Thumbelina', 20, 250000, [], 3),
  { c: 'products', id: 'prd-rose', patch: { name: 'Single Rose', price: 10000, cost: 0, type: 'buket', active: true } },
  { c: 'products', id: 'prd-coklat', patch: { name: 'Coklat Evelyn', price: 15000, cost: 9000, type: 'addon', tampil: 'checkout', active: true, unit: 'pcs' } },
  { c: 'products', id: 'prd-balon', patch: { name: 'Balon Love', price: 5000, cost: 0, type: 'addon', tampil: 'katalog', active: true } }, // data lama "kartu sendiri"
);
const akun = {};
for (const [name, roles] of [['Putri', ['kasir']], ['Mirna', ['perangkai']], ['Tiara', ['kasir']]]) akun[name] = (await api('/api/users', { name, username: name.toLowerCase(), password: sandi, roles }, owner)).id;
await push({ c: 'costs', id: 'cost-putri', patch: { kind: 'pegawai', name: 'Putri', role: 'admin', salary: 1000000, active: true, start: '2026-05-23', user_id: akun.Putri, sort: 1 } });
const mirnaTugas = { no: '270102-KO001', outlet_id: 'outlet-utama', customer_name: 'Rina', items: [{ name: 'Hand Bouquet', qty: 1, price: 150000, cost: 0, discount: 0, type: 'buket' }], subtotal: 150000, total: 150000, production_status: 'antri', fulfillment: 'ambil', florist: 'Mirna', florist_id: akun.Mirna, cashier_id: akun.Putri, cashier_name: 'Putri', source: 'app', created_at: new Date().toISOString(), due_at: new Date().toISOString() };
await push({ c: 'orders', id: 'ord-mirna', patch: mirnaTugas });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
const A = await ctx.newPage();
const galat = [];
A.on('pageerror', (e) => galat.push(e.message));
const masuk = async (p, username) => {
  await p.goto(BASE);
  await p.getByLabel('Username').fill(username);
  await p.getByLabel('Kata sandi', { exact: true }).fill(sandi);
  await p.getByRole('button', { name: 'Masuk', exact: true }).click();
};
await masuk(A, 'vano');
await A.getByTestId('btn-baru').or(A.getByTestId('group-card')).first().waitFor();

// ---------- sakelar di halaman Produk ----------
await A.goto(BASE + '/#/produk');
await A.getByTestId('family').waitFor();
assert(await A.getByTestId('baris-addon').count() === 1 && /2 buatan sendiri/.test(await A.getByTestId('baris-addon').innerText()) && await A.getByText('Coklat Evelyn').count() === 0, 'add-on terkumpul di satu baris, tidak tersebar di daftar produk');
await A.getByTestId('family').click();
const baris = (t) => A.locator('.family-item').filter({ hasText: t });
assert(await A.getByTestId('sakelar-katalog').count() === 4 && await A.getByTestId('sakelar-keluarga').count() === 1, 'setiap produk punya sakelar: 3 ukuran + 1 produk satuan, dan satu untuk seluruh jenis');
await baris('10 kuntum').first().getByRole('switch').click();
await sampai(() => rec('products', 'pl2701-polos').katalog === false, 'sakelar tersimpan di server');
await baris('tidak di katalog').waitFor();
assert(await baris('tidak di katalog').count() === 1 && /2 di katalog/.test(await A.getByTestId('family').innerText()), 'produk yang disembunyikan tetap di daftar dengan tanda "tidak di katalog"');
await A.waitForTimeout(300);
await A.screenshot({ path: path.join(SHOTS, 'katalog-produk.png') });
let pub = await publik();
assert(!pub.some((p) => p.id === 'pl2701-polos') && pub.find((p) => p.id === 'pl2701-lace').catalog.pembeda === true, 'halaman pelanggan: varian itu hilang, kembarannya tetap ditandai berbayar Lace');

await A.goto(BASE + '/#/kasir');
const kartu = A.getByTestId('group-card').filter({ hasText: 'Hand Bouquet' });
await kartu.filter({ hasText: '2 varian' }).waitFor();
await A.getByPlaceholder('Cari buket atau kode').fill('thumbelina 10');
await A.getByTestId('product-card').filter({ hasText: 'Thumbelina 10' }).first().waitFor();
await A.screenshot({ path: path.join(SHOTS, 'katalog-kasir.png') });
assert(await A.getByTestId('product-card').count() === 1 && /175\.000/.test(await A.getByTestId('product-card').innerText()), 'Kasir: varian tanpa Lace tidak tampil, harga varian Lace tetap Rp 175.000');
await A.getByPlaceholder('Cari buket atau kode').fill('');
await kartu.click();
const cfg = A.getByTestId('configurator');
await cfg.getByRole('button', { name: /^10 kuntum/ }).click();
assert(/175\.000/.test(await cfg.getByTestId('cfg-harga').textContent()), 'pemilih varian: 10 kuntum = Rp 175.000, sama dengan kartunya');
await cfg.getByTestId('cfg-tambah').click();

// produk di keranjang yang kemudian disembunyikan tetap bisa diubah
await push({ c: 'products', id: 'pl2701-lace', patch: { katalog: false } });
await kartu.filter({ hasText: '1 varian' }).waitFor();
await A.getByTestId('cart-line').locator('.cs-main').click();
assert(/175\.000/.test(await cfg.getByTestId('cfg-harga').textContent()), 'baris keranjang yang produknya disembunyikan tetap terbuka dengan harga yang sama');
await cfg.getByRole('button', { name: 'Batal' }).click();
await A.getByTestId('line-remove').click();

// satu sakelar untuk seluruh jenis, lalu diurungkan
await A.goto(BASE + '/#/produk');
await A.getByTestId('sakelar-keluarga').click();
await sampai(() => rec('products', 'pl2701-dua').katalog === false, 'seluruh jenis disembunyikan');
assert((await publik()).length === 0 && await A.getByTestId('sakelar-keluarga').getAttribute('aria-checked') === 'false', 'sakelar jenis menyembunyikan semua ukuran sekaligus');
await A.locator('.toast').getByRole('button', { name: 'Urungkan' }).click();
await sampai(() => rec('products', 'pl2701-dua').katalog === true, 'diurungkan');
assert(rec('products', 'pl2701-polos').katalog === false && rec('products', 'pl2701-lace').katalog === false, 'Urungkan hanya mengembalikan yang berubah oleh langkah itu');

// ---------- satu daftar add-on ----------
await A.getByTestId('baris-addon').click();
const D = A.getByRole('dialog', { name: 'Add-on', exact: true });
const own = (t) => D.getByTestId('addon-baris').filter({ hasText: t });
assert(await D.getByTestId('addon-baris').count() === 2 && await D.getByTestId('addon-bawaan-glitter').count() === 1, 'satu daftar: add-on buatan sendiri dan bawaan');
await own('Balon Love').getByRole('switch').click();
await D.getByTestId('addon-bawaan-glitter').getByRole('switch').click();
await sampai(() => rec('products', 'prd-balon').katalog === false && rec('settings', 'toko').addons_katalog?.glitter === false, 'sakelar add-on tersimpan');
assert(await D.getByTestId('addon-bawaan-pita').getByRole('switch').isDisabled(), 'add-on gratis tidak dijual satuan: sakelarnya tidak aktif');
await A.waitForTimeout(300);
await A.screenshot({ path: path.join(SHOTS, 'katalog-addon.png') });
await D.getByRole('button', { name: 'Tutup' }).click();
await A.goto(BASE + '/#/kasir');
await A.getByTestId('addon-card').click();
const P = A.getByRole('dialog', { name: 'Add-on satuan' });
const isi = await P.getByTestId('satuan-pilihan').innerText();
assert(/Coklat Evelyn/.test(isi) && !/Balon Love|Glitter/.test(isi), 'kartu Add-on Kasir hanya memuat yang sakelarnya menyala');
await P.getByRole('button', { name: 'Batal' }).click();
await A.getByTestId('product-card').filter({ hasText: 'Single Rose' }).click();
await A.getByTestId('btn-bayar').click();
await A.waitForTimeout(400);
if (await A.getByTestId('engage').isVisible().catch(() => false)) await A.getByRole('button', { name: 'Lewati' }).click();
await A.getByTestId('addon-open').click();
const bayar = await A.getByTestId('addon-dekor').innerText();
assert(/Coklat Evelyn/.test(bayar) && /Balon Love/.test(bayar) && /Glitter/.test(bayar), 'pembayaran tetap menawarkan semua add-on, termasuk yang tidak di katalog dan data lama "kartu sendiri"');
await A.getByRole('dialog', { name: 'Pilih add-on' }).getByRole('button', { name: 'Selesai' }).click();

// ---------- Hierarki ----------
await A.goto(BASE + '/#/produk');
await A.getByRole('radio', { name: 'Hierarki' }).click();
await A.getByTestId('ph').waitFor();
await A.getByRole('button', { name: 'Buka semua' }).click();
const cab = A.getByTestId('ph-cabang').filter({ hasText: 'Thumbelina' });
await cab.getByRole('switch').click();
await sampai(() => rec('products', 'pl2701-dua').katalog === false, 'sakelar cabang di Hierarki');
await A.locator('.toast').getByRole('button', { name: 'Urungkan' }).click();
await sampai(() => rec('products', 'pl2701-dua').katalog === true, 'Hierarki diurungkan');
assert(true, 'Hierarki: sakelar cabang dan Urungkan bekerja');
await A.waitForTimeout(300);
await A.screenshot({ path: path.join(SHOTS, 'katalog-hierarki.png') });

// ---------- tampilan HP ----------
await A.setViewportSize({ width: 390, height: 844 });
const muat = () => A.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
assert(await muat(), 'HP 390 px: Hierarki tidak melebar');
await A.waitForTimeout(200);
await A.screenshot({ path: path.join(SHOTS, 'katalog-hierarki-hp.png') });
await A.getByRole('radio', { name: 'Simple' }).click();
await A.getByTestId('family').click();
await A.waitForTimeout(300);
assert(await muat(), 'HP 390 px: daftar produk tidak melebar');
await A.screenshot({ path: path.join(SHOTS, 'katalog-produk-hp.png') });
await A.getByTestId('baris-addon').click();
await A.waitForTimeout(300);
await A.screenshot({ path: path.join(SHOTS, 'katalog-addon-hp.png') });
await D.getByRole('button', { name: 'Tutup' }).click();
await A.setViewportSize({ width: 1180, height: 820 });

// ---------- hapus akun ----------
const ctxP = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
const B = await ctxP.newPage();
await masuk(B, 'putri');
await B.getByTestId('shift-gate').waitFor();
await A.goto(BASE + '/#/pengaturan');
await A.getByRole('radio', { name: 'Staff' }).click();
const akunBaris = (u) => A.getByTestId('user-row').filter({ hasText: '@' + u });
await akunBaris('putri').waitFor();
assert(await akunBaris('vano').getByTestId('hapus-akun').count() === 0 && await A.getByTestId('hapus-akun').count() === 3, 'tombol Hapus ada di semua akun kecuali akun owner yang sedang masuk');
await akunBaris('mirna').getByTestId('hapus-akun').click();
await A.getByTestId('hapus-akun-tugas').waitFor();
assert(/1 pesanan/.test(await A.getByTestId('hapus-akun-tugas').innerText()), 'perangkai yang masih bertugas: jumlah pesanannya diperingatkan');
await A.getByRole('dialog').getByRole('button', { name: 'Batal' }).click();
assert(await akunBaris('mirna').count() === 1, 'Batal tidak menghapus');
await A.waitForTimeout(200);
await A.screenshot({ path: path.join(SHOTS, 'katalog-staff.png') });
await akunBaris('putri').getByTestId('hapus-akun').click();
await A.waitForTimeout(300);
await A.screenshot({ path: path.join(SHOTS, 'katalog-hapus-akun.png') });
await A.getByTestId('hapus-akun-ya').click();
await akunBaris('putri').waitFor({ state: 'detached' });
await sampai(() => rec('staff', akun.Putri).deleted === true, 'rekaman pegawai ditandai terhapus');
assert(!store.db.prepare('SELECT 1 FROM users WHERE id = ?').get(akun.Putri) && rec('orders', 'ord-mirna').cashier_name === 'Putri', 'akun hilang dari basis data, nama kasir di transaksi tetap');
await A.waitForTimeout(600);
assert(await A.getByTestId('calon-akun').filter({ hasText: 'Putri' }).count() === 0, 'pegawai yang akunnya dihapus tidak ditawari akun baru');
await B.reload();
await B.getByLabel('Username').waitFor({ timeout: 15000 });
assert(true, 'perangkat yang memakai akun itu keluar ke halaman masuk');

assert(galat.length === 0, `tidak ada galat halaman (${galat.join(' | ')})`);
await browser.close();
server.closeAllConnections?.(); server.close(); store.db.close();
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* folder sementara */ }
console.log(`\nSEMUA UJI KATALOG LULUS (${n} pemeriksaan)`);
process.exit(0);
