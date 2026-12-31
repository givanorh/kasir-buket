// Uji end-to-end: 2 perangkat (tablet kasir + HP ruang perangkai) terhadap server sungguhan.
// Jalankan: node e2e/e2e.mjs   (butuh Playwright + Chromium; app/dist sudah dibangun)
import { randomBytes, randomInt } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

// Nilai sekali pakai untuk server lokal, SMTP tiruan, dan simulasi rute.
const temporary = () => randomBytes(12).toString('hex');
const secret = {
  owner: temporary(), florist: temporary(), admin: temporary(), afterReset: temporary(),
  smtp: Array.from({ length: 16 }, () => String.fromCharCode(97 + randomInt(26))).join(''),
  route: randomBytes(36).toString('base64url'),
};
const examplePhone = () => '0800' + String(randomInt(10000000, 99999999));
const phone = { shop: examplePhone(), member: examplePhone(), customer: examplePhone(), staff: examplePhone() };
const spaced = number => number.match(/.{1,4}/g).join(' ');
const birthday = `2000-01-${randomInt(10, 20)}`;
const wrongBirthday = '2000-02-01';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || path.join(ROOT, 'e2e', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 8787;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-e2e-'));
const log = (...a) => console.log('•', ...a);
const assert = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); log('OK', m); };

// layanan rute tiruan: OpenRouteService menjawab 7,38 km; OSRM sengaja mati agar terbukti ORS yang dipakai
const http = await import('node:http');
const routeCalls = [];
const routeSrv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    routeCalls.push({ url: req.url, auth: req.headers.authorization, body });
    if (req.method === 'POST' && req.url === '/v2/directions/driving-car') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ routes: [{ summary: { distance: 7380, duration: 840 } }] })); }
    res.writeHead(503); res.end();
  });
});
await new Promise((r) => routeSrv.listen(0, '127.0.0.1', r));
const ROUTE = `http://127.0.0.1:${routeSrv.address().port}`;

const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/src/index.js'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, STATIC_DIR: path.join(ROOT, 'app/dist'), ORS_URL: ROUTE, OSRM_URL: ROUTE, GITHUB_API_URL: ROUTE, NOMINATIM_URL: ROUTE, NOTIFY_DELAY_MS: '300', NOTIFY_INTERVAL_MS: '400' }, stdio: 'inherit',
});
await new Promise((r) => setTimeout(r, 800));

const browser = await chromium.launch();
const tomorrow = new Date(Date.now() + 86400000);
const p2 = (n) => String(n).padStart(2, '0');
const dueStr = `${tomorrow.getFullYear()}-${p2(tomorrow.getMonth() + 1)}-${p2(tomorrow.getDate())}T10:00`;

try {
  // ---------- Perangkat A: tablet kasir (owner) ----------
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await ctxA.addInitScript(() => { window.__KB_TEST__ = true; });
  const A = await ctxA.newPage();
  A.on('pageerror', (e) => console.error('pageerror A', e));
  await A.goto(BASE);
  await A.getByLabel('Nama toko').fill('Buket Stabat');
  await A.getByLabel('Alamat toko').fill('Jalan Simulasi');
  await A.getByLabel('No. telepon/WA toko').fill(phone.shop);
  await A.getByLabel('Nama pemilik').fill('Vano');
  await A.getByLabel('Username').fill('vano');
  await A.getByLabel('Kata sandi (min. 6)').fill(secret.owner);
  assert((await A.getByText('Jenis perangkat ini').count()) === 0 && (await A.getByText('Dipakai untuk').count()) === 0, 'layar penyiapan tanpa pilihan jenis & fungsi perangkat');
  await A.getByRole('button', { name: 'Siapkan toko' }).click();
  await A.getByTestId('sync-badge').waitFor();
  assert(true, 'setup toko & login owner');
  // perangkat dikenali otomatis (komputer + akun owner = KO); owner memberi nama dan mengkategorikannya sebagai Kasir
  await A.goto(BASE + '/#/pengaturan');
  await A.getByTestId('device-row').first().waitFor();
  assert((await A.getByTestId('device-code').textContent()) === 'KO', 'perangkat pertama dikenali otomatis: Komputer + akun owner = kode KO');
  assert((await A.getByText('Perubahan ditolak server').count()) === 0, 'daftar teknis "Perubahan ditolak server" tidak lagi ditampilkan');
  const rowA = A.getByTestId('device-row').first();
  assert(/perangkat ini/.test(await rowA.textContent()) && /Chrome/.test(await rowA.textContent()) && /1× login/.test(await rowA.textContent()), 'daftar perangkat owner: browser, pengguna terakhir, jumlah login');
  await rowA.getByLabel('Nama perangkat KO').fill('Komputer depan');
  await rowA.getByLabel('Fungsi perangkat KO').selectOption('K');
  await rowA.getByTestId('device-save').click();
  await A.getByTestId('device-code').filter({ hasText: /^KK$/ }).waitFor({ timeout: 10000 });
  assert((await A.getByTestId('device-name').textContent()) === 'Komputer depan', 'owner mengganti nama + kategori: kode perangkat ini langsung menjadi KK, nama "Komputer depan"');

  // produk
  await A.goto(BASE + '/#/produk');
  for (const [nama, harga, hpp] of [['Buket Mawar Merah', '150000', '90000'], ['Buket Snack Wisuda', '120000', '70000'], ['Buket Uang 50rb x10', '650000', '560000']]) {
    await A.getByTestId('btn-produk-baru').click();
    await A.getByTestId('produk-nama').fill(nama);
    await A.getByLabel('Harga jual').fill(harga);
    await A.getByTestId('product-extra').locator('summary').click();
    await A.getByLabel('HPP').fill(hpp);
    await A.getByTestId('btn-simpan-produk').click();
  }
  await A.waitForFunction(() => document.querySelectorAll('.trow').length === 3, null, { timeout: 5000 }).catch(async () => { await A.screenshot({ path: path.join(SHOTS, 'debug-produk.png') }); });
  assert((await A.locator('.trow').count()) === 3, '3 produk tersimpan');
  // perubahan yang ditolak server (ID tidak sah, mis. "kp-" dari impor lama) tidak boleh tertinggal sebagai data hantu
  const idb = (fn, arg) => A.evaluate(async ([src, a]) => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    return (0, eval)(`(${src})`)(dbx, a);
  }, [fn.toString(), arg]);
  await idb(async (dbx) => {
    const tx = dbx.transaction(['products', 'outbox'], 'readwrite');
    tx.objectStore('products').put({ id: 'kp-', name: 'Produk hantu', price: 1, active: true });
    tx.objectStore('outbox').add({ c: 'products', id: 'kp-', patch: { name: 'Produk hantu', price: 1, active: true } });
    await new Promise((r) => { tx.oncomplete = r; });
  });
  await A.getByTestId('sync-badge').click();
  let ghost = true;
  for (let i = 0; i < 40 && ghost; i++) {
    await A.waitForTimeout(250);
    ghost = await idb((dbx) => new Promise((r) => { const q = dbx.transaction('products').objectStore('products').get('kp-'); q.onsuccess = () => r(!!q.result); }));
  }
  assert(!ghost && (await A.locator('.trow').count()) === 3, 'perubahan ber-ID tidak sah ditolak server lalu dibuang otomatis dari perangkat (tanpa daftar galat untuk pengguna)');

  // pengguna perangkai
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Staff' }).click();
  await A.getByLabel('Nama', { exact: true }).fill('Nazra');
  await A.getByLabel('Username').fill('rangkai1');
  await A.getByLabel('Kata sandi (min. 6)').fill(secret.florist);
  assert(await A.getByRole('button', { name: 'Tambah staff', exact: true }).isDisabled(), 'v1.19.4: staff baru wajib mengisi tanggal mulai bekerja');
  await A.getByLabel('Tanggal mulai bekerja', { exact: true }).fill('2024-01-15');
  await A.getByRole('group', { name: 'Peran', exact: true }).getByRole('button', { name: 'Admin' }).click();
  await A.getByRole('group', { name: 'Peran', exact: true }).getByRole('button', { name: 'Perangkai' }).click();
  await A.getByRole('button', { name: 'Tambah staff', exact: true }).click();
  await A.getByText('@rangkai1').waitFor();
  await A.getByLabel('Nama', { exact: true }).fill('Tiara');
  await A.getByLabel('Username').fill('tiara');
  await A.getByLabel('Kata sandi (min. 6)').fill(secret.admin);
  const mulaiTiara = new Date(Date.now() - 100 * 86400e3).toISOString().slice(0, 10); // 100 hari = 3 bulan penuh
  await A.getByLabel('Tanggal mulai bekerja', { exact: true }).fill(mulaiTiara);
  await A.getByText('Masa kerja 3 bulan · bonus 3/12 · THR 3/12').waitFor();
  await A.getByRole('button', { name: 'Tambah staff', exact: true }).click();
  await A.getByText('@tiara').waitFor();
  await A.getByTestId('user-row').filter({ hasText: '@rangkai1' }).filter({ hasText: 'mulai kerja 15 Jan 2024' }).waitFor();
  await A.getByTestId('user-row').filter({ hasText: '@tiara' }).filter({ hasText: '(3 bulan)' }).waitFor();
  assert(true, 'akun perangkai & Admin dibuat; tanggal mulai kerja dan masa kerja tampil di daftar staff');
  await A.getByRole('button', { name: 'Lihat sandi Tiara' }).click();
  await A.getByTestId('sandi-terlihat').filter({ hasText: secret.admin }).waitFor();
  assert(true, 'owner melihat sandi Tiara lewat tombol Lihat');
  await A.screenshot({ path: path.join(SHOTS, '21-lihat-sandi.png') });
  await A.getByRole('button', { name: 'Sembunyikan sandi Tiara' }).click();
  // tab Staff: pegawai di daftar gaji yang belum punya akun dibuatkan akun (1 pegawai = 1 akun, sandi acak dari server)
  assert(await A.getByRole('radio', { name: 'Staff' }).isChecked(), 'tab Pengguna berganti nama menjadi Staff');
  const calon = await A.getByTestId('calon-akun').allTextContents();
  assert(calon.length === 5 && ['Iin', 'Fira', 'Mirna', 'Putri', 'Ririn'].every((n) => calon.some((t) => t.includes(n))), `pegawai tanpa akun dari daftar gaji: ${calon.map((t) => t.split('·')[0].trim()).join(', ')} (Nazra & Tiara sudah punya)`);
  await A.getByLabel('Tanggal mulai bekerja Iin').fill('2023-06-01');
  await A.getByTestId('buat-semua-akun').click();
  await A.getByTestId('pegawai-tanpa-akun').waitFor({ state: 'detached', timeout: 15000 });
  await A.getByTestId('user-row').filter({ hasText: '@ririn' }).waitFor();
  assert((await A.getByTestId('user-row').count()) === 8, 'akun dibuat untuk 5 pegawai: owner + 7 pegawai = 8 akun');
  const iinRow = A.getByTestId('user-row').filter({ hasText: '@iin' });
  await iinRow.filter({ hasText: 'mulai kerja 1 Jun 2023' }).waitFor();
  const gajiRows = await idb((dbx) => new Promise((r) => { const q = dbx.transaction('costs').objectStore('costs').getAll(); q.onsuccess = () => r(q.result.filter((c) => c.kind === 'pegawai')); }));
  const tiaraRow = gajiRows.find((c) => c.name === 'Tiara');
  assert(gajiRows.length === 7 && tiaraRow.start === mulaiTiara && tiaraRow.salary === 1400000 && !!tiaraRow.user_id && gajiRows.find((c) => c.name === 'Iin').start === '2023-06-01',
    'tanggal mulai kerja tersimpan di baris gaji yang sama (7 pegawai, tidak ada baris ganda, gaji Tiara 1.400.000 tetap)');
  await A.getByRole('button', { name: 'Data pribadi Tiara' }).click();
  await A.getByRole('dialog', { name: 'Data pribadi Tiara' }).getByLabel('Tanggal mulai bekerja').fill('2024-02-01');
  await A.getByTestId('simpan-data-pribadi').click();
  await A.getByTestId('user-row').filter({ hasText: '@tiara' }).filter({ hasText: 'mulai kerja 1 Feb 2024' }).waitFor();
  assert(true, 'tanggal mulai kerja akun lama diubah lewat tombol Data');
  assert(await iinRow.getByRole('button', { name: 'Perangkai', pressed: true }).isVisible() && await A.getByTestId('user-row').filter({ hasText: '@putri' }).getByRole('button', { name: 'Admin', pressed: true }).isVisible(), 'peran awal dari daftar gaji: Iin Perangkai, Putri Admin');
  await iinRow.getByRole('button', { name: 'Admin' }).click();
  await iinRow.getByRole('button', { name: 'Admin', pressed: true }).waitFor();
  assert(await iinRow.getByRole('button', { name: 'Perangkai', pressed: true }).isVisible(), 'peran ganda: Iin menjadi Admin + Perangkai');
  await A.getByRole('button', { name: 'Lihat sandi Iin' }).click();
  assert(/^Sandi [A-Za-z0-9]{10}/.test((await A.getByTestId('sandi-terlihat').textContent()).trim()), 'sandi awal acak 10 karakter bisa dibuka owner untuk diberikan ke pegawai');
  await A.getByRole('button', { name: 'Sembunyikan sandi Iin' }).click();
  await A.screenshot({ path: path.join(SHOTS, '29-staff.png'), fullPage: true });

  // shift
  await A.goto(BASE + '/#/shift');
  assert((await A.getByLabel('Kas awal').inputValue()) === '1.000.000', 'kas awal laci kasir terisi modal kembalian bawaan Rp 1.000.000');
  await A.locator('.money input').first().fill('200000');
  await A.getByTestId('btn-buka-shift').click();
  await A.getByTestId('expected').waitFor();
  // dua laci: kas keluar/masuk hanya dari laci meja kamar (kas kecil), laci kasir hanya untuk kembalian
  const exp0 = (await A.getByTestId('expected').textContent()).trim();
  assert(/Rp\s?500\.000/.test(await A.getByTestId('saldo-kas-kecil').textContent()), 'kas kecil laci meja kamar mulai dari jumlah tetap Rp 500.000');
  await A.getByLabel('Kategori kas kecil').selectOption('Uang sampah');
  await A.getByLabel('Nominal kas kecil').fill('20000');
  await A.getByTestId('catat-kas-kecil').click();
  await A.getByTestId('saldo-kas-kecil').filter({ hasText: '480.000' }).waitFor();
  assert((await A.getByTestId('expected').textContent()).trim() === exp0 && (await A.getByText('Kas keluar tunai').count()) === 0, `kas keluar Rp 20.000 (uang sampah): laci meja kamar 500.000 − 20.000 = 480.000; laci kasir tetap ${exp0}`);
  await A.getByLabel('Nominal kas kecil').fill('600000');
  assert(await A.getByTestId('catat-kas-kecil').isDisabled(), 'kas keluar Rp 600.000 melebihi saldo laci meja kamar Rp 480.000: tombol Catat nonaktif');
  await A.getByLabel('Nominal kas kecil').fill('');
  await A.getByTestId('isi-ulang').click();
  await A.getByTestId('saldo-kas-kecil').filter({ hasText: /Rp\s?500\.000/ }).waitFor();
  assert((await A.getByTestId('kas-kecil-row').count()) === 2, 'isi ulang Rp 20.000 dicatat sebagai kas masuk; saldo kembali Rp 500.000');
  await A.getByTestId('kas-kecil').screenshot({ path: path.join(SHOTS, '25-kas-kecil.png') });

  // transaksi 1: pesanan besok, DP, QRIS
  await A.goto(BASE + '/#/kasir');
  const card = (n) => A.getByTestId('product-card').filter({ hasText: n });
  await card('Buket Mawar Merah').click();
  await A.getByTestId('cart-side').waitFor();
  assert(await A.getByTestId('cart-side').isVisible() && (await A.getByTestId('cart-open').isVisible()) === false, 'v1.11: keranjang samping langsung tampil setelah produk dipilih (tanpa klik tombol keranjang)');
  const line = (n) => A.getByTestId('cart-line').filter({ hasText: n });
  await card('Buket Mawar Merah').click();
  assert(await line('Buket Mawar Merah').getByTestId('line-qty').inputValue() === '1', 'klik ulang thumbnail tidak menambah jumlah (hanya menyorot baris di keranjang)');
  assert((await A.getByTestId('pstep-plus').count()) === 0 && (await A.getByTestId('pstep-minus').count()) === 0, 'tombol −/+ di thumbnail ditiadakan; tanda ✓ jumlah saja');
  assert((await card('Buket Mawar Merah').getByTestId('pin-badge').textContent()).includes('1'), 'thumbnail menampilkan tanda jumlah di keranjang');
  await line('Buket Mawar Merah').getByTestId('line-plus').click();
  await card('Buket Snack Wisuda').click();
  const snackLine = line('Buket Snack Wisuda');
  await snackLine.getByTestId('line-plus').click();
  assert(await snackLine.getByTestId('line-qty').inputValue() === '2', 'tombol + di panel: Snack menjadi 2');
  await snackLine.getByTestId('line-minus').click();
  assert(await snackLine.getByTestId('line-minus').isDisabled(), 'tombol − berhenti di 1 (hapus lewat tombol ×) agar tidak salah klik');
  await snackLine.getByTestId('line-remove').click();
  assert((await A.getByTestId('cart-line').filter({ hasText: 'Buket Snack Wisuda' }).count()) === 0, 'tombol × di panel menghapus baris Snack');
  await card('Buket Snack Wisuda').click();
  assert((await A.getByTestId('cart-total').textContent()).includes('Rp 420.000'), 'keranjang 2 × 150.000 + 120.000 = Rp 420.000');
  await A.getByTestId('bagikan-keranjang').click();
  await A.waitForFunction(() => (window.__KB_SHARELOG__ || []).length > 0);
  const share1 = await A.evaluate(() => window.__KB_SHARELOG__[0]);
  assert(share1.width === 1080 && share1.height > 500 && share1.texts.some((t) => t.includes('Buket Mawar Merah')) && share1.texts.includes('Rp 420.000') && share1.texts.includes('BELUM DIBAYAR'),
    `gambar rincian keranjang PNG ${share1.width}×${share1.height} px (${Math.round(share1.bytes / 1024)} KB): item, total Rp 420.000, label BELUM DIBAYAR`);
  await A.screenshot({ path: path.join(SHOTS, '1-kasir-tablet.png') });
  await A.getByTestId('btn-bayar').click();
  await A.getByTestId('cust-name').fill('Rina');
  await A.setViewportSize({width:1100,height:622});
  const columns = await A.locator('.pos .grid').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  assert(columns >= 3 && !(await A.locator('nav.side').isVisible()), 'Tablet 1100 × 622 menampilkan setidaknya tiga kolom dan menu tertutup');
  await A.getByRole('button', { name: 'Tutup keranjang' }).click();
  await A.getByRole('button', { name: 'Buka menu' }).click();
  await A.locator('nav.side a[href="#/riwayat"]').click();
  await A.getByRole('heading', { name: 'Riwayat', exact: true }).waitFor();
  assert(!(await A.getByTestId('cart-side').isVisible()), 'Keranjang tidak menutupi halaman lain');
  await A.getByRole('button', { name: 'Buka menu' }).click();
  await A.locator('nav.side a[href="#/kasir"]').click();
  await A.getByTestId('cart-open-wide').click();
  await A.getByTestId('cust-name').waitFor();
  assert(await A.getByTestId('cust-name').inputValue() === 'Rina', 'Draf checkout terjaga saat membuka Riwayat');
  await A.setViewportSize({width:1100,height:382});
  await A.getByTestId('cust-phone').focus();
  await A.waitForFunction(() => {
    const r = sel => document.querySelector(sel).getBoundingClientRect();
    const input = r('[data-testid=cust-phone]'), area = r('.cs-body');
    return input.top >= area.top - 1 && input.bottom <= area.bottom + 1 && r('[data-testid=btn-simpan]').bottom <= innerHeight;
  });
  assert(true, 'Kolom aktif dan Simpan tetap terlihat saat tinggi layar berkurang');
  await A.setViewportSize({width:1280,height:800});
  await A.getByLabel('Nomor HP', { exact: true }).fill(phone.member);
  assert((await A.getByTestId('florists').count()) === 0 && (await A.getByTestId('notes').count()) === 0 && await A.getByTestId('ready-info').isVisible(), 'pengambilan Ready: tanpa pilihan perangkai dan catatan perangkai');
  await A.getByRole('radio', { name: 'Ambil nanti' }).click();
  await A.getByTestId('florists').locator('summary').click();
  const flBtns = (await A.getByTestId('florists').getByRole('button').allTextContents()).map((t) => t.trim());
  assert(flBtns.join(',') === 'Belum ditunjuk,Fira,Iin,Mirna,Nazra', `pilihan perangkai = akun berperan Perangkai: ${flBtns.slice(1).join(', ')}`);
  await A.getByTestId('due').fill(dueStr);
  await A.getByTestId('greeting').locator('summary').click();
  await A.getByTestId('card').fill('Happy Graduation, Rina! Bangga sama kamu.');
  await A.getByTestId('addon-kartu').uncheck(); // v1.19.1: kartu ucapan kini berbayar (Rp 5.000 bawaan); adegan ini menguji alur lama tanpa biaya kartu
  await A.getByTestId('notes').fill('Wrapping pink pastel, pita satin putih');
  await A.getByTestId('florists').getByRole('button', { name: 'Nazra' }).click();
  assert(/tidak mendapat poin/.test(await A.getByTestId('non-member').textContent()), 'pelanggan baru bukan member: tidak dapat poin');
  await A.getByTestId('daftar-member').check();
  assert((await A.getByTestId('non-member').textContent()).includes('nomor member ' + phone.member), 'daftar member: nomor member = nomor HP');
  await A.getByRole('radio', { name: 'DP' }).click();
  await A.getByRole('button', { name: 'QRIS' }).click();
  assert((await A.getByTestId('dp-wajib').count()) === 0, 'buket < Rp 300.000: tidak ada kewajiban DP 50%');
  await A.getByTestId('bagikan-checkout').click();
  await A.waitForFunction(() => window.__KB_SHARELOG__.length > 1);
  const share2 = await A.evaluate(() => window.__KB_SHARELOG__[0]);
  assert(share2.texts.includes('Rina') || share2.texts.some((t) => t.includes('Rina')), 'gambar rincian dari layar Pembayaran memuat nama pelanggan');
  assert(share2.texts.includes('DP') && share2.texts.includes('Sisa saat ambil') && share2.texts.some((t) => t.includes('Happy Graduation')), 'gambar rincian memuat DP, sisa, dan kartu ucapan untuk dikonfirmasi pelanggan');
  await A.evaluate(async () => {
    // simpan gambar rincian sebagai berkas untuk dokumentasi
    window.__KB_SHARE_PNG__ = window.__KB_SHARELOG__[0].png;
  });
  const png = await A.evaluate(() => window.__KB_SHARE_PNG__);
  if (png) fs.writeFileSync(path.join(SHOTS, '26-rincian-pesanan.png'), Buffer.from(png, 'base64'));
  await A.screenshot({ path: path.join(SHOTS, '2-pembayaran-dp.png') });
  await A.getByTestId('btn-simpan').click();
  const no1 = await A.getByTestId('order-no').textContent();
  assert(/^\d{6}-KK001$/.test(no1), `nomor transaksi berawalan kode perangkat bermakna ${no1}`);
  const pk = await A.getByTestId('print-kasir').textContent();
  const pp = await A.getByTestId('print-produksi').textContent();
  assert(/dialog cetak dibuka/.test(pk), 'struk pelanggan → printer kasir');
  assert(/dikirim ke perangkat ruang perangkai/.test(pp), 'tiket produksi → antre ke stasiun ruang perangkai');
  await A.getByTestId('preview').filter({ hasText: 'SISA TAGIHAN' }).waitFor({ timeout: 5000 }).catch(() => {}); // pembayaran dimuat lewat liveQuery
  const prev = await A.getByTestId('preview').textContent();
  assert(/SISA TAGIHAN/.test(prev) && /DP QRIS/.test(prev), 'struk memuat DP & sisa tagihan');
  await A.screenshot({ path: path.join(SHOTS, '3-berhasil-struk.png') });
  await A.getByTestId('btn-baru').click();

  // ---------- Perangkat B: HP ruang perangkai ----------
  const ctxB = await browser.newContext({ ...devices['Pixel 7'] });
  await ctxB.addInitScript(() => { window.__KB_TEST__ = true; });
  const B = await ctxB.newPage();
  B.on('pageerror', (e) => console.error('pageerror B', e));
  await B.goto(BASE);
  await B.getByLabel('Username').fill('rangkai1');
  await B.getByLabel('Kata sandi').fill(secret.florist);
  assert((await B.getByText('Jenis perangkat ini').count()) === 0 && (await B.getByRole('radio').count()) === 0, 'layar masuk hanya username dan kata sandi');
  await B.screenshot({ path: path.join(SHOTS, '24-masuk-tanpa-pilihan.png') });
  await B.getByRole('button', { name: 'Masuk' }).click();
  await B.getByTestId('sync-badge').waitFor();
  await B.goto(BASE + '/#/pengaturan');
  await B.getByTestId('device-code').filter({ hasText: /^HR$/ }).waitFor({ timeout: 10000 });
  assert((await B.getByTestId('device-admin').count()) === 0, 'HP perangkai dikenali otomatis (HP + akun perangkai = HR); daftar perangkat hanya untuk owner');
  // owner melihat perangkat baru di riwayat login, lalu memberinya nama; HP itu menerima namanya tanpa masuk ulang
  await A.goto(BASE + '/#/pengaturan');
  const rowHR = A.getByTestId('device-row').filter({ has: A.locator('.code', { hasText: /^HR$/ }) });
  await rowHR.waitFor({ timeout: 15000 });
  assert(/Android/.test(await rowHR.textContent()) && /Nazra/.test(await rowHR.textContent()), `owner melihat HP baru: ${(await rowHR.locator('.muted').textContent()).replace(/\s+/g, ' ').trim()}`);
  await rowHR.getByLabel('Nama perangkat HR').fill('HP ruang rangkai');
  await rowHR.getByTestId('device-save').click();
  await B.getByTestId('device-name').filter({ hasText: 'HP ruang rangkai' }).waitFor({ timeout: 15000 });
  assert((await B.getByTestId('device-code').textContent()) === 'HR', 'nama dari owner sampai ke HP perangkai lewat sinkron; kode tetap HR');
  await A.getByTestId('login-log-toggle').click();
  const logTxt = await A.getByTestId('login-log').textContent();
  assert(/Nazra/.test(logTxt) && /Vano/.test(logTxt), 'riwayat login mencatat siapa masuk dari perangkat mana');
  await A.getByTestId('device-admin').screenshot({ path: path.join(SHOTS, '23-perangkat-terdaftar.png') });
  await B.getByRole('radio', { name: 'Printer' }).click();
  await B.getByTestId('printer-produksi').locator('select').selectOption('system');
  await B.getByTestId('station-produksi').check();
  await B.goto(BASE + '/#/produksi');
  await B.getByTestId('prod-card').first().waitFor({ timeout: 15000 });
  assert((await B.getByTestId('prod-card').count()) === 1, 'pesanan muncul otomatis di papan produksi HP perangkai');
  await B.waitForFunction(() => (window.__KB_PRINTLOG__ || []).some((x) => x.target === 'produksi'), null, { timeout: 15000 });
  const tiket = await B.evaluate(() => window.__KB_PRINTLOG__.find((x) => x.target === 'produksi').lines.join('\n'));
  assert(/TIKET PRODUKSI/.test(tiket) && /KARTU UCAPAN/.test(tiket) && !/Rp/.test(tiket), 'stasiun HP perangkai mencetak tiket otomatis (tanpa harga)');
  assert(/PERANGKAI : NAZRA/.test(tiket), 'tiket mencantumkan perangkai yang ditunjuk (Nazra)');
  console.log(tiket);
  await B.screenshot({ path: path.join(SHOTS, '4-produksi-hp.png') });
  assert(tiket.split('\n')[1].replace(/\s/g, '') === 'BUKETSTABAT', `tiket memuat nama cabang huruf besar ganda di bawah judul (satu stasiun untuk semua cabang): ${tiket.split('\n')[1].trim()}`);
  // v1.11: perangkai mengedit kartu ucapan dari Produksi, lalu mencetak ulang tiket bertanda REVISI
  const cardB1 = B.getByTestId('prod-card').first();
  await cardB1.getByTestId('btn-edit-teks').click();
  await B.getByTestId('teks-kartu').fill('Happy Graduation, Rina! Bangga sekali sama kamu.');
  await B.getByTestId('simpan-teks').click();
  await B.getByTestId('cetak-ulang-tiket').click();
  await B.waitForFunction(() => window.__KB_PRINTLOG__.some((x) => x.lines.join('\n').includes('REVISI')), null, { timeout: 10000 });
  const rev = await B.evaluate(() => window.__KB_PRINTLOG__.find((x) => x.lines.join('\n').includes('REVISI')).lines.join('\n'));
  assert(/Bangga sekali/.test(rev) && /\*\*\* REVISI \*\*\*/.test(rev), 'v1.11: perangkai mengedit kartu ucapan; tiket bertanda REVISI tercetak dengan teks baru');
  await cardB1.getByTestId('teks-diubah').waitFor();
  await B.goto(BASE + '/#/stasiun');
  await B.getByTestId('stasiun').waitFor();
  assert(/semua cabang/.test(await B.locator('.station-hero').textContent()), 'Mode Stasiun: stasiun tunggal untuk semua cabang, layar dijaga menyala');
  await B.screenshot({ path: path.join(SHOTS, '27-mode-stasiun.png') });
  await A.goto(BASE + '/#/produksi');
  const cardA1 = A.getByTestId('prod-card').filter({ hasText: no1.split('-').pop() });
  await cardA1.getByTestId('teks-diubah').waitFor({ timeout: 15000 });
  assert(/Bangga sekali/.test(await cardA1.textContent()) && /oleh Nazra/.test(await cardA1.getByTestId('teks-diubah').textContent()), 'edit kartu dari HP perangkai tersinkron ke kasir dengan tanda "Diubah … oleh Nazra"');
  // akun perangkai: menu hanya Produksi, Riwayat, Pengaturan; Riwayat tanpa nominal uang
  const navB = (await B.locator('nav.side a').allTextContents()).map((t) => t.replace(/\d+$/, '').trim());
  assert(navB.join(',') === 'Produksi,Riwayat,Print Ucapan,Pengaturan', `menu akun perangkai: ${navB.join(' › ')}`);
  await B.goto(BASE + '/#/riwayat');
  await B.getByTestId('order-row').first().waitFor();
  assert(!/Rp/.test(await B.locator('.table').textContent()) && (await B.getByRole('radio', { name: 'Belum lunas' }).count()) === 0, 'Riwayat perangkai tanpa nominal dan tanpa filter Belum lunas');
  assert(await B.getByTestId('history-action').count() === 0, 'Perangkai tidak dapat menghapus riwayat');
  await B.getByTestId('order-row').first().click();
  const tiketRiw = await B.getByTestId('riw-tiket').textContent();
  assert(/TIKET PRODUKSI/.test(tiketRiw) && !/Rp|TOTAL/.test(await B.getByTestId('riwayat-produksi').textContent()), 'detail Riwayat perangkai: tiket produksi + status, tanpa harga');
  await B.keyboard.press('Escape');
  await B.goto(BASE + '/#/produksi');
  await B.getByRole('button', { name: 'Mulai rangkai' }).click();

  // A melihat status produksi & status job cetak berubah tanpa tombol sinkron
  await A.goto(BASE + '/#/pesanan');
  await A.waitForFunction(() => location.hash.startsWith('#/riwayat'));
  const navTxt = (await A.locator('nav.side a').allTextContents()).map((t) => t.replace(/\d+$/, '').trim());
  assert(navTxt.indexOf('Riwayat') === navTxt.indexOf('Produksi') + 1 && !navTxt.includes('Pesanan'), `menu "Pesanan" berganti nama "Riwayat" dan berada di bawah Produksi (${navTxt.join(' › ')}); tautan lama #/pesanan dialihkan`);
  await A.locator('.trow', { hasText: no1 }).getByText('Dirangkai').waitFor({ timeout: 15000 });
  assert(true, 'status "Dirangkai" dari HP perangkai tampil di tablet kasir (realtime)');
  const dueTxt = await A.getByTestId('due-alert').textContent();
  assert(dueTxt.includes('besok') && !dueTxt.includes(no1.split('-').pop()), 'Peringatan satu baris tanpa kode');
  await A.locator('.due-open').click();
  assert((await A.getByTestId('due-besok').textContent()).includes(no1.split('-').pop()), 'Rincian pesanan besok cocok');
  await A.getByTestId('due-besok').getByRole('link').click();
  await A.getByRole('radio', { name: 'Besok', checked: true }).waitFor();
  assert(true, 'Peringatan besok membuka Produksi dengan filter Besok');
  const jobStatus = await A.evaluate(async () => {
    const req = indexedDB.open('kasir-buket');
    const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const all = await new Promise((r) => { const q = db.transaction('print_jobs').objectStore('print_jobs').getAll(); q.onsuccess = () => r(q.result); });
    return all.map((j) => j.status);
  });
  assert(jobStatus.includes('done'), `status job cetak tersinkron kembali: ${jobStatus.join(',')}`);

  // ---------- Offline lalu sinkron otomatis ----------
  await ctxA.setOffline(true);
  await A.goto(BASE + '/#/kasir').catch(() => {});
  await A.evaluate(() => { location.hash = '#/kasir'; });
  await card('Buket Snack Wisuda').click();
  await A.getByTestId('btn-bayar').click();
  await A.getByTestId('cust-name').fill('Budi');
  await A.getByRole('radio', { name: 'Ambil nanti' }).click();
  await A.getByTestId('due').fill(dueStr);
  assert(await A.getByTestId('florist-warn').isVisible(), 'checkout tanpa perangkai: peringatan "Perangkai belum ditunjuk"');
  assert(await A.getByTestId('btn-simpan').isDisabled(), 'Uang tunai kosong tidak dianggap uang pas');
  await A.getByRole('button', { name: 'Uang pas' }).click();
  await A.getByTestId('btn-simpan').click();
  const no2 = await A.getByTestId('order-no').textContent();
  await A.getByTestId('btn-baru').click();
  await A.waitForTimeout(1500);
  const badge = await A.getByTestId('sync-badge').textContent();
  assert(/Offline|menunggu/.test(badge), `transaksi offline tersimpan lokal (${badge.trim()})`);
  const t0 = Date.now();
  await ctxA.setOffline(false);
  await B.locator('[data-testid=prod-card]', { hasText: no2.split('-').pop() }).waitFor({ timeout: 40000 });
  assert(true, `setelah online, transaksi ${no2} sampai di HP perangkai otomatis dalam ${((Date.now() - t0) / 1000).toFixed(1)} dtk`);
  // pesanan tanpa perangkai: peringatan di kartu Antri + tombol Tunjuk perangkai (Admin/owner)
  const cardB2 = B.locator('[data-testid=prod-card]', { hasText: no2.split('-').pop() });
  await cardB2.getByTestId('belum-ditunjuk').waitFor();
  assert(await cardB2.getByTestId('act-antri').isDisabled() && (await cardB2.getByTestId('btn-tunjuk').count()) === 0, 'kartu Antri tanpa perangkai: peringatan "Perangkai belum ditunjuk"; perangkai tidak bisa memulai atau menunjuk diri sendiri');
  await A.goto(BASE + '/#/produksi');
  const cardA2 = A.locator('[data-testid=prod-card]', { hasText: no2.split('-').pop() });
  await cardA2.getByTestId('btn-tunjuk').click();
  await A.getByTestId('tunjuk-modal').waitFor();
  await A.screenshot({ path: path.join(SHOTS, '30-tunjuk-perangkai.png') });
  await A.getByTestId('tunjuk-pilihan').getByRole('button', { name: 'Iin', exact: true }).click();
  await cardB2.getByTestId('bc-perangkai').getByText('Iin').waitFor({ timeout: 15000 });
  assert((await cardB2.getByTestId('belum-ditunjuk').count()) === 0 && await cardB2.getByTestId('act-antri').isDisabled() && (await cardA2.getByTestId('btn-tunjuk').count()) === 0,
    'owner menunjuk Iin lewat tombol Tunjuk perangkai; di HP Nazra tombol Mulai rangkai tetap abu-abu (hanya Iin yang bisa)');

  // peran di papan Produksi: antri/dirangkai dikonfirmasi perangkai, "Sudah diambil" dikonfirmasi kasir
  const cardA = (no) => A.locator('[data-testid=prod-card]', { hasText: no.split('-').pop() });
  const cardB = (no) => B.locator('[data-testid=prod-card]', { hasText: no.split('-').pop() });
  await A.goto(BASE + '/#/produksi');
  await cardA(no1).getByTestId('act-dirangkai').waitFor();
  // v1.29: rekap beban perangkai hanya untuk owner; jumlah kolom = Semua, dan "belum" turun begitu perangkai menyelesaikan rangkaian
  const sel = async (p, i) => { const td = A.getByTestId('beban-' + p).locator('td').nth(i); return [Number(await td.locator('b').textContent()), (await td.locator('span').count()) ? parseInt(await td.locator('span').textContent(), 10) : 0]; };
  const kolom = await A.getByTestId('beban').locator('thead th').allTextContents();
  const rekap = async (p) => Promise.all(kolom.map((_, i) => sel(p, i)));
  await A.getByTestId('beban-tahun').waitFor();
  const barisUji = Number(dueStr.slice(0, 4)) === new Date().getFullYear() ? 'tahun' : 'minggu'; // 31 Desember: pesanan uji (besok) jatuh di tahun berikutnya
  const awalB = await rekap(barisUji);
  for (const p of ['hari', 'minggu', 'tahun']) { const r = await rekap(p), n = r.length - 1; for (const k of [0, 1]) if (r.slice(0, n).reduce((s, x) => s + x[k], 0) !== r[n][k]) assert(false, `v1.29: jumlah kolom ${p} tidak sama dengan Semua ${JSON.stringify(r)}`); }
  assert(awalB.at(-1)[0] > 0 && (await B.getByTestId('beban').count()) === 0, `v1.29: owner melihat beban tiap perangkai (${kolom.map((k, i) => `${k} ${awalB[i].join('/')}`).join(', ')}), akun perangkai tidak`);
  await A.screenshot({ path: path.join(SHOTS, '40-beban-perangkai.png') });
  await cardB(no1).getByTestId('act-dirangkai').click();
  await cardB(no1).getByTestId('act-siap').waitFor({ timeout: 15000 });
  assert(await cardB(no1).getByTestId('act-siap').isDisabled() && (await cardB(no1).getByTestId('btn-bayar-pelunasan').count()) === 0, 'perangkai: status Siap, tombol "Sudah diambil" abu-abu dan tanpa tombol bayar');
  await cardB(no1).scrollIntoViewIfNeeded();
  await B.screenshot({ path: path.join(SHOTS, '21-perangkai-siap-abu.png') });
  // pelunasan: pesanan Siap + DP → tombol "Bayar pelunasan" (bukan "Sudah diambil")
  await cardA(no1).getByTestId('btn-bayar-pelunasan').waitFor({ timeout: 15000 });
  const akhirB = await rekap(barisUji);
  assert(akhirB.at(-1)[0] === awalB.at(-1)[0] && akhirB.at(-1)[1] === awalB.at(-1)[1] - 3, `v1.29: 3 buket selesai dirangkai → jumlah tetap ${akhirB.at(-1)[0]}, belum selesai ${awalB.at(-1)[1]} → ${akhirB.at(-1)[1]}`);
  assert((await cardA(no1).getByTestId('act-siap').count()) === 0, 'kasir: pesanan Siap yang masih DP menampilkan "Bayar pelunasan", bukan "Sudah diambil"');
  await cardA(no1).getByTestId('btn-bayar-pelunasan').click();
  await A.getByTestId('pelunasan').waitFor();
  await A.screenshot({ path: path.join(SHOTS, '19-pelunasan.png') });
  const nLog = await A.evaluate(() => window.__KB_PRINTLOG__.length);
  await A.getByTestId('btn-lunasi').click();
  await A.waitForFunction((n) => window.__KB_PRINTLOG__.length > n, nLog, { timeout: 10000 });
  const strukL = await A.evaluate(() => window.__KB_PRINTLOG__[0].lines.join('\n'));
  assert(/\*\* STRUK PELUNASAN \*\*/.test(strukL) && /DP QRIS/.test(strukL) && /PELUNASAN TUNAI/.test(strukL) && /\n\s*LUNAS\s*\n/.test(strukL) && !/SISA TAGIHAN/.test(strukL) && (strukL.match(/TGL \d{2}\.\d{2}\.\d{2}/g) || []).length === 2, 'pelunasan DP mencetak struk pelunasan: DP + pelunasan bertanggal, status LUNAS');
  console.log(strukL);
  await cardA(no1).waitFor({ state: 'detached', timeout: 10000 });
  await cardB(no1).waitFor({ state: 'detached', timeout: 15000 });
  assert(true, 'v1.28.2: pelunasan di kolom Siap langsung menyelesaikan pesanan, kartunya keluar dari papan kasir dan HP perangkai tanpa "Sudah diambil"');
  // Riwayat: hanya invoice + status; DP dan pelunasan lengkap dengan nominal & tanggal, tanpa jendela pelunasan
  await A.goto(BASE + '/#/riwayat');
  await A.locator('.trow', { hasText: no1 }).click();
  await A.getByTestId('riwayat-detail').waitFor();
  const riwDp = await A.getByTestId('riw-dp').textContent();
  const riwPl = await A.getByTestId('riw-pelunasan').textContent();
  const riwInv = await A.getByTestId('riw-invoice').textContent();
  assert(/DP · QRIS/.test(riwDp) && /Rp/.test(riwDp) && /\d{2}:\d{2}/.test(riwDp) && /Pelunasan · Tunai/.test(riwPl) && /\d{2}:\d{2}/.test(riwPl) && /Lunas/.test(await A.getByTestId('riw-sisa').textContent()), `riwayat: nominal + tanggal DP (${riwDp.trim()}) dan pelunasan (${riwPl.trim()})`);
  assert(/LUNAS/.test(riwInv) && /PELUNASAN TUNAI/.test(riwInv) && (await A.getByTestId('btn-lunasi').count()) === 0 && (await A.getByTestId('btn-batal').count()) === 0 && (await A.getByTestId('status-chips').count()) === 0, 'riwayat hanya catatan: invoice tampil, tanpa form pelunasan, ubah status, atau pembatalan');
  await A.screenshot({ path: path.join(SHOTS, '20-riwayat-detail.png') });
  await A.keyboard.press('Escape');

  const oldRow = A.getByTestId('order-row').filter({hasText:no1});
  await oldRow.getByTestId('history-action').click();
  await A.getByTestId('history-confirm').click();
  await oldRow.waitFor({state:'hidden'});
  await A.goto(BASE + '/#/laporan');
  await A.getByTestId('kpis').getByText('Rp 540.000').waitFor({ timeout: 10000 });
  assert(true, 'Penjualan tetap Rp 540.000 saat transaksi disembunyikan');
  await A.goto(BASE + '/#/riwayat');
  await A.getByRole('radio',{name:'Dihapus'}).click();
  await oldRow.getByTestId('history-action').click();
  await A.getByTestId('history-confirm').click();
  await A.getByRole('radio',{name:'Hari ini'}).click();
  await oldRow.waitFor();
  assert(true,'Owner bisa memulihkan riwayat');
  // laporan
  await A.goto(BASE + '/#/laporan');
  await A.getByTestId('kpis').getByText('Rp 540.000').waitFor({ timeout: 10000 });
  const kpis = await A.getByTestId('kpis').textContent();
  assert(/^Transaksi2\d/.test(kpis.replace(/\s/g, '')), 'laporan: 2 transaksi');
  assert(kpis.includes('Rp 540.000'), 'laporan: penjualan bersih Rp 540.000 (420.000 + 120.000)');
  assert(await A.getByText('✓ cocok').isVisible(), 'rekonsiliasi dibayar + sisa = penjualan bersih');
  await A.screenshot({ path: path.join(SHOTS, '5-laporan.png'), fullPage: true });
  // ---------- ongkir otomatis, pop-up ulasan & survei, poin loyalitas ----------
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Toko & cabang' }).click();
  const outletBox = A.locator('.box').filter({ has: A.getByPlaceholder('Link Google Maps toko atau 3.7536, 98.4497') });
  await outletBox.getByPlaceholder('Link Google Maps toko atau 3.7536, 98.4497').fill('3.7536, 98.4497');
  await outletBox.getByRole('button', { name: 'Simpan' }).click();
  await A.getByText('Tersimpan: 3.75360, 98.44970').waitFor();
  await A.getByRole('radio', { name: 'Promo, poin & ongkir' }).click();
  await A.getByLabel('Frekuensi pop-up').fill('1');
  await A.getByPlaceholder('https://g.page/r/…/review').fill('https://g.page/r/buketstabat/review');
  // diskon ulasan: 3 kolom bawaan, tambah kolom persen, budget bulanan
  assert((await A.getByTestId('tier-row').count()) === 3, 'diskon ulasan: 3 kolom bawaan (Rp 5.000 / 7.500 / 10.000)');
  assert(/Rp\s?250\.000/.test(await A.getByTestId('review-card').textContent()) || (await A.getByLabel('Budget diskon ulasan per bulan').inputValue()).replace(/\D/g, '') === '250000', 'budget bawaan Rp 250.000/bulan');
  await A.getByTestId('tambah-kolom-diskon').click();
  const newTier = A.getByTestId('tier-row').nth(3);
  await newTier.getByLabel('Nama kolom diskon').fill('Ulasan + video');
  await newTier.getByRole('radio', { name: '%' }).click();
  await newTier.getByLabel('Persen Ulasan + video').fill('15');
  await newTier.getByLabel('Maksimal Ulasan + video').fill('25000');
  await A.getByLabel('Budget diskon ulasan per bulan').fill('20000');
  assert((await A.getByTestId('tier-row').count()) === 4, 'kolom diskon ke-4 ditambahkan: 15% maks Rp 25.000');
  // v1.28: tujuan sewa dengan antar-jemput tetap bisa ditambah, diubah, dihapus owner
  await A.getByTestId('tujuan-tambah').click();
  const tujuanBaru = A.getByTestId('tujuan-row').last();
  await tujuanBaru.locator('input').first().fill('Hinai');
  await tujuanBaru.getByLabel(/^Antar-jemput/).fill('45000');
  await A.getByTestId('simpan-promo').click();
  await A.getByTestId('ors-key').fill(secret.route);
  await A.getByRole('button', { name: 'Simpan kunci' }).click();
  await A.getByText('kunci …' + secret.route.slice(-4)).waitFor();
  assert(true, 'kunci OpenRouteService tersimpan di server (hanya 4 karakter terakhir ditampilkan)');
  await A.screenshot({ path: path.join(SHOTS, '7-pengaturan-promo.png'), fullPage: true });
  // bank survei: ≥ 15 pertanyaan bawaan, bisa ditambah
  await A.getByRole('radio', { name: 'Survei' }).click();
  await A.getByTestId('survey-row').first().waitFor();
  const nq = await A.getByTestId('survey-row').count();
  assert(nq >= 15, `tab Survei: ${nq} pertanyaan bawaan`);
  await A.getByTestId('tanya-baru').click();
  await A.getByTestId('tanya-teks').fill('Warna buket favorit?');
  await A.getByTestId('tanya-opsi').fill('Pink\nPutih\nMerah');
  await A.getByTestId('simpan-tanya').click();
  await A.waitForFunction((n) => document.querySelectorAll('[data-testid=survey-row]').length === n + 1, nq);
  assert(true, 'pertanyaan survei baru ditambahkan');
  await A.screenshot({ path: path.join(SHOTS, '12-survei.png'), fullPage: true });
  await A.goto(BASE + '/#/kasir');
  await card('Buket Uang 50rb x10').click();
  await A.getByTestId('btn-bayar').click();
  await A.getByTestId('engage').waitFor();
  const rb = await A.getByTestId('review-budget').textContent();
  assert(/Rp\s?20\.000/.test(rb) && /0 transaksi/.test(rb), `pop-up menampilkan sisa budget bulan ini: ${rb.replace(/\s+/g, ' ')}`);
  const video = A.locator('.tiers button', { hasText: 'Ulasan + video' });
  assert(/Rp\s?25\.000/.test(await video.textContent()) && await video.isDisabled(), 'kolom 15% × 650.000 = 97.500 → maks 25.000 melebihi sisa budget 20.000: dinonaktifkan');
  await A.getByTestId('tier-rt-foto').click();
  const qBlocks = A.getByTestId('survey-q');
  await qBlocks.first().waitFor();
  const surveyAns = [];
  for (let i = 0; i < await qBlocks.count(); i++) {
    const blk = qBlocks.nth(i);
    surveyAns.push([await blk.locator('h3').textContent(), await blk.locator('button').first().textContent()]);
    await blk.locator('button').first().click();
  }
  assert(surveyAns.length === 2, `pop-up menampilkan 2 pertanyaan acak: ${surveyAns.map((x) => x.join(' → ')).join('; ')}`);
  await A.screenshot({ path: path.join(SHOTS, '8-popup-ulasan-survei.png') });
  await A.getByTestId('engage-next').click();
  assert(true, 'pop-up ulasan Google Maps (QR) & survei muncul sesuai frekuensi');
  await A.getByLabel('Nomor HP', { exact: true }).fill(spaced(phone.member));
  await A.getByTestId('cust-found').getByText('Rina').waitFor();
  assert(await A.getByTestId('cust-name').inputValue() === 'Rina', 'nomor HP member diisi → nama terisi otomatis dari data member');
  await A.getByTestId('member').getByText('42 poin').waitFor();
  assert(true, 'member dikenali dari nomor HP: 42 poin dari transaksi pertama (⌊420.000 ÷ 10.000⌋)');
  await A.getByRole('radio', { name: 'Diantar' }).click();
  assert(/Titik awal ongkir: /.test(await A.getByTestId('ongkir-asal').textContent()), `titik awal ongkir ditampilkan: ${(await A.getByTestId('ongkir-asal').textContent()).trim()}`);
  assert((await A.getByTestId('dp-wajib').count()) === 0, 'Lunas tidak menampilkan peringatan DP');
  await A.getByRole('radio', { name: 'DP' }).click();
  const dpW = await A.getByTestId('dp-wajib').textContent();
  assert(/Rp\s?325\.000/.test(dpW) && /50% × Rp\s?650\.000/.test(dpW), `buket berharga dasar ≥ Rp 300.000 wajib DP 50%: 50% × 650.000 = 325.000 (${dpW.replace(/\s+/g, ' ').trim()})`);
  // v1.17: titik ribuan km (kasus 17 Des 2026: rute 1.912,3 km → ongkir Rp 5.737.000) ditolak sebelum rute dihitung
  await A.getByTestId('maps-input').fill('-6.2088, 106.8456');
  await A.getByTestId('btn-ongkir').click();
  await A.getByTestId('ongkir-warn').waitFor({ timeout: 20000 });
  const farWarn = await A.getByTestId('ongkir-warn').textContent();
  assert(/di luar radius layanan 60 km/.test(farWarn) && Number((await A.getByLabel('Ongkir').inputValue()).replace(/\D/g, '') || 0) === 0 && (await A.getByTestId('ongkir-pakai').count()) === 0,
    `v1.17: titik di luar radius ditolak, ongkir tetap 0 (${farWarn.replace(/\s+/g, ' ').trim().slice(0, 90)}…)`);
  await A.getByRole('radio', { name: 'Lunas' }).click();
  await A.getByTestId('maps-input').fill('3.80, 98.50');
  await A.getByTestId('btn-ongkir').click();
  await A.getByTestId('ongkir-calc').waitFor({ timeout: 20000 });
  const calcText = await A.getByTestId('ongkir-calc').textContent();
  const fee = Number((await A.getByLabel('Ongkir').inputValue()).replace(/\D/g, ''));
  console.log('   ', calcText);
  assert(fee === 23000 && /7,4 km × Rp 3\.000 = Rp 22\.200 → dibulatkan Rp 23\.000/.test(calcText) && /OpenRouteService/.test(calcText), `ongkir rute jalan ORS: 7,38 km → 7,4 km × 3.000 = 22.200 → Rp ${fee.toLocaleString('id-ID')}`);
  assert((await A.getByTestId('ongkir-warn').count()) === 0 && /pin dari link/.test(await A.getByTestId('ongkir-titik').textContent()) && /maps\?q=3\.800000,98\.500000/.test(await A.getByTestId('ongkir-peta').getAttribute('href')),
    'v1.17: hasil ongkir menampilkan asal titik (pin) dan tautan "Lihat di peta"');
  const orsCall = routeCalls.find((c) => c.url === '/v2/directions/driving-car');
  assert(orsCall && orsCall.auth === secret.route && JSON.parse(orsCall.body).coordinates[1][0] === 98.5, 'server memanggil OpenRouteService dengan kunci & koordinat [lng, lat]');
  await A.getByLabel('Nama penerima').fill('Dewi');
  await A.getByLabel('Alamat lengkap').fill('Alamat simulasi');
  await A.getByRole('button', { name: 'QRIS' }).click();
  const tot = Number((await A.getByTestId('total').textContent()).replace(/\D/g, ''));
  assert(await A.getByTestId('addon-plastik').isChecked() && (await A.getByTestId('addon-plastik-qty').textContent()) === '1', 'v1.19: buket berharga dasar 650.000 (> 300.000) → plastik tercentang otomatis, 1 buah');
  assert(tot === 650000 - 10000 + fee + 5000, `total = 650.000 − diskon ulasan 10.000 + ongkir ${fee.toLocaleString('id-ID')} + plastik 5.000 = ${tot.toLocaleString('id-ID')}`);
  await A.screenshot({ path: path.join(SHOTS, '9-checkout-antar.png') });
  await A.getByTestId('btn-simpan').click();
  const prevStruk = await A.getByTestId('preview').textContent();
  assert(/DISKON ULASAN/.test(prevStruk) && /ONGKIR/.test(prevStruk) && /TOTAL BELANJA/.test(prevStruk), 'struk gaya minimarket memuat diskon ulasan, ongkir, total');
  await A.screenshot({ path: path.join(SHOTS, '3b-struk-baru.png') });
  await A.getByTestId('btn-baru').click();
  await A.goto(BASE + '/#/pelanggan');
  await A.locator('.trow', { hasText: 'Rina' }).click();
  await A.getByTestId('poin').filter({ hasText: '106' }).waitFor();
  assert(true, 'profil pelanggan: saldo poin 42 + 64 = 106');
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Promo, poin & ongkir' }).click();
  await A.getByTestId('review-usage').filter({ hasText: 'Rp 10.000' }).waitFor();
  assert(/1 transaksi · sisa Rp\s?10\.000/.test(await A.getByTestId('review-usage').textContent()), 'pemakaian budget bulan ini: Rp 10.000 (1 transaksi), sisa Rp 10.000');
  await A.getByTestId('review-card').screenshot({ path: path.join(SHOTS, '18-diskon-ulasan.png') });
  await A.screenshot({ path: path.join(SHOTS, '10-profil-pelanggan.png') });
  await A.goto(BASE + '/#/riwayat');
  await A.getByTestId('reprint').first().click();
  await A.getByText(/dikirim ke printer/).first().waitFor();
  assert(true, 'cetak ulang struk langsung dari baris pesanan');
  await A.goto(BASE + '/#/laporan');
  await A.getByRole('radio', { name: 'Analisis penjualan' }).click();
  for (const [qText] of surveyAns) await A.getByTestId('analisis').getByText(qText, { exact: false }).first().waitFor();
  assert(true, 'jawaban 2 pertanyaan acak masuk ke analisis penjualan');
  await A.screenshot({ path: path.join(SHOTS, '11-analisis.png'), fullPage: true });

  // impor data Kasir Pintar (format sesuai respons getJsonLaporanModal & laporan_filter_labarugi)
  const y = new Date(Date.now() - 86400000);
  const yStr = `${y.getFullYear()}-${p2(y.getMonth() + 1)}-${p2(y.getDate())}`;
  const kp = {
    products: [
      { id: 901, id_barang: 'B901', kode_barang: 'BWJ', nama_barang: 'Buket Wisuda Jumbo', kategori: 'Wisuda', harga_jual: 350000, harga_beli: 200000, harga_modal: 0, stok: 0, soft_delete: 0, barang_jasa: 'barang' },
      { id: 902, id_barang: 'B902', kode_barang: 'BBM', nama_barang: 'Buket Bunga Mini', kategori: 'Bunga', harga_jual: 75000, harga_beli: 40000, harga_modal: 0, stok: 5, soft_delete: 0, barang_jasa: 'barang' },
    ],
    categories: [{ nama: 'Wisuda' }, { nama: 'Bunga' }],
    customers: [],
    transactions: [
      { jenis: 'pemasukan', kode: 'TRX1', no_struk: 'KP-0001', timestamp: `${yStr} 10:15:00`, total: 425000, grand_total: 425000, bayar: 500000, kembali: 75000, metode_pembayaran: '0', kasir: 'Kasir Lama', hpp: 240000,
        data_transaksi: [{ nama_barang: 'Buket Wisuda Jumbo', kode_barang: 'BWJ', banyak_barang: 1, harga_jual: 350000, harga_beli: 200000, nilai_diskon: 0, catatan: '' }, { nama_barang: 'Buket Bunga Mini', kode_barang: 'BBM', banyak_barang: 1, harga_jual: 75000, harga_beli: 40000, nilai_diskon: 0, catatan: 'pink' }] },
      { jenis: 'pemasukan', kode: 'TRX2', no_struk: 'KP-0002', timestamp: `${yStr} 14:00:00`, total: 75000, grand_total: 75000, bayar: 75000, kembali: 0, metode_pembayaran: '105', kasir: 'Kasir Lama', hpp: 40000,
        data_transaksi: [{ nama_barang: 'Buket Bunga Mini', kode_barang: 'BBM', banyak_barang: 1, harga_jual: 75000, harga_beli: 40000, nilai_diskon: 0, catatan: '' }] },
      { jenis: 'pengeluaran', kode: 'X1', timestamp: `${yStr} 15:00:00`, total: 10000 },
    ],
  };
  const kpFile = path.join(dataDir, 'kasirpintar-ekspor.json');
  fs.writeFileSync(kpFile, JSON.stringify(kp));
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Impor Kasir Pintar' }).click();
  const isi = () => idb(async (dbx) => { const out = {}; for (const c of ['products', 'customers', 'costs', 'staff', 'settings', 'categories', 'orders']) out[c] = await new Promise((r) => { const q = dbx.transaction(c).objectStore(c).getAll(); q.onsuccess = () => r(c === 'orders' ? q.result.length : JSON.stringify(q.result)); }); return out; });
  const sebelum = await isi();
  await A.locator('input[type=file]').setInputFiles(kpFile);
  await A.getByTestId('impor-nilai').getByText('Rp 500.000').waitFor();
  assert((await A.getByTestId('impor-transaksi').textContent()) === '2 baru', 'v1.19.4: pratinjau impor 2 transaksi baru senilai Rp 500.000 untuk dicocokkan');
  await A.screenshot({ path: path.join(SHOTS, '37-impor-transaksi.png'), fullPage: true });
  await A.getByRole('button', { name: 'Impor sekarang' }).click();
  await A.getByText('Impor selesai').waitFor({ timeout: 10000 });
  const sesudah = await isi();
  assert(['products', 'customers', 'costs', 'staff', 'settings', 'categories'].every((c) => sebelum[c] === sesudah[c]) && sesudah.orders === sebelum.orders + 2,
    'v1.19.4: impor bawaan hanya menambah 2 transaksi; produk, kategori, pelanggan, staff, gaji, dan pengaturan identik sebelum & sesudah');
  await A.locator('input[type=file]').setInputFiles([]);
  await A.locator('input[type=file]').setInputFiles(kpFile);
  await A.getByTestId('impor-transaksi').getByText('0 baru · 2 sudah ada, dilewati').waitFor();
  assert(await A.getByRole('button', { name: 'Impor sekarang' }).isDisabled(), 'v1.19.4: impor ulang berkas yang sama tidak mengubah apa pun');
  await A.goto(BASE + '/#/laporan');
  await A.getByRole('radio', { name: 'Kemarin' }).click();
  await A.getByTestId('kpis').getByText('Rp 500.000').waitFor({ timeout: 10000 });
  const kpk = (await A.getByTestId('kpis').textContent()).replace(/\s/g, '');
  assert(/^Transaksi2\d/.test(kpk) && kpk.includes('Rp220.000'), 'impor Kasir Pintar: 2 transaksi kemarin, penjualan Rp 500.000, laba kotor Rp 220.000');
  await A.getByTestId('sync-badge').filter({ hasText: 'Tersinkron' }).waitFor({ timeout: 10000 });
  await B.getByTestId('sync-badge').filter({ hasText: 'Tersinkron' }).waitFor({ timeout: 10000 });
  assert(true, 'kedua perangkat kembali berstatus "Tersinkron" (antrean 0)');

  // ---------- kalender event & belanja bahan (owner) ----------
  await A.goto(BASE + '/#/kalender');
  await A.getByRole('radio', { name: '2026' }).click(); // halaman terbuka di tahun berjalan; event bawaan ada di 2026
  await A.getByTestId('event-row').first().waitFor({ timeout: 15000 });
  const nev = await A.getByTestId('event-row').count();
  const rowOf = (t) => A.locator('[data-testid=event-row] .ev-main > div > b').filter({ hasText: t }).count();
  assert(nev >= 30 && await rowOf('Valentine') === 1 && await rowOf('Hari Guru Nasional') === 1, `kalender 2026 terisi otomatis: ${nev} event`);
  const kf = await A.getByTestId('filter-kategori').textContent();
  assert(/Libur Nasional/.test(kf) && /Lokal/.test(kf) && /Puncak Penjualan/.test(kf) && !/Musim|Momen buket/.test(kf) && await rowOf('Ramadan') === 0, 'kategori: Libur Nasional, Lokal, Puncak Penjualan (Momen buket diganti, Musim & Ramadan dihapus)');
  await A.getByTestId('filter-kategori').getByRole('button', { name: /Puncak Penjualan/ }).click();
  const nMomen = Number((await A.getByTestId('filter-kategori').getByRole('button', { name: /Puncak Penjualan/ }).locator('em').textContent()).trim());
  await A.getByRole('radio', { name: 'Total omzet' }).click();
  await A.getByTestId('urut-omzet').waitFor();
  assert((await A.getByTestId('rank-row').count()) === nMomen && nMomen > 5, `filter Puncak Penjualan + urut total omzet: ${nMomen} event berperingkat`);
  await A.screenshot({ path: path.join(SHOTS, '22-kalender-urut-omzet.png'), fullPage: true });
  const rankNos = async () => (await A.locator('[data-testid=rank-row] .rank-no').allTextContents()).map(Number);
  const desc = await rankNos();
  await A.getByRole('radio', { name: /Terkecil dulu/ }).click();
  const asc = await rankNos();
  assert(desc[0] === 1 && asc[0] === nMomen && asc.join() === [...desc].reverse().join(), `omzet: terbesar dulu (peringkat ${desc[0]} di atas) ↔ terkecil dulu (peringkat ${asc[0]} di atas)`);
  await A.getByRole('radio', { name: 'Tanggal' }).click();
  await A.getByTestId('filter-kategori').getByRole('button', { name: /Semua/ }).click();
  const monthOrder = async () => (await A.locator('.card.month h3').allTextContents()).map((t) => t.trim());
  const naik = await monthOrder();
  await A.getByRole('radio', { name: /Des → Jan/ }).click();
  const turun = await monthOrder();
  const dates = await A.locator('[data-testid=event-row] .ev-date').allTextContents();
  assert(naik[0].startsWith('Januari') && turun[0].startsWith('Desember') && turun.join() === [...naik].reverse().join(), `tanggal: Jan → Des (${naik[0]} di atas) ↔ Des → Jan (${turun[0]} di atas, ${dates[0].trim()} pertama)`);
  await A.getByRole('radio', { name: /Jan → Des/ }).click();
  const agu = A.getByTestId('event-row').filter({ hasText: 'Puncak awal Agustus' });
  await agu.getByTestId('jadikan-rutin').click();
  assert((await A.getByTestId('event-nama').inputValue()) === 'National Girlfriend Day (1 Agu)' && await A.getByTestId('event-rutin').isChecked(), 'lonjakan 1 Agustus diusulkan menjadi event rutin "National Girlfriend Day (1 Agu)"');
  await A.getByTestId('simpan-event').click();
  await A.getByTestId('event-row').filter({ hasText: 'National Girlfriend Day' }).locator('.rutin').waitFor();
  const okt = A.getByTestId('event-row').filter({ hasText: 'Lonjakan awal Oktober' });
  await okt.getByTestId('jadikan-rutin').click();
  assert((await A.getByTestId('event-nama').inputValue()) === 'National Boyfriend Day (3 Okt)', 'lonjakan 1–3 Oktober diusulkan menjadi "National Boyfriend Day (3 Okt)"');
  await A.getByTestId('simpan-event').click();
  await A.getByRole('radio', { name: '2027' }).click();
  await A.getByTestId('event-row').filter({ hasText: 'National Girlfriend Day' }).waitFor();
  assert(/Sab, 31 Jul – Sen, 2 Agu/.test(await A.getByTestId('event-row').filter({ hasText: 'National Girlfriend Day' }).textContent()), 'event rutin muncul otomatis di 2027 (31 Jul–2 Agu 2027)');
  await A.getByRole('radio', { name: '2026' }).click();
  await A.screenshot({ path: path.join(SHOTS, '14-kalender.png'), fullPage: true });
  await A.goto(BASE + '/#/laporan');
  assert(await A.locator('nav.side a[href="#/belanja"]').count() === 0, 'menu Belanja bahan tidak lagi di navigasi');
  await A.getByRole('radio', { name: 'Perhitungan HPP' }).click();
  await A.getByRole('radio', { name: 'Belanja bahan' }).click();
  await A.getByTestId('belanja').getByRole('radio', { name: 'Semua' }).click();
  await A.getByTestId('unggah').click();
  await A.getByTestId('berkas-belanja').setInputFiles(path.join(ROOT, 'app/test/fixtures/belanja.xlsx'));
  await A.getByTestId('baris-siap').filter({ hasText: '4' }).waitFor();
  await A.getByTestId('impor-belanja').click();
  await A.getByTestId('total-belanja').filter({ hasText: 'Rp 438.000' }).waitFor();
  assert(true, 'unggah Excel belanja: 4 baris, 200.000 + 70.000 + 18.000 + 150.000 = Rp 438.000');
  await A.getByTestId('belanja-baru').click();
  await A.getByTestId('bahan').fill('Plastik mika');
  await A.getByLabel('Jumlah', { exact: true }).fill('2');
  await A.getByLabel('Harga satuan').fill('6000');
  await A.getByTestId('simpan-belanja').click();
  await A.getByTestId('total-belanja').filter({ hasText: 'Rp 450.000' }).waitFor();
  assert(true, 'belanja manual 2 × 6.000 = 12.000 → total Rp 450.000');
  await A.screenshot({ path: path.join(SHOTS, '15-belanja.png'), fullPage: true });
  await A.getByRole('radio', { name: 'Laba rugi' }).click();
  await A.getByRole('radio', { name: 'Pilih' }).click();
  await A.locator('input[type=date]').first().fill('2026-11-14');
  await A.locator('input[type=date]').nth(1).fill('2026-11-15');
  await A.getByTestId('hpp-belanja').filter({ hasText: 'Rp 438.000' }).waitFor();
  assert(true, 'laba rugi: belanja bahan 14–15 Nov Rp 438.000 masuk HPP (dasar gabungan)');
  // gaji & biaya: dialokasikan ke laba rugi (Okt 2026 = satu bulan penuh)
  await A.locator('input[type=date]').first().fill('2026-10-01');
  await A.locator('input[type=date]').nth(1).fill('2026-10-31');
  await A.getByTestId('beban-gaji').filter({ hasText: 'Rp 8.700.000' }).waitFor({ timeout: 10000 });
  assert((await A.getByTestId('beban-thr').textContent()).includes('Rp 725.000'), 'laba rugi Okt 2026: gaji 7 pegawai Rp 8.700.000, THR 8.700.000 ÷ 12 = Rp 725.000');
  await A.getByRole('radio', { name: 'Perhitungan HPP' }).click();
  await A.getByRole('radio', { name: 'Gaji & biaya' }).click();
  await A.getByTestId('pegawai-row').first().waitFor();
  assert((await A.getByTestId('pegawai-row').count()) === 7 && (await A.getByTestId('jumlah-gaji').textContent()).includes('Rp 8.700.000'), 'Perhitungan HPP › Gaji & biaya: 7 pegawai, jumlah Rp 8.700.000');
  await A.getByLabel('Nilai Listrik').fill('500000');
  await A.getByTestId('simpan-biaya').click();
  await A.getByText('Semua tersimpan').waitFor();
  await A.screenshot({ path: path.join(SHOTS, '19-gaji-biaya.png'), fullPage: true });
  await A.getByRole('radio', { name: 'Ringkasan HPP' }).click();
  await A.getByTestId('biaya-tetap').filter({ hasText: 'Rp 9.925.000' }).waitFor();
  await A.screenshot({ path: path.join(SHOTS, '20-ringkasan-hpp.png'), fullPage: true });
  await A.getByRole('radio', { name: 'Laba rugi' }).click();
  await A.getByTestId('beban-ops').filter({ hasText: 'Rp 500.000' }).waitFor();
  assert(true, 'listrik Rp 500.000/bulan masuk beban operasional; biaya tetap 8.700.000 + 725.000 + 500.000 = Rp 9.925.000');
  // v1.20: bonus menurut masa kerja, semua komponen dapat diubah
  await A.getByRole('radio', { name: 'Perhitungan HPP' }).click();
  await A.getByRole('radio', { name: 'Gaji & biaya' }).click();
  await A.getByTestId('pegawai-row').first().waitFor();
  const enamBulan = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 6); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; })();
  const tigaMinggu = new Date(Date.now() - 21 * 86400e3).toISOString().slice(0, 10);
  await A.getByLabel('Budget bonus per orang').fill('2000000');
  await A.getByLabel('Mulai kerja Fira').fill(enamBulan);
  await A.getByLabel('Mulai kerja Mirna').fill(tigaMinggu);
  const bonusV = (n) => A.getByLabel(`Bonus didapat ${n}`).inputValue();
  assert((await bonusV('Tiara')) === '2.000.000' && (await bonusV('Fira')) === '1.000.000' && !(await bonusV('Mirna')),
    'v1.20: budget 2.000.000 → Tiara (> 1 tahun) 2.000.000, Fira (6 bulan) 1.000.000, Mirna (3 minggu) kosong');
  await A.getByLabel('Bonus didapat Mirna').fill('250000');
  await A.getByLabel('Budget bonus Putri', { exact: true }).fill('3000000');
  assert((await bonusV('Putri')) === '3.000.000' && (await A.getByTestId('jumlah-bonus').textContent()).includes('Rp 12.250.000'),
    'v1.20: manual Mirna 250.000 & budget khusus Putri 3.000.000 → 4 × 2.000.000 + 1.000.000 + 250.000 + 3.000.000 = 12.250.000');
  await A.screenshot({ path: path.join(SHOTS, '38-bonus.png'), fullPage: true });
  await A.getByTestId('simpan-biaya').click();
  await A.getByText('Semua tersimpan').waitFor();
  await A.reload();
  await A.getByRole('radio', { name: 'Perhitungan HPP' }).click();
  await A.getByRole('radio', { name: 'Gaji & biaya' }).click();
  assert((await bonusV('Mirna')) === '250.000', 'v1.20: bonus manual tersimpan');
  await A.getByLabel('Kembalikan bonus otomatis Mirna').click();
  await A.getByLabel('Kembalikan bonus otomatis Mirna').waitFor({ state: 'detached' });
  await A.waitForTimeout(200);
  assert(!(await bonusV('Mirna')) && (await A.getByLabel('Budget bonus per orang').inputValue()) === '2.000.000', 'v1.20: aturan & nilai bonus tersimpan; bonus manual bisa dikembalikan ke otomatis');
  // ---------- lupa kata sandi lewat email (SMTP palsu di localhost) ----------
  const net = await import('node:net');
  const mails = [];
  const smtp = net.createServer((sock) => {
    let data = false, buf = '', msg = '', auth = -1;
    const w = (x) => sock.write(x + '\r\n');
    w('220 fake');
    sock.on('data', (d) => {
      buf += d.toString(); let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === '.') { data = false; mails.push(msg); w('250 ok'); } else msg += line + '\n'; continue; }
        if (/^EHLO/.test(line)) sock.write('250-fake\r\n250 AUTH LOGIN\r\n');
        else if (line === 'AUTH LOGIN') { auth = 0; w('334 u'); }
        else if (auth >= 0 && auth < 2) { auth++; w(auth === 1 ? '334 p' : '235 ok'); }
        else if (/^MAIL|^RCPT/.test(line)) w('250 ok');
        else if (line === 'DATA') { data = true; msg = ''; w('354 go'); }
        else if (line === 'QUIT') { w('221 bye'); sock.end(); }
        else w('500 ?');
      }
    });
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const ownerToken = await A.evaluate(async () => {
    const req = indexedDB.open('kasir-buket');
    const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    return await new Promise((r) => { const q = db.transaction('meta').objectStore('meta').get('token'); q.onsuccess = () => r(q.result.v); });
  });
  const call = (m, p, body) => fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` }, body: body && JSON.stringify(body) }).then((r) => r.json());
  await call('POST', '/api/email-config', { host: '127.0.0.1', port: smtp.address().port, user: 'shop@example.invalid', pass: secret.smtp, fromName: 'Toko Uji', from: 'shop@example.invalid' });
  const me = (await call('GET', '/api/users')).users.find((u) => u.username === 'vano');
  await call('PATCH', `/api/users/${me.id}`, { email: 'owner@example.invalid' });
  const ctxC = await browser.newContext({ ...devices['Pixel 7'] });
  const C = await ctxC.newPage();
  await C.goto(BASE);
  await C.getByTestId('lupa-sandi').click();
  await C.getByLabel('Username atau email').fill('vano');
  await C.getByRole('button', { name: 'Kirim kode' }).click();
  await C.getByLabel('Kode 6 digit').waitFor();
  const body = Buffer.from(mails.at(-1).split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString();
  const code = body.match(/\b(\d{6})\b/)[1];
  await C.getByLabel('Kode 6 digit').fill(code);
  await C.getByLabel('Kata sandi baru (min. 6)').fill(secret.afterReset);
  await C.getByLabel('Ulangi kata sandi baru').fill(secret.afterReset);
  await C.getByRole('button', { name: 'Ganti kata sandi' }).click();
  await C.getByLabel('Kata sandi', { exact: true }).fill(secret.afterReset);
  await C.getByRole('button', { name: 'Masuk' }).click();
  await C.getByTestId('sync-badge').waitFor({ timeout: 10000 });
  await C.screenshot({ path: path.join(SHOTS, '6-login-setelah-reset.png') });
  await C.getByTestId('user-menu').click();
  await C.getByRole('menuitem', { name: 'Keluar' }).click();
  await C.getByRole('button', { name: 'Masuk' }).waitFor();
  assert(true, 'keluar akun lewat menu nama di kanan atas');
  assert(true, `lupa kata sandi: kode uji dikirim via email, sandi diganti, login dengan sandi baru berhasil`);

  // ---------- pembatalan pesanan lunas lewat persetujuan owner ----------
  const ctxD = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const D = await ctxD.newPage();
  await D.goto(BASE);
  await D.getByLabel('Username').fill('tiara');
  await D.getByLabel('Kata sandi').fill(secret.admin);
  await D.getByRole('button', { name: 'Masuk' }).click();
  await D.getByTestId('sync-badge').filter({ hasText: 'Tersinkron' }).waitFor({ timeout: 15000 });
  await D.getByTestId('shift-gate').waitFor();
  assert(await D.getByTestId('gate-buka-shift').isVisible(), 'Admin tanpa shift: halaman Kasir terkunci sampai shift dibuka');
  await D.screenshot({ path: path.join(SHOTS, '17-gerbang-shift.png') });
  // Admin membuka shift, lalu melayani pelanggan bukan member (nomor HP belum tersimpan)
  await D.getByLabel('Kas awal').fill('100000');
  await D.getByTestId('gate-buka-shift').click();
  if (!(await D.getByTestId('btn-item-custom').isVisible())) await D.locator('#cashier-cart-open').click();
  await D.getByTestId('btn-item-custom').click();
  const dItem = D.locator('.modal').filter({ hasText: 'Item custom' });
  await dItem.getByText('Catatan item').waitFor();
  assert((await dItem.getByText(/Potongan item|HPP/).count()) === 0 && (await dItem.getByText('Harga satuan').count()) === 1, 'v1.20: akun Admin tidak melihat Potongan item dan HPP; harga satuan item custom tetap diisi');
  await dItem.getByRole('button', { name: 'Tutup' }).first().click();
  await dItem.waitFor({ state: 'detached' });
  await D.getByTestId('product-card').filter({ hasText: 'Buket Snack' }).locator('.pcard').click();
  await D.getByTestId('btn-bayar').click();
  await D.getByTestId('engage').waitFor();
  await D.getByTestId('review-budget').filter({ hasText: /1 transaksi/ }).waitFor({ timeout: 15000 }).catch(() => {}); // angka pemakaian dihitung async
  const rbD = await D.getByTestId('review-budget').textContent();
  assert(/Rp\s?10\.000/.test(rbD) && /1 transaksi/.test(rbD), `budget tersinkron antarperangkat: perangkat Admin melihat sisa Rp 10.000 (${rbD.replace(/\s+/g, ' ').trim()})`);
  await D.getByRole('button', { name: 'Lewati' }).click();
  await D.getByLabel('Nomor HP', { exact: true }).fill(spaced(phone.customer));
  assert(await D.getByTestId('cust-found').count() === 0 && /Nomor baru/.test(await D.locator('.field', { has: D.getByLabel('Nomor HP', { exact: true }) }).textContent()), 'nomor HP belum tersimpan: transaksi tetap bisa dilanjutkan');
  assert(/tidak mendapat poin/.test(await D.getByTestId('non-member').textContent()), 'bukan member: tidak dapat poin');
  await D.getByRole('button', { name: 'Uang pas' }).click();
  assert(await D.getByTestId('btn-simpan').isEnabled(), 'Nomor baru dapat melanjutkan pembayaran tanpa mendaftar');
  await D.getByTestId('btn-simpan').click();
  const noNm = await D.getByTestId('order-no').textContent();
  assert(/tidak dicetak \(Ready/.test(await D.getByTestId('print-produksi').textContent()), 'transaksi Ready: hanya struk pelanggan, tiket produksi tidak dicetak');
  await D.getByTestId('btn-baru').click();
  const nm = await D.evaluate(async (no) => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const all = await new Promise((r) => { const q = dbx.transaction('orders').objectStore('orders').getAll(); q.onsuccess = () => r(q.result); });
    const o = all.find((x) => x.no === no);
    return { earned: o.points_earned, phone: o.customer_phone, st: o.production_status, florist: o.florist };
  }, noNm);
  assert(nm.earned === 0 && nm.phone === phone.customer, `pelanggan bukan member bertransaksi (${noNm}): poin 0, HP pelanggan uji tercatat`);
  assert(nm.st === 'selesai' && !nm.florist, `transaksi Ready lunas (${noNm}): langsung Selesai, tanpa perangkai, tidak masuk antrean produksi`);
  await D.goto(BASE + '/#/produksi');
  await D.getByTestId('florist-filter').waitFor();
  assert((await D.getByTestId('beban').count()) === 0, 'v1.29: akun kasir tidak melihat rekap beban perangkai');
  const cardD = D.locator('[data-testid=prod-card]', { hasText: no2.split('-').pop() });
  await cardD.getByTestId('act-antri').waitFor({ timeout: 15000 });
  assert(await cardD.getByTestId('act-antri').isDisabled(), 'akun kasir (Admin): tombol "Mulai rangkai" abu-abu');
  await D.screenshot({ path: path.join(SHOTS, '22-kasir-antri-abu.png') });
  await cardD.locator('.bc-top').click();
  const chipsD = D.getByTestId('status-chips');
  assert(await chipsD.getByRole('button', { name: 'Dirangkai' }).isDisabled() && await chipsD.getByRole('button', { name: 'Siap' }).isDisabled(), 'akun kasir: status Dirangkai/Siap di detail juga terkunci');
  assert((await D.getByTestId('btn-batal').count()) === 0, `Admin tidak bisa langsung membatalkan pesanan lunas ${no2}`);
  await D.getByTestId('btn-ajukan-batal').click();
  await D.getByTestId('alasan-batal').fill('Pelanggan salah pilih produk');
  await D.getByTestId('kirim-batal').click();
  await D.getByTestId('cancel-pending').waitFor();
  assert(true, 'Admin mengajukan pembatalan beserta alasan');
  await A.goto(BASE + '/#/produksi');
  await A.getByTestId('cancel-requests').getByText('Pelanggan salah pilih produk').waitFor({ timeout: 15000 });
  await A.screenshot({ path: path.join(SHOTS, '16-persetujuan-batal.png') });
  await A.getByTestId('cancel-requests').getByTestId('setujui-batal').click();
  await D.getByTestId('cancel-pending').waitFor({ state: 'detached', timeout: 15000 });
  await D.getByText(/Dibatalkan: Pelanggan salah pilih produk \(diajukan Tiara, disetujui Vano\)/).waitFor({ timeout: 15000 });
  assert(true, 'owner menyetujui → pesanan batal, alasan & nama penyetuju tercatat, tampil di perangkat Admin');

  // ---------- reset sandi mandiri Admin (email pribadi + No HP + tanggal lahir) ----------
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Staff' }).click();
  await A.getByRole('button', { name: 'Data pribadi Tiara' }).click();
  const dlg = A.getByRole('dialog', { name: 'Data pribadi Tiara' });
  await dlg.getByLabel('Email pribadi').fill('staff@example.invalid');
  await dlg.getByLabel('No HP').fill(spaced(phone.staff));
  await dlg.getByLabel('Tanggal lahir').fill(birthday);
  await dlg.getByTestId('simpan-data-pribadi').click();
  await A.getByTestId('user-row').filter({ hasText: '@tiara' }).filter({ hasText: 'HP ' + phone.staff }).waitFor();
  assert(true, 'owner mencatat email pribadi, No HP (dinormalkan), dan tanggal lahir Tiara');
  await A.goto(BASE + '/#/produksi');
  await D.goto(BASE + '/#/pengaturan');
  await D.getByRole('radio', { name: 'Reset Password' }).click();
  const rs = D.getByTestId('reset-mandiri');
  await rs.getByLabel('Email pribadi').fill('staff@example.invalid');
  await rs.getByLabel('No HP').fill('+62 ' + phone.staff.slice(1));
  await rs.getByLabel('Tanggal lahir').fill(wrongBirthday);
  const nMail = mails.length;
  await rs.getByTestId('kirim-reset-mandiri').click();
  await D.getByText(/Data tidak cocok/).waitFor();
  assert(mails.length === nMail, 'tanggal lahir salah: ditolak, tidak ada email terkirim');
  await rs.getByLabel('Tanggal lahir').fill(birthday);
  await rs.getByTestId('kirim-reset-mandiri').click();
  await D.getByTestId('reset-terkirim').waitFor();
  const mailT = mails.at(-1);
  const pwT = Buffer.from(mailT.split('\n\n').slice(1).join('').replace(/\s/g, ''), 'base64').toString().match(/\n {4}([A-Za-z0-9]{10})\n/)[1];
  assert(mails.length === nMail + 1 && mailT.includes('To: <staff@example.invalid>'), `data cocok: sandi baru 10 karakter dikirim ke email pribadi Tiara (${(await D.getByTestId('reset-terkirim').textContent()).trim()})`);
  await D.getByTestId('reset-mandiri').screenshot({ path: path.join(SHOTS, '26-reset-mandiri.png') });

  // ---------- keluar saat shift terbuka: pengingat, lalu tutup shift dengan konfirmasi ----------
  await D.getByTestId('user-menu').click();
  await D.getByRole('menuitem', { name: 'Keluar' }).click();
  await D.getByTestId('pengingat-shift').waitFor();
  assert(await D.getByTestId('keluar-tanpa-tutup').isVisible(), 'Admin keluar saat shift masih terbuka: muncul pengingat, pilihan "Tutup shift dulu" atau "Tetap keluar"');
  await D.screenshot({ path: path.join(SHOTS, '27-pengingat-shift.png') });
  await D.getByTestId('ke-tutup-shift').click();
  await D.getByTestId('btn-tutup-shift').waitFor();
  await D.waitForTimeout(500); // kas seharusnya dihitung dari beberapa kueri; baca setelah tenang
  const expD = (await D.getByTestId('expected').textContent()).replace(/\D/g, '');
  await D.getByLabel('Kas aktual').fill(expD);
  await D.getByTestId('btn-tutup-shift').click();
  await D.getByTestId('ringkasan-tutup-shift').waitFor();
  await D.getByRole('button', { name: 'Batal' }).click();
  assert(await D.getByTestId('shift-aktif').isVisible(), 'tombol Tutup shift tidak langsung menutup: konfirmasi dibatalkan, shift tetap aktif');
  await D.getByTestId('btn-tutup-shift').click();
  assert(/Selisih\s*Rp\s?0/.test(await D.getByTestId('ringkasan-tutup-shift').textContent()), 'konfirmasi menampilkan kas seharusnya, kas aktual, selisih Rp 0');
  await D.screenshot({ path: path.join(SHOTS, '28-konfirmasi-tutup-shift.png') });
  await D.getByTestId('konfirmasi-tutup-shift').click();
  await D.getByTestId('btn-buka-shift').waitFor();
  assert(true, 'shift ditutup setelah konfirmasi');
  await D.getByTestId('user-menu').click();
  await D.getByRole('menuitem', { name: 'Keluar' }).click();
  await D.getByRole('button', { name: 'Masuk' }).waitFor();
  await D.getByLabel('Username').fill('tiara');
  await D.getByLabel('Kata sandi').fill(pwT);
  await D.getByRole('button', { name: 'Masuk' }).click();
  await D.getByTestId('sync-badge').waitFor({ timeout: 10000 });
  assert(true, 'tanpa shift terbuka, keluar langsung; masuk lagi dengan sandi baru dari email berhasil');
  await ctxD.close();

  // ---------- notifikasi perangkai + undangan Google Calendar ----------
  // pesanan 1 sudah selesai (v1.28.2); owner mengembalikannya ke Antri supaya undangan & pembatalannya bisa diuji
  const id1 = (await call('GET', '/api/sync/pull?since=0&limit=5000')).changes.find((r) => r.c === 'orders' && r.data.no === no1).id;
  await call('POST', '/api/sync/push', { changes: [{ c: 'orders', id: id1, patch: { production_status: 'antri' } }] });
  await A.goto(BASE + '/#/pengaturan');
  assert((await A.getByRole('radio', { name: 'Perangkai', exact: true }).count()) === 0, 'v1.29: tab Perangkai dilebur ke tab Staff');
  await A.getByRole('radio', { name: 'Staff' }).click();
  await A.getByTestId('email-perangkai').filter({ hasText: 'Nazra' }).getByRole('button', { name: /Isi email|Ubah/ }).click();
  await A.getByRole('dialog', { name: 'Data pribadi Nazra' }).getByLabel('Email pribadi').fill('florist@example.invalid');
  await A.getByTestId('simpan-data-pribadi').click();
  await A.getByTestId('email-perangkai').filter({ hasText: 'florist@example.invalid' }).waitFor();
  const mailTo = (to, method) => mails.some((m) => m.includes(`To: <${to}>`) && m.includes(`method=${method}`));
  for (let i = 0; i < 40 && !mailTo('florist@example.invalid', 'REQUEST'); i++) await A.waitForTimeout(250);
  assert(mailTo('florist@example.invalid', 'REQUEST'), `v1.29: email akun Nazra diisi di tab Staff → undangan kalender pesanan ${no1} terkirim otomatis`);
  const inv = mails.find((m) => m.includes('To: <florist@example.invalid>') && m.includes('method=REQUEST'));
  const icsB64 = inv.split('method=REQUEST')[1].split('\n\n')[1].split('--')[0].replace(/\s/g, '');
  const icsTxt = Buffer.from(icsB64, 'base64').toString();
  assert(/BEGIN:VEVENT/.test(icsTxt) && /SUMMARY:Rangkai #KK001/.test(icsTxt) && !/Rp/.test(icsTxt), 'isi undangan: VEVENT "Rangkai #KK001", tanpa harga');
  await A.getByTestId('notif-riwayat').click();
  await A.getByTestId('notif-row').filter({ hasText: 'Terkirim' }).first().waitFor({ timeout: 15000 });
  await A.screenshot({ path: path.join(SHOTS, '13-perangkai-notifikasi.png'), fullPage: true });
  await A.goto(BASE + '/#/produksi');
  await cardA(no1).locator('.bc-top').click();
  await A.getByTestId('btn-batal').click();
  await A.getByRole('button', { name: 'Pelanggan membatalkan' }).click();
  await A.getByTestId('kirim-batal').click();
  for (let i = 0; i < 40 && !mailTo('florist@example.invalid', 'CANCEL'); i++) await A.waitForTimeout(250);
  assert(mailTo('florist@example.invalid', 'CANCEL'), 'pesanan dibatalkan → undangan dibatalkan (METHOD:CANCEL), acara hilang dari kalender perangkai');
  await A.keyboard.press('Escape');

  // ---------- kalender event toko → Google Calendar owner + email tambahan ----------
  await A.goto(BASE + '/#/kalender');
  await A.getByTestId('gcal-buka').click();
  await A.getByTestId('gcal').waitFor();
  await A.getByTestId('gcal-aktif').check();
  await A.getByTestId('gcal-email').first().fill('calendar@example.invalid');
  await A.screenshot({ path: path.join(SHOTS, '23-google-calendar.png') });
  await A.getByTestId('gcal-simpan').click();
  for (let i = 0; i < 80 && !mailTo('calendar@example.invalid', 'REQUEST'); i++) await A.waitForTimeout(250);
  const evMails = mails.filter((m) => m.includes('To: <calendar@example.invalid>') && m.includes('method=REQUEST'));
  assert(evMails.length > 0 && evMails.every((m) => m.includes('filename="kalender-toko.ics"')), `kalender event dikirim ke email tambahan sebagai acara Google Calendar (${evMails.length} event)`);
  const icsOf = (m) => Buffer.from(m.split('method=REQUEST')[1].split('\n\n')[1].split('--')[0].replace(/\s/g, ''), 'base64').toString();
  for (let i = 0; i < 40 && !evMails.some((m) => /RRULE:FREQ=YEARLY/.test(icsOf(m))); i++) { await A.waitForTimeout(250); evMails.splice(0, evMails.length, ...mails.filter((m) => m.includes('To: <calendar@example.invalid>') && m.includes('method=REQUEST'))); }
  const evIcs = icsOf(evMails[0]);
  assert(/DTSTART;VALUE=DATE:\d{8}/.test(evIcs) && /TRIGGER:-P6DT16H/.test(evIcs) && /TRIGGER:-P2DT16H/.test(evIcs), 'acara sepanjang hari dengan alarm H-7 dan H-3 pukul 08.00');
  assert(evMails.some((m) => /RRULE:FREQ=YEARLY/.test(icsOf(m)) && /National Girlfriend Day/.test(icsOf(m))), 'event rutin (National Girlfriend Day) memakai RRULE tahunan');
  await A.getByTestId('gcal-buka').filter({ hasText: 'aktif' }).waitFor();
  assert(true, 'tombol Google Calendar menampilkan status aktif');

  // ---------- v1.12: daftar harga varian dari Excel, pemilih varian, uang dari toko, sewa akrilik, halaman pelanggan ----------
  await A.goto(BASE + '/#/produk');
  await A.getByTestId('product-manage').click();
  await A.getByTestId('btn-impor-harga').click();
  await A.getByTestId('file-harga').setInputFiles(path.join(ROOT, 'app/test/fixtures/varian-buket.xlsx'));
  await A.getByTestId('ringkasan-impor').filter({ hasText: '69 SKU' }).waitFor();
  assert((await A.getByTestId('impor-baris').count()) === 69, 'impor Excel daftar harga: 69 SKU dalam 12 grup, pratinjau per baris');
  await A.getByTestId('impor-harga').screenshot({ path: path.join(SHOTS, '28-impor-daftar-harga.png') });
  await A.getByTestId('terbitkan-harga').click();
  const family = A.getByTestId('family').filter({hasText:'Round Bouquet · Cello'});
  await family.waitFor();
  assert(await A.getByTestId('family').count() === 12, '69 varian dikelompokkan menjadi 12 keluarga');
  await family.click();
  await A.getByTestId('add-size').click();
  await A.getByTestId('pf-jumlah').fill('20');
  await A.getByLabel('Harga dasar',{exact:true}).fill('200000');
  assert(await A.getByTestId('btn-simpan-produk').isDisabled(),'Ukuran ganda ditolak');
  await A.keyboard.press('Escape');
  await A.screenshot({path:path.join(SHOTS,'produk-grup.png')});
  // v1.23: tambah varian baru pada jenis yang sudah ada, lalu ukuran berikutnya
  await A.getByTestId('family').filter({hasText:'Hand Bouquet · Cello'}).click();
  await A.getByTestId('add-variant').click();
  const vf = A.getByRole('dialog', {name:'Tambah varian'});
  assert(await vf.getByTestId('btn-simpan-produk').isDisabled() && await vf.getByTestId('pf-jenis').count() === 0, 'v1.23: Tambah varian: jenis & bahan sudah terisi, nama varian wajib diisi');
  await vf.getByTestId('pf-varian-0').fill('Jasa Rangkai');
  await vf.getByLabel('Harga dasar',{exact:true}).fill('70000');
  await vf.getByTestId('pf-jumlah').fill('10');
  await A.screenshot({path:path.join(SHOTS,'tambah-varian.png')});
  await vf.getByTestId('btn-simpan-produk').click();
  await vf.waitFor({state:'detached'});
  await A.locator('.family.expanded .chips button.on').filter({hasText:'Jasa Rangkai'}).waitFor();
  await A.getByTestId('add-size').click();
  await A.getByTestId('pf-jumlah').fill('20');
  await A.getByLabel('Harga dasar',{exact:true}).fill('90000');
  await A.getByTestId('btn-simpan-produk').click();
  await A.locator('.family.expanded .family-item').filter({hasText:'20 kuntum'}).filter({hasText:'90.000'}).waitFor();
  assert((await A.locator('.family.expanded .family-item').count()) === 2, 'v1.23: varian Jasa Rangkai 10 & 20 kuntum tampil di Hand Bouquet · Cello dan langsung terbuka');
  // v1.24.2: tab latar tidak menyentuh basis data lokal; saat terlihat lagi menyusul dan tetap ikut berubah
  const lihat = (t, v) => t.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  const tab2 = await ctxA.newPage();
  await tab2.goto(BASE + '/#/pelanggan');
  await tab2.getByTestId('sync-badge').filter({hasText:'Tersinkron'}).waitFor({timeout:10000});
  await lihat(tab2, 'hidden');
  const ganti = (nama) => A.evaluate(async (nama) => { const d = await new Promise((r) => { const q = indexedDB.open('kasir-buket'); q.onsuccess = () => r(q.result); }); const m = (k) => new Promise((r) => { const q = d.transaction('meta').objectStore('meta').get(k); q.onsuccess = () => r(q.result?.v); }); const t = await m('token'); d.close(); await fetch('/api/sync/push', { method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer '+t}, body: JSON.stringify({changes:[{c:'customers', id:'c-tabuji', patch:{name:nama, phone:''}}]}) }); }, nama);
  await ganti('Pelanggan Tab Satu');
  await tab2.waitForTimeout(1500);
  assert(await tab2.getByText('Pelanggan Tab Satu').count() === 0, 'v1.24.2: tab tersembunyi tidak membaca data');
  await lihat(tab2, 'visible');
  await tab2.getByText('Pelanggan Tab Satu').first().waitFor({timeout:8000});
  await ganti('Pelanggan Tab Dua');
  await tab2.getByText('Pelanggan Tab Dua').first().waitFor({timeout:8000});
  assert(true, 'v1.24.2: tab yang terlihat lagi menyusul dan tetap ikut berubah');
  await tab2.close();
  // v1.24.1: varian yang dihapus lalu ditambahkan lagi dengan isi sama (ID sama) harus tampil kembali
  const jr20 = A.locator('.family.expanded .family-item').filter({hasText:'20 kuntum'});
  await jr20.click();
  A.once('dialog', (d) => d.accept());
  await A.getByRole('dialog', {name:'Ubah produk'}).getByRole('button', {name:'Hapus', exact:true}).click();
  await jr20.waitFor({state:'detached'});
  await A.getByTestId('add-size').click();
  await A.getByTestId('pf-jumlah').fill('20');
  await A.getByLabel('Harga dasar',{exact:true}).fill('95000');
  await A.getByTestId('btn-simpan-produk').click();
  await jr20.filter({hasText:'95.000'}).waitFor({timeout:8000}).catch(() => {});
  assert(await jr20.filter({hasText:'95.000'}).count() === 1, 'v1.24.1: varian yang pernah dihapus tampil lagi setelah ditambahkan ulang');
  // v1.30: tampilan Hierarki: ubah di baris, pindah, tambah, ganti nama, hapus; semuanya sampai ke server dan bisa diurungkan
  const katalogServer = async () => new Map((await call('GET', '/api/sync/pull?since=0&limit=2000&c=products')).changes.filter((x) => x.c === 'products' && !x.data.deleted).map((x) => [x.id, x.data]));
  const beres = () => A.getByTestId('sync-badge').filter({ hasText: 'Tersinkron' }).waitFor({ timeout: 10000 });
  const cabang = (...t) => A.getByTestId('ph-cabang').filter({ hasText: new RegExp('^' + t[0]) }).nth(t[1] || 0);
  const menuPohon = async (n, tombol) => { await n.getByTestId('ph-menu').click(); await A.getByRole('dialog').getByRole('button', { name: tombol, exact: true }).click(); };
  await beres();
  const awalPohon = await katalogServer(), aktifAwal = [...awalPohon.values()].filter((x) => x.active !== false && !x.valid_until).length;
  await A.getByRole('radio', { name: 'Hierarki' }).click();
  await A.getByRole('button', { name: 'Buka semua' }).click();
  assert(await A.getByTestId('ph-daun').count() === aktifAwal, `v1.30: Hierarki memuat setiap produk aktif tepat sekali (${aktifAwal})`);
  const mf = A.getByTestId('ph-daun').filter({ has: A.locator('input[aria-label="Harga Round Bouquet Cello Money Flower 10 lembar"]') });
  await mf.getByTestId('ph-harga').fill('85rb');
  await mf.getByTestId('ph-harga').press('Enter');
  assert(await A.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Harga Round Bouquet Cello Money Flower 15 lembar', 'v1.30: Enter menyimpan harga lalu pindah ke ukuran berikutnya');
  const notif = A.locator('.toast.beraksi');
  await notif.filter({ hasText: 'Tersimpan: harga Money Flower 10 lembar 80.000 → 85.000' }).waitFor();
  assert((await notif.boundingBox()).y < 130 && await notif.evaluate((x) => getComputedStyle(x.parentElement).position) === 'fixed', 'v1.31: notifikasi Tersimpan mengambang di atas layar');
  await A.screenshot({ path: path.join(SHOTS, 'hierarki-notif.png') });
  await mf.getByTestId('ph-harga').fill('85000');
  await mf.getByTestId('ph-harga').press('Enter');
  assert(await mf.getByTestId('ph-harga').inputValue() === '85.000' && !(await notif.textContent()).includes('85.000 → 85.000'), 'v1.31: mengetik angka yang sama tidak dianggap perubahan');
  await notif.waitFor({ state: 'detached', timeout: 9000 });
  assert(await A.getByTestId('ph-urung').isVisible(), 'v1.31: notifikasi hilang sendiri, tombol Urungkan tetap ada di kepala tabel');
  await mf.getByTestId('ph-harga').fill('0');
  await mf.getByTestId('ph-harga').press('Escape');
  assert(await mf.getByTestId('ph-harga').inputValue() === '85.000', 'v1.30: Escape membatalkan ketikan');
  await menuPohon(cabang('Cello'), 'Tambah varian');
  const isiTambah = A.getByTestId('ph-tambah');
  await isiTambah.getByLabel('Nama varian').fill('Kriwil > Satin');
  await isiTambah.getByLabel('Jumlah').fill('10');
  await isiTambah.getByLabel('Harga dasar').fill('160000');
  await isiTambah.getByRole('button', { name: 'Simpan' }).click();
  await cabang('Kriwil').waitFor();
  await isiTambah.getByLabel('Jumlah').fill('20'); // langsung menerima ukuran berikutnya
  await isiTambah.getByLabel('Harga dasar').fill('250000');
  await isiTambah.getByLabel('Harga dasar').press('Enter');
  await A.getByLabel('Harga Round Bouquet Cello Kriwil Satin 20 kuntum', { exact: true }).waitFor();
  await isiTambah.getByLabel('Jumlah').press('Escape');
  await menuPohon(cabang('Money Flower'), 'Pindahkan ke…');
  await A.getByTestId('ph-tujuan').filter({ hasText: /^Kriwil$/ }).click();
  await A.screenshot({ path: path.join(SHOTS, 'hierarki-pindah.png') });
  await A.getByTestId('ph-pindah-ok').click();
  await A.getByLabel('Harga Round Bouquet Cello Kriwil Money Flower 10 lembar', { exact: true }).waitFor();
  await beres();
  await A.screenshot({ path: path.join(SHOTS, 'hierarki.png') });
  const tengah = await katalogServer(), pindahan = [...tengah].filter(([, x]) => x.catalog?.varian === 'Kriwil · Money Flower');
  assert(pindahan.length === 9 && pindahan.every(([k, x]) => awalPohon.get(k).catalog.varian === 'Money Flower' && awalPohon.get(k).cost === x.cost && x.catalog.row === awalPohon.get(k).catalog.row) && pindahan.find(([, x]) => x.catalog.jumlah === 10)[1].price === 85000,
    'v1.30: 9 ukuran Money Flower pindah ke Kriwil di server dengan ID, modal, dan urutan yang sama');
  assert(tengah.size === awalPohon.size + 2, 'v1.30: varian baru Kriwil › Satin membawa 2 ukuran');
  await cabang('Money Flower').getByLabel('Ubah nama Money Flower').click();
  await A.getByTestId('ph-ganti-nama').fill('Bunga Uang');
  await A.getByTestId('ph-ganti-nama').press('Enter');
  await A.getByLabel('Harga Round Bouquet Cello Kriwil Bunga Uang 10 lembar', { exact: true }).waitFor();
  A.once('dialog', (d) => d.accept());
  await menuPohon(cabang('Bunga Uang'), 'Hapus');
  await cabang('Bunga Uang').waitFor({ state: 'detached' });
  await menuPohon(cabang('Hand Bouquet'), 'Geser ke atas');
  await notif.filter({ hasText: 'urutan Hand Bouquet' }).getByRole('button', { name: 'Urungkan' }).click(); // lewat notifikasi
  await A.locator('.toast').filter({ hasText: 'Diurungkan: urutan Hand Bouquet' }).waitFor();
  for (let i = 0; i < 20 && await A.getByTestId('ph-urung').count(); i++) { const t = await A.getByTestId('ph-urung').getAttribute('title'); await A.getByTestId('ph-urung').click(); await A.waitForFunction((t) => document.querySelector('[data-testid="ph-urung"]')?.title !== t, t); }
  await beres();
  const polos = (m) => JSON.stringify([...m].map(([k, { updated_at, updated_by, ...x }]) => [k, Object.keys(x).sort().map((y) => [y, x[y] ?? null])]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  assert(polos(await katalogServer()) === polos(awalPohon), 'v1.30: Urungkan bertahap mengembalikan seluruh katalog di server persis seperti semula');
  await A.reload();
  await A.getByTestId('ph').waitFor();
  await A.getByRole('radio', { name: 'Simple' }).click();
  await A.getByTestId('family').first().waitFor();
  assert(await A.getByTestId('family').count() === 12, 'v1.30: pilihan tampilan diingat; tampilan Simple tetap 12 keluarga');
  // v1.19: harga add-on toko diatur di halaman Produk
  await A.getByTestId('product-manage').click();
  await A.getByTestId('btn-harga-addon').click();
  await A.getByTestId('addon-baru').click();
  const af = A.getByRole('dialog', {name:'Tambah add-on'});
  await af.getByTestId('produk-nama').fill('Selip Uang');
  await af.getByLabel('Harga jual',{exact:true}).fill('1000');
  await af.getByTestId('addon-satuan').fill('lembar');
  await A.screenshot({path:path.join(SHOTS,'tambah-addon.png')});
  await af.getByTestId('btn-simpan-produk').click();
  await A.getByTestId('addon-own').filter({hasText:'Selip Uang'}).filter({hasText:'/ lembar'}).waitFor();
  await A.screenshot({path:path.join(SHOTS,'addon-checkout.png')});
  for (const [lbl, v] of [['Kartu ucapan', '3000'], ['Pita (warna)', '5000'], ['Kain tile', '25000']]) await A.getByLabel(`Harga ${lbl}`, { exact: true }).fill(v);
  await A.getByTestId('addon-simpan').click();
  await A.waitForFunction(async () => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const st = await new Promise((r) => { const q = dbx.transaction('settings').objectStore('settings').get('toko'); q.onsuccess = () => r(q.result); });
    return st?.addons?.tile === 25000 && st.addons.kartu === 3000 && st.addons.pita === 5000 && st.addons.plastik === 5000;
  });
  assert(true, 'v1.19: harga add-on disimpan di Produk › Harga add-on (plastik 5.000 bawaan, kartu 3.000, pita 5.000, kain tile 25.000)');
  await A.goto(BASE + '/#/kasir');
  await A.getByTestId('group-card').first().waitFor();
  assert((await A.getByTestId('group-card').count()) === 6 && (await A.getByTestId('product-card').filter({ hasText: 'Buket Mawar Merah' }).count()) === 0, 'Kasir: 6 kartu (v1.25: Hand Bouquet satu kartu; v1.28: Papan Ucapan satu kartu); produk lama diarsipkan (histori tetap)');
  assert((await A.getByTestId('product-card').filter({ hasText: 'Selip Uang' }).count()) === 0, 'v1.23: add-on checkout tidak menjadi kartu di katalog Kasir');
  // v1.19: Round Bouquet Bunga 20 kuntum = 250.000; pemilih varian tanpa add-on (wajib/opsional/plastik pindah ke checkout)
  await A.getByTestId('group-card').filter({ hasText: 'Round Bouquet · Cello' }).click();
  const cfg = A.getByTestId('configurator');
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Bunga/ }).click();
  await cfg.getByTestId('cfg-level-1').getByRole('button', { name: /^20 kuntum/ }).click();
  assert((await cfg.locator('.cfg-step-title').allTextContents()).join('|') === 'Jenis buket|Jumlah kuntum', 'v1.21: pemilih varian berjudul Jenis buket dan Jumlah kuntum, dipisah garis');
  assert((await cfg.getByTestId('cfg-opsional').count()) === 0 && (await cfg.getByTestId('cfg-wajib').count()) === 0 && (await cfg.getByTestId('cfg-harga').textContent()).includes('250.000') && !/Plastik|Edelweiss/.test(await cfg.getByTestId('cfg-rincian').textContent()),
    'v1.19: pemilih varian tanpa tombol add-on wajib/opsional/plastik; Round Bouquet Bunga 20 kuntum = Rp 250.000');
  await A.screenshot({ path: path.join(SHOTS, '29-pemilih-varian.png') });
  await cfg.getByTestId('cfg-tambah').click();
  // v1.19.3: kasus struk 261224-TK3001 (tertagih 225.000 karena Printilan 25.000 tersembunyi)
  await A.getByPlaceholder('Cari buket atau kode').fill('cello bunga thumbelina 14');
  const th14 = A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Bunga Thumbelina 14 kuntum' });
  const kartu14 = await th14.textContent();
  await th14.click();
  assert(await A.getByTestId('cart-side').getByTestId('configurator').count() === 0 && await cfg.isVisible(), 'Pilihan kedua terpisah dari keranjang');
  assert(/200\.000/.test(kartu14) && (await cfg.getByTestId('cfg-harga').textContent()).includes('200.000') && /Rp\s?200\.000/.test(await cfg.getByTestId('cfg-tambah').textContent()),
    'v1.19.3: Hand Bouquet Cello Bunga Thumbelina 14 kuntum: kartu, harga satuan, dan tombol Tambah = Rp 200.000');
  await cfg.getByRole('button', { name: 'Batal' }).click();
  assert((await A.getByTestId('cart-total').innerText()).includes('250.000'), 'Batal tidak mengubah total');
  await A.getByTestId('cart-line').locator('.cs-main').click();
  await cfg.getByRole('button',{name:/Simpan perubahan/}).click();
  assert(await A.getByTestId('cart-line').count()===1,'Sunting tidak menggandakan pesanan');
  // cari langsung: "uang 30" → Hand Bouquet Uang 30 lembar, uang dari toko pecahan 2.000
  await A.getByPlaceholder('Cari buket atau kode').fill('cello uang 30');
  await A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Uang 30 lembar' }).click();
  await cfg.getByTestId('cfg-uang-toko').click();
  await cfg.getByTestId('cfg-pecahan').getByRole('button', { name: '2.000', exact: true }).click();
  assert((await cfg.getByTestId('cfg-harga').textContent()).includes('190.000') && /Jasa\s*115\.000/.test(await cfg.getByTestId('cfg-rincian').textContent()), 'v1.20: uang dari toko: Jasa 115.000 (sudah termasuk bunga) + 30 × 2.000 + 15.000 = Rp 190.000');
  await cfg.getByTestId('cfg-tambah').click();
  await A.getByPlaceholder('Cari buket atau kode').fill('');
  // sewa papan akrilik Biasa ke Almaksum: 55.000 (Excel uji, tanpa tarif kampus) + antar-jemput 30.000
  await A.getByTestId('group-card').filter({ hasText: 'Papan Ucapan' }).click();
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Sewa papan akrilik/ }).click(); // v1.28: beli atau sewa dipilih di awal
  await cfg.getByTestId('cfg-level-2').getByRole('button', { name: /^Biasa/ }).click();
  const tujuanSewa = await cfg.getByTestId('cfg-kampus').locator('option').allTextContents();
  assert(tujuanSewa.length === 6 && tujuanSewa[5] === 'Hinai (sewa 55.000 + antar-jemput 45.000)' && /^Stabat Kota \(sewa 55\.000 \+ antar-jemput 30\.000\)$/.test(tujuanSewa[4]), `v1.28: tujuan sewa: ${tujuanSewa.slice(1).join('; ')}`);
  await cfg.getByTestId('cfg-kampus').selectOption('Stabat Kota');
  assert((await cfg.getByTestId('cfg-harga').textContent()).includes('85.000'), 'v1.28: sewa ke Stabat Kota: 55.000 + antar-jemput 30.000 = Rp 85.000');
  await cfg.getByTestId('cfg-kampus').selectOption('Almaksum');
  assert((await cfg.getByTestId('cfg-harga').textContent()).includes('85.000') && /Sewa 24 jam\s*55\.000\+ Antar \+ jemput Almaksum\s*30\.000/.test(await cfg.getByTestId('cfg-rincian').textContent()), 'v1.20: sewa akrilik Biasa ke Almaksum: 55.000 + antar-jemput 30.000 = Rp 85.000');
  await cfg.getByTestId('cfg-tambah').click();
  assert((await A.getByTestId('cart-total').textContent()).includes('525.000'), 'keranjang 250.000 + 190.000 + 85.000 = Rp 525.000');
  await A.getByTestId('btn-bayar').click();
  await A.waitForTimeout(400);
  if (await A.getByTestId('engage').isVisible().catch(() => false)) await A.getByRole('button', { name: 'Lewati' }).click();
  await A.getByTestId('cust-name').fill('Sinta');
  await A.getByRole('radio', { name: 'Ambil nanti' }).click();
  await A.getByTestId('due').fill(dueStr);
  await A.getByTestId('florists').locator('summary').click();
  await A.getByTestId('florists').getByRole('button', { name: 'Nazra' }).click();
  assert(await A.getByTestId('btn-simpan').isDisabled(), 'sewa akrilik: belum memilih jaminan identitas → simpan nonaktif');
  await A.getByTestId('sewa-identitas').getByRole('button', { name: 'KTP' }).click();
  assert(/Batas kembali/.test(await A.getByTestId('sewa-kembali').textContent()), 'batas kembali sewa = jadwal + 1 × 24 jam');
  // v1.19: add-on toko di checkout
  assert(await A.getByTestId('addon-box').isVisible() && !(await A.getByTestId('addon-plastik').isChecked()) && !(await A.getByTestId('addon-kartu').isChecked()),
    'v1.19: plastik & kartu ucapan tampil tetap di checkout; plastik tidak tercentang (tidak ada buket berharga dasar > 300.000)');
  // v1.28: ucapan papan diisi di pembayaran memakai preset
  await A.getByTestId('greeting-papan').getByTestId('preset-opening').click();
  await A.getByTestId('papan-nama').fill('Toko Sepatu Akira');
  await A.getByTestId('papan-dari').fill('Toko Zayyan Listrik');
  assert(await A.getByTestId('papan-ucapan').inputValue() === 'Selamat dan Sukses' && /Grand Opening/.test(await A.getByTestId('papan-acara').inputValue()), 'v1.28: preset Grand Opening mengisi ucapan dan jenis acara di pembayaran');
  await A.waitForTimeout(400);
  await A.screenshot({ path: path.join(SHOTS, '43-ucapan-pembayaran.png') });
  await A.getByTestId('greeting').locator('summary').click();
  await A.getByTestId('card').fill('Selamat wisuda, Sinta!');
  assert(await A.getByTestId('addon-kartu').isChecked(), 'v1.19: mengisi kolom kartu ucapan → add-on Kartu ucapan tercentang otomatis');
  await A.getByTestId('addon-open').click();
  await A.getByTestId('dekor-tile').click();
  await A.getByTestId('dekor-pita').click();
  await A.getByRole('dialog', {name:'Pilih add-on'}).getByRole('button', {name:'Lainnya'}).click();
  await A.getByTestId('addon-lain').filter({hasText:'Selip Uang'}).click();
  await A.screenshot({path:path.join(SHOTS,'pilih-addon.png')});
  await A.getByRole('dialog', {name:'Pilih add-on'}).getByRole('button', {name:'Selesai'}).click();
  await A.getByTestId('lain-row').getByRole('button', {name:'Tambah Selip Uang'}).click();
  await A.getByTestId('pita-warna').fill('merah');
  await A.getByTestId('addon-plastik').check();
  const totAdd = Number((await A.getByTestId('total').textContent()).replace(/\D/g, ''));
  assert(totAdd === 565000, `v1.23: total = 525.000 + plastik 5.000 + kartu 3.000 + kain tile 25.000 + pita 5.000 + 2 selip uang 2.000 = 565.000 (${totAdd.toLocaleString('id-ID')})`);
  await A.getByRole('button', { name: 'Uang pas' }).click();
  await A.getByTestId('btn-simpan').click();
  const prevV = await A.getByTestId('preview').textContent();
  assert(/Penyediaan pecahan uang/.test(prevV) && /PLASTIK\s+1 x 5\.000/i.test(prevV) && /KARTU UCAPAN\s+1 x 3\.000/i.test(prevV) && /KAIN TILE\s+1 x 25\.000/i.test(prevV) && /PITA MERAH\s+1 x 5\.000/i.test(prevV) && /SELIP UANG\s+2 x 1\.000/i.test(prevV) && /Jasa\s*115\.000/.test(prevV) && !/Harga dasar\s*115\.000/.test(prevV),
    'struk: baris add-on Plastik 5.000, Kartu ucapan 3.000, Kain tile 25.000, Pita merah 5.000; Jasa buket uang 115.000 + 60.000 + 15.000 = 190.000, tanpa komponen tersembunyi');
  const hasTile = () => (window.__KB_PRINTLOG__ || []).find((x) => x.target === 'produksi' && /KAINTILE/i.test(x.lines.join('').replace(/\s/g, '')));
  await B.waitForFunction(hasTile, null, { timeout: 20000 });
  const tik = await B.evaluate((f) => eval(f)().lines.join('').replace(/\s/g, ''), `(${hasTile})`);
  assert(/1XKAINTILE/i.test(tik) && /1XPITAMERAH/i.test(tik) && /1XPLASTIK/i.test(tik) && !/25\.000/.test(tik), 'tiket produksi memuat add-on (1x Kain tile, 1x Pita merah, 1x Plastik) tanpa harga');
  const noV = await A.getByTestId('order-no').textContent();
  await A.getByTestId('btn-baru').click();
  // v1.28.1: harga sewa per tujuan dan per varian diketik langsung di setelan ongkir
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Promo, poin & ongkir' }).click();
  const kota = A.getByTestId('tujuan-row').nth(3);
  const sewaKota = kota.getByLabel(/^Sewa .*Biasa.* Stabat Kota$/);
  assert((await sewaKota.inputValue()) === '55.000' && (await kota.locator('.tujuan-harga input').count()) === 3, 'v1.28.1: tiap tujuan punya harga sewa Biasa, Cutting Sticker, dan antar-jemput');
  await sewaKota.fill('50000');
  await kota.scrollIntoViewIfNeeded();
  await A.screenshot({ path: path.join(SHOTS, '45-tujuan-sewa.png') });
  await A.getByTestId('simpan-promo').click();
  await A.waitForTimeout(500);
  await A.goto(BASE + '/#/kasir');
  await A.getByTestId('group-card').filter({ hasText: 'Papan Ucapan' }).click();
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Sewa papan akrilik/ }).click();
  await cfg.getByTestId('cfg-level-2').getByRole('button', { name: /^Biasa/ }).click();
  await cfg.getByTestId('cfg-kampus').selectOption('Stabat Kota');
  assert((await cfg.getByTestId('cfg-harga').textContent()).includes('80.000') && /50\.000/.test(await cfg.getByTestId('cfg-rincian').textContent()), 'v1.28.1: harga sewa Stabat Kota diubah owner menjadi 50.000 + 30.000 = Rp 80.000');
  await cfg.getByTestId('cfg-level-2').getByRole('button', { name: /^Cutting/ }).click();
  const hargaCs = await cfg.getByTestId('cfg-harga').textContent();
  await cfg.getByTestId('cfg-kampus').selectOption('Almaksum');
  assert((await cfg.getByTestId('cfg-harga').textContent()) === hargaCs, 'v1.28.1: varian lain dan tujuan lain tidak ikut berubah');
  await A.keyboard.press('Escape');
  // v1.28: Print Ucapan dari kartu Produksi, lalu cetak ulang dari akun perangkai
  await A.goto(BASE + '/#/produksi');
  await A.getByTestId('prod-card').filter({ hasText: 'Sinta' }).getByTestId('btn-print-papan').click();
  await A.getByTestId('papan-lembar').first().waitFor();
  assert(await A.getByTestId('papan-nama').inputValue() === 'Toko Sepatu Akira' && (await A.getByTestId('papan-lembar').count()) === 2, 'v1.28: Print papan membuka ucapan pesanan, tersusun otomatis pada 2 lembar A4');
  await A.screenshot({ path: path.join(SHOTS, '42-print-ucapan.png') });
  // v1.32.1: hasil tetap di layar saat isian/daftar digulir, di tablet toko (mendatar & tegak) dan PC
  const layarA = A.viewportSize(), utuh = (sel, dalam) => A.locator(sel).first().evaluate((e, d) => { const r = e.getBoundingClientRect(), k = d ? e.closest(d).getBoundingClientRect() : { top: 0, bottom: innerHeight }; return r.height > 60 && r.top >= k.top && r.bottom <= k.bottom; }, dalam);
  const tetap = [];
  for (const [width, height] of [[1100, 622], [688, 1034], [1366, 650]]) {
    await A.setViewportSize({ width, height });
    await A.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await A.waitForTimeout(250);
    tetap.push(await A.evaluate(() => scrollY) > 100 && await utuh('[data-testid=papan-pratinjau]') && await utuh('[data-testid=papan-lembar]'));
  }
  assert(tetap.every(Boolean), `v1.32.1: pratinjau papan & lembar tetap utuh di layar setelah digulir sampai bawah (1100 × 622, 688 × 1034, 1366 × 650): ${tetap}`);
  await A.setViewportSize(layarA); await A.evaluate(() => scrollTo(0, 0));
  await A.getByTestId('papan-print').click();
  await A.waitForFunction(() => window.__KB_LEMBARLOG__?.length === 1);
  const a4 = await A.evaluate(async () => { const l = window.__KB_LEMBARLOG__[0], i = new Image(); i.src = 'data:image/png;base64,' + l.png[0]; await i.decode(); return { mm: l.mm, n: l.png.length, w: i.width, h: i.height }; });
  assert(a4.mm.w === 210 && a4.mm.h === 297 && a4.n === 2 && a4.w === 827 && a4.h === 1169, `v1.28: tugas cetak = ${a4.n} halaman A4 ${a4.mm.w} × ${a4.mm.h} mm (uji 100 dpi: ${a4.w} × ${a4.h} px)`);
  await B.goto(BASE + '/#/ucapan');
  await B.getByTestId('ucapan-pesanan').filter({ hasText: 'Sinta' }).click();
  await B.getByTestId('papan-lembar').first().waitFor();
  await B.getByTestId('papan-dari').fill('Keluarga Zayyan');
  // v1.33: From satu baris dan huruf per bagian; ikut tersimpan ke pesanan dan terbaca di perangkat lain
  await B.getByRole('radio', { name: 'Satu baris' }).click();
  await B.getByRole('radio', { name: 'Pilih sendiri' }).click();
  await B.getByTestId('huruf-nama').selectOption('playfair');
  assert(/Playfair/i.test(await B.getByTestId('huruf-nama').evaluate((e) => getComputedStyle(e).fontFamily)) === true && await B.getByTestId('huruf-dari').inputValue() === '', 'v1.33: pilihan huruf ditulis dengan hurufnya sendiri; From mengikuti huruf nama');
  await B.getByTestId('papan-simpan').click();
  await B.getByTestId('papan-simpan').waitFor({ state: 'detached' });
  await A.getByTestId('ucapan-pesanan').filter({ hasText: 'Keluarga Zayyan' }).waitFor({ timeout: 15000 });
  await A.getByTestId('ucapan-pesanan').filter({ hasText: 'Keluarga Zayyan' }).click();
  assert(await A.getByRole('radio', { name: 'Satu baris' }).getAttribute('aria-checked') === 'true' && await A.getByTestId('huruf-nama').inputValue() === 'playfair', 'v1.33: letak From & huruf pilihan perangkai terbaca di perangkat kasir');
  // v1.34: ukuran huruf diatur sendiri; ketukan beruntun tidak hilang, lembar mengikuti ukuran
  await A.getByRole('radio', { name: 'Atur sendiri' }).click();
  const angka = async () => Number((await A.getByTestId('ukuran-ucapan').inputValue()).replace(',', '.'));
  await A.getByTestId('sebesar-mungkin').click(); await A.waitForTimeout(900);
  const u0 = await angka(), n0 = await A.getByTestId('papan-lembar').count();
  for (let i = 0; i < 3; i++) await A.getByTestId('kecil-ucapan').click();
  await A.waitForTimeout(900);
  assert(Math.abs(u0 - await angka() - 1.5) < 0.11, `v1.34: ukuran ucapan ${u0} cm, tiga ketukan − beruntun → ${await angka()} cm`);
  await A.getByTestId('ukuran-nama').fill('2'); await A.getByTestId('ukuran-nama').press('Enter'); await A.getByTestId('semua-kecil').click(); await A.getByTestId('semua-kecil').click(); await A.waitForTimeout(900);
  assert(/nama ± 1,6 cm/.test(await A.getByTestId('papan-hasil').innerText()) && await A.getByTestId('papan-lembar').count() <= n0 && await A.getByRole('radio', { name: '3', exact: true }).count() === 0, 'v1.34: ketik 2 cm lalu dua kali Semua −10% = 1,6 cm tercetak; jumlah kertas mengikuti ukuran');
  await A.screenshot({ path: path.join(SHOTS, '47-ukuran-huruf.png') });
  await A.getByRole('radio', { name: 'Otomatis' }).click();
  await A.getByRole('radio', { name: '3', exact: true }).waitFor();
  await A.getByRole('radio', { name: 'Meriah' }).click();
  assert((await A.getByTestId('huruf-bagian').count()) === 0 && await A.getByRole('radio', { name: 'Satu baris' }).getAttribute('aria-checked') === 'true', 'v1.33: kembali ke preset melepas huruf pilihan, letak From tetap');
  assert(!/Rp/.test(await B.locator('.ucapan').textContent()), 'v1.28: perangkai membuka Print Ucapan tanpa harga; perubahan ucapan tersinkron ke kasir');
  // cetakan bebas tanpa pesanan: tersimpan di perangkat untuk dicetak ulang
  await A.getByTestId('ucapan-baru').click();
  await A.getByTestId('preset-duka').click();
  await A.getByTestId('papan-nama').fill('Bapak Suryono');
  await A.getByRole('radio', { name: 'Satu lembar utuh' }).click();
  await A.waitForFunction(() => document.querySelectorAll('[data-testid=papan-lembar]').length === 1);
  await A.getByTestId('papan-print').click();
  await A.getByTestId('ucapan-riwayat').filter({ hasText: 'Bapak Suryono' }).waitFor();
  // v1.28.1: potongan dirapatkan jadi pita, sisanya persegi panjang utuh dan ditawarkan untuk cetakan berikutnya
  await A.getByRole('radio', { name: 'Gunting per baris' }).click();
  await A.getByRole('radio', { name: '15 cm' }).click();
  await A.getByTestId('sisa-utuh').filter({ hasText: /×/ }).waitFor();
  const sisa1 = await A.getByTestId('sisa-utuh').textContent();
  await A.screenshot({ path: path.join(SHOTS, '46-sisa-utuh.png') });
  await A.getByTestId('papan-print').click();
  await A.getByTestId('sisa-saran').getByRole('button').click();
  await A.getByTestId('papan-print').filter({ hasText: 'Print di kertas sisa' }).waitFor();
  await A.waitForTimeout(600);
  const nCetak = await A.evaluate(() => window.__KB_LEMBARLOG__.length);
  await A.getByTestId('papan-print').click();
  await A.waitForFunction((n) => window.__KB_LEMBARLOG__.length > n, nCetak);
  const mmSisa = await A.evaluate(() => window.__KB_LEMBARLOG__[0].mm);
  assert(mmSisa.w * mmSisa.h < 210 * 297 && mmSisa.w * mmSisa.h > 0.5 * 210 * 297, `v1.28.1: ${sisa1}; cetakan berikutnya memakai kertas sisa ${mmSisa.w} × ${mmSisa.h} mm`);
  // v1.32.1: lebar yang diketik lebih dulu tidak pindah ke kolom panjang
  await A.getByRole('radio', { name: 'Kertas sisa' }).click();
  await A.getByTestId('sisa-w').fill(''); await A.getByTestId('sisa-h').fill('');
  await A.getByTestId('sisa-w').fill('14.8'); await A.getByTestId('sisa-h').fill('21'); await A.getByTestId('sisa-h').blur();
  assert(await A.getByTestId('sisa-w').inputValue() === '14.8' && await A.getByTestId('sisa-h').inputValue() === '21', 'v1.32.1: ukuran kertas sisa 14,8 × 21 cm tidak tertukar saat diketik');
  await A.getByRole('radio', { name: 'A4 baru' }).click();
  await A.getByRole('radio', { name: 'Kartu ucapan' }).click();
  await A.getByTestId('kartu-bebas').fill('Happy graduation, Rina!');
  await A.getByTestId('kartu-lanjut').click();
  const kartuTetap = [];
  for (const [width, height] of [[1100, 622], [688, 700], [1366, 650]]) {
    await A.setViewportSize({ width, height }); await A.waitForTimeout(150);
    const gulir = await A.locator('.modal-body').evaluate((e) => (e.scrollTop = e.scrollHeight, e.scrollTop)); await A.waitForTimeout(150);
    kartuTetap.push(gulir > 50 && await utuh('[data-testid=kartu-pratinjau]', '.modal-body'));
  }
  assert(kartuTetap.every(Boolean), `v1.32.1: pratinjau kartu ucapan tetap utuh saat template & ukuran huruf digulir: ${kartuTetap}`);
  await A.setViewportSize(layarA);
  await A.getByTestId('kartu-tpl-t0').click();
  await A.getByTestId('kartu-print').click();
  await A.waitForFunction(() => (window.__KB_CARDLOG__ || []).length > 0);
  assert((await A.evaluate(() => window.__KB_CARDLOG__.shift().template)) === 't0', 'v1.28: cetak bebas papan dan kartu, kartu tanpa latar (Transparan)');
  await A.keyboard.press('Escape');
  // pengembalian sewa: 2 kuntum bunga hilang + tripod hilang = 20.000 + 100.000
  await A.goto(BASE + '/#/produksi');
  await A.getByTestId('sewa-aktif').getByTestId('btn-kembali').click();
  await A.getByTestId('bunga-hilang').fill('2');
  await A.getByTestId('tripod-hilang').check();
  assert((await A.getByTestId('total-denda').textContent()).includes('120.000'), 'denda sewa: 2 × 10.000 + tripod 100.000 = Rp 120.000');
  await A.getByTestId('simpan-kembali').click();
  await A.getByTestId('sewa-aktif').waitFor({ state: 'detached' });
  const rent = await A.evaluate(async (no) => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const all = await new Promise((r) => { const q = dbx.transaction('orders').objectStore('orders').getAll(); q.onsuccess = () => r(q.result); });
    const o = all.find((x) => x.no === no);
    const fine = all.find((x) => x.ref_order_id === o.id);
    return { rental: o.rental, fine: fine && { total: fine.total, items: fine.items.map((i) => i.name) } };
  }, noV);
  assert(rent.rental.id_type === 'KTP' && rent.rental.kampus === 'Almaksum' && rent.rental.returned_at && rent.fine?.total === 120000, `sewa ${noV}: jaminan KTP, kampus Almaksum, dikembalikan; denda Rp 120.000 jadi transaksi tersendiri (${rent.fine?.items.join('; ')})`);
  // halaman pelanggan /pesan
  const pub = await (await fetch(BASE + '/api/public/catalog')).json();
  assert(pub.products.length === 71 && !JSON.stringify(pub).includes('"cost"') && /^08\d{8,13}$/.test(pub.outlets[0].wa), 'katalog publik berisi produk tanpa HPP dan nomor cabang yang valid');
  const ctxP = await browser.newContext({ ...devices['Pixel 7'] });
  const Pg = await ctxP.newPage();
  Pg.on('pageerror', (e) => console.error('pageerror P', e));
  await Pg.goto(BASE + '/pesan');
  await Pg.getByTestId('pesan-input').fill('buket uang 20 lembar');
  await Pg.getByTestId('pesan-input').press('Enter');
  await Pg.getByRole('button', { name: 'Hand Bouquet · Cello', exact: true }).click();
  await Pg.getByTestId('pesan-cfg').waitFor();
  assert((await Pg.getByTestId('pesan-harga').textContent()).includes('90.000'), 'halaman pelanggan: "buket uang 20 lembar" → pilih Hand Bouquet → Rp 90.000 (sama dengan Kasir)');
  await Pg.getByRole('button', { name: 'Tambah ke pesanan' }).click();
  await Pg.locator('[data-name]').fill('Rina');
  await Pg.locator('[data-name]').press('Tab');
  const wa = await Pg.getByTestId('pesan-wa').getAttribute('href');
  assert(wa.startsWith('https://wa.me/62' + pub.outlets[0].wa.slice(1) + '?text=') && decodeURIComponent(wa).includes('Uang 20 lembar') && decodeURIComponent(wa).includes('Nama: Rina'), 'tombol WhatsApp ke nomor cabang dengan ringkasan pesanan');
  await Pg.screenshot({ path: path.join(SHOTS, '30-halaman-pelanggan.png'), fullPage: true });
  await ctxP.close();

  // ---------- v1.24.3: sakelar "Uang dari toko" (Pengaturan › Toko & cabang) ----------
  const setUangToko = async (on) => {
    await A.goto(BASE + '/#/pengaturan');
    await A.getByRole('radio', { name: 'Toko & cabang' }).click();
    await A.getByTestId('set-uang-toko').setChecked(on);
    await A.getByRole('button', { name: /^Simpan/ }).first().click();
    await A.waitForTimeout(1500);
  };
  const bukaUang30 = async () => {
    await A.goto(BASE + '/#/kasir');
    await A.getByPlaceholder('Cari buket atau kode').fill('cello uang 30');
    await A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Uang 30 lembar' }).click();
    await A.getByTestId('cfg-harga').waitFor();
    const r = { tombol: await A.getByTestId('cfg-uang-toko').count(), harga: await A.getByTestId('cfg-harga').textContent(), rincian: await A.getByTestId('cfg-rincian').textContent() };
    await A.getByRole('button', { name: 'Batal' }).click();
    await A.getByPlaceholder('Cari buket atau kode').fill('');
    return r;
  };
  const pesanUang = async () => {
    const cx = await browser.newContext(); const P = await cx.newPage();
    await P.goto(BASE + '/pesan');
    await P.getByTestId('pesan-input').fill('hand bouquet uang 30 lembar uang dari toko pecahan 2rb');
    await P.getByTestId('pesan-input').press('Enter');
    await P.getByTestId('pesan-cfg').waitFor();
    const r = { pilihan: await P.locator('[data-uang]').count(), harga: await P.getByTestId('pesan-harga').textContent() };
    await cx.close(); return r;
  };
  await setUangToko(false);
  let u30 = await bukaUang30(), pu = await pesanUang();
  assert(u30.tombol === 0 && u30.harga.includes('115.000') && /Jasa\s*115\.000/.test(u30.rincian), 'v1.24.3: sakelar mati → "Uang dari toko" hilang di Kasir, harga jasa 115.000 tetap');
  assert(pu.pilihan === 0 && pu.harga.includes('115.000'), 'v1.24.3: sakelar mati → halaman pelanggan tidak menawarkan uang dari toko walau diminta di pesan');
  await setUangToko(true);
  u30 = await bukaUang30(); pu = await pesanUang();
  assert(u30.tombol === 1 && pu.pilihan === 1 && pu.harga.includes('190.000'), 'v1.24.3: sakelar hidup lagi → pilihan kembali (115.000 + 60.000 + 15.000 = 190.000)');

  // ---------- v1.31: DP minimal diatur owner ----------
  const aturDp = async (cara, isi) => {
    await A.goto(BASE + '/#/pengaturan');
    await A.getByRole('radio', { name: 'Toko & cabang' }).click();
    const k = A.getByTestId('dp-card');
    await k.getByRole('radio', { name: cara }).click();
    if (isi) await k.getByLabel('DP minimal per transaksi', { exact: true }).last().fill(isi);
    if (cara === 'Nominal tetap') { await A.setViewportSize({ width: 1280, height: 1000 }); await A.screenshot({ path: path.join(SHOTS, 'dp-pengaturan.png') }); await A.setViewportSize({ width: 1280, height: 800 }); }
    await k.getByTestId('dp-simpan').click();
    await A.waitForFunction(() => document.querySelector('[data-testid="dp-simpan"]')?.disabled);
    await A.getByTestId('sync-badge').filter({ hasText: 'Tersinkron' }).waitFor({ timeout: 10000 });
  };
  const bayarBesar = async () => {
    await A.goto(BASE + '/#/kasir');
    await A.getByPlaceholder('Cari buket atau kode').fill('round bouquet cello bunga 45');
    await A.getByTestId('product-card').first().click();
    await A.getByTestId('cfg-tambah').click();
    await A.getByPlaceholder('Cari buket atau kode').fill('');
    await A.getByTestId('btn-bayar').click();
    await A.waitForTimeout(400);
    if (await A.getByTestId('engage').isVisible().catch(() => false)) await A.getByRole('button', { name: 'Lewati' }).click();
  };
  const batalBesar = async () => { await A.getByTestId('kembali-keranjang').click(); await A.getByTestId('line-remove').first().click(); };
  await aturDp('Nominal tetap', '100rb');
  assert(/buket Rp\s?600\.000: DP minimal Rp\s?100\.000/.test(await A.getByTestId('dp-contoh').textContent()), 'v1.31: contoh di pengaturan: buket 600.000 → DP minimal 100.000');
  await bayarBesar();
  await A.getByRole('radio', { name: 'DP', exact: true }).click();
  const dpT = await A.getByTestId('total').textContent(), pil = await A.getByTestId('dp-pilihan').getByRole('button').allInnerTexts();
  assert(/505\.000/.test(dpT) && pil.join() === 'Minimal · 100.000,50% · 253.000' && await A.getByLabel('Jumlah DP', { exact: true }).last().inputValue() === '253.000', `v1.31: buket 500.000 + plastik 5.000 → pilihan DP ${pil.join(' atau ')}, isian awal tetap 50%`);
  await A.getByTestId('dp-pilihan').getByRole('button').first().click();
  await A.waitForTimeout(200);
  const dpIsi = await A.getByLabel('Jumlah DP', { exact: true }).last().inputValue(), dpNote = await A.getByTestId('dp-wajib').textContent();
  assert(dpIsi === '100.000' && !/pengecualian/.test(dpNote), `v1.31: DP 100.000 diterima (${dpIsi}; ${dpNote.replace(/\s+/g, ' ')})`);
  await A.screenshot({ path: path.join(SHOTS, 'dp-kasir.png') });
  await A.getByLabel('Jumlah DP', { exact: true }).last().fill('90000');
  assert(/pengecualian/.test(await A.getByTestId('dp-wajib').textContent()), 'v1.31: DP 90.000 tetap diperingatkan');
  await batalBesar();
  {
    const cx = await browser.newContext(), P = await cx.newPage();
    await P.goto(BASE + '/pesan');
    await P.getByTestId('pesan-input').fill('round bouquet bunga 45 kuntum');
    await P.getByTestId('pesan-input').press('Enter');
    await P.getByTestId('pesan-cfg').waitFor();
    await P.getByRole('button', { name: 'Tambah ke pesanan' }).click();
    assert(/DP minimal: Rp 100\.000\n/.test(decodeURIComponent(await P.getByTestId('pesan-wa').getAttribute('href'))), 'v1.31: pesan WhatsApp dari halaman pelanggan menulis DP minimal Rp 100.000');
    await cx.close();
  }
  await aturDp('Tidak wajib');
  await bayarBesar();
  await A.getByRole('radio', { name: 'Bayar nanti' }).click();
  assert(await A.getByTestId('dp-wajib').count() === 0, 'v1.31: Tidak wajib → Bayar nanti tanpa peringatan DP');
  await batalBesar();
  await aturDp('Persen');

  // ---------- v1.26: buket uang tanpa bunga ----------
  await A.goto(BASE + '/#/produk');
  await A.getByTestId('family').filter({ hasText: 'Hand Bouquet · Cello' }).click();
  await A.locator('.family.expanded .chips button').filter({ hasText: /^Uang$/ }).click();
  await A.locator('.family.expanded .family-item').filter({ hasText: '30 lembar' }).getByRole('button').first().click();
  await A.getByTestId('pf-advanced').locator('summary').click();
  await A.getByTestId('pf-tanpa-bunga').check();
  await A.getByLabel('Potongan tanpa bunga', { exact: true }).last().fill('15000');
  await A.getByTestId('btn-simpan-produk').click();
  await A.getByTestId('btn-simpan-produk').waitFor({ state: 'detached' });
  await A.goto(BASE + '/#/kasir');
  await A.getByPlaceholder('Cari buket atau kode').fill('cello uang 30');
  await A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Uang 30 lembar' }).click();
  const tb = A.getByTestId('cfg-tanpa-bunga');
  const hargaTb = () => A.getByTestId('cfg-harga').textContent();
  assert((await tb.getAttribute('aria-pressed')) === 'false' && (await hargaTb()).includes('115.000'), 'v1.26: bawaan buket uang tetap dengan bunga (115.000)');
  await tb.click();
  assert((await hargaTb()).includes('100.000') && /Tanpa bunga\s*-15\.000/.test(await A.getByTestId('cfg-rincian').textContent()), 'v1.26: satu ketukan "Tanpa bunga" → 115.000 − 15.000 = 100.000');
  await A.screenshot({ path: path.join(SHOTS, 'v126-tanpa-bunga.png') });
  await A.getByTestId('cfg-tambah').click();
  assert(/100\.000 · Tanpa bunga/.test(await A.locator('.csub').last().textContent()), 'v1.26: keranjang menulis 100.000 · Tanpa bunga');
  await A.locator('.csub').last().click();
  assert((await tb.getAttribute('aria-pressed')) === 'true', 'v1.26: mengubah baris keranjang mempertahankan pilihan Tanpa bunga');
  await tb.click();
  assert((await hargaTb()).includes('115.000'), 'v1.26: ketuk lagi → kembali dengan bunga, 115.000');
  await A.getByRole('button', { name: 'Batal' }).click();
  await A.reload();
  await A.getByPlaceholder('Cari buket atau kode').waitFor();

  // ---------- v1.27: beli add-on satuan tanpa buket ----------
  await A.goto(BASE + '/#/kasir');
  assert((await A.getByTestId('cart-line').count()) === 0, 'v1.27: keranjang kosong sebelum membeli add-on satuan');
  const kartuAddon = A.getByTestId('addon-card');
  assert((await kartuAddon.count()) === 1 && (await A.getByTestId('product-card').filter({ hasText: 'Selip Uang' }).count()) === 0, 'v1.27: semua add-on terkumpul di satu kartu Add-on');
  await A.getByPlaceholder('Cari buket atau kode').fill('selip');
  await kartuAddon.click();
  const opsi = (t) => A.getByTestId('satuan-opsi').filter({ hasText: t });
  assert((await A.getByTestId('satuan-opsi').count()) === 1, 'v1.27: mencari "selip" di Kasir membuka kartu Add-on dengan hasil yang cocok');
  await opsi('Selip Uang').getByRole('button').first().click();
  await A.getByRole('button', { name: 'Tambah Selip Uang' }).click();
  await A.getByLabel('Cari add-on').fill('');
  await opsi('Kain tile').getByRole('button').first().click();
  assert((await opsi('Kain tile').textContent()).includes('25.000') && (await opsi('buket > 300').count()) === 0, 'v1.27: kain tile satuan satu harga, 25.000');
  await A.screenshot({ path: path.join(SHOTS, 'v127-addon-satuan.png') });
  assert(/27\.000/.test(await A.getByTestId('satuan-tambah').textContent()), 'v1.27: 2 × 1.000 + 25.000 = 27.000');
  await A.getByTestId('satuan-tambah').click();
  await A.getByPlaceholder('Cari buket atau kode').fill('');
  assert((await A.getByTestId('cart-line').count()) === 2, 'v1.27: dua baris masuk keranjang');
  await A.screenshot({ path: path.join(SHOTS, 'v127-kartu-addon.png') });
  await A.getByTestId('btn-bayar').click();
  await A.waitForTimeout(400);
  if (await A.getByTestId('engage').isVisible().catch(() => false)) await A.getByRole('button', { name: 'Lewati' }).click();
  assert((await A.getByTestId('addon-box').count()) === 1, 'v1.27: Add-on › Tambah tetap ada di pembayaran');
  await A.getByRole('button', { name: 'QRIS' }).click();
  await A.getByTestId('btn-simpan').click();
  await A.getByTestId('btn-baru').click();
  const satuanOrder = await A.evaluate(async () => { const req = indexedDB.open('kasir-buket'); const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); }); const all = await new Promise((r) => { const q = dbx.transaction('orders').objectStore('orders').getAll(); q.onsuccess = () => r(q.result); }); dbx.close(); return all.sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; });
  assert(satuanOrder.total === 27000 && satuanOrder.items.every((i) => i.type === 'addon') && satuanOrder.production_status === 'selesai', `v1.27: transaksi add-on saja tersimpan: ${satuanOrder.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} = 27.000`);

  // ---------- v1.24.4: tiket tertunda bisa ditindaklanjuti ----------
  const stasiunB = async (on) => {
    await B.goto(BASE + '/#/pengaturan');
    await B.getByRole('radio', { name: 'Printer' }).click();
    await B.getByTestId('station-produksi').setChecked(on);
    await B.goto(BASE + '/#/produksi');
  };
  await stasiunB(false); // tidak ada stasiun cetak, seperti di toko 26 Des 2026
  await A.goto(BASE + '/#/kasir');
  const psn = await A.evaluate(async () => {
    const dbx = await new Promise((r) => { const q = indexedDB.open('kasir-buket'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = dbx.transaction('orders').objectStore('orders').getAll(); q.onsuccess = () => r(q.result); });
    const ok = all.filter((o) => !o.void && !o.deleted);
    return { aktif: ok.filter((o) => o.production_status !== 'selesai' && o.fulfillment !== 'sekarang').map((o) => ({ id: o.id, no: o.no })), selesai: ok.filter((o) => o.production_status === 'selesai').map((o) => o.id) };
  });
  assert(psn.aktif.length >= 2 && psn.selesai.length >= 1, `data uji: ${psn.aktif.length} pesanan aktif, ${psn.selesai.length} selesai`);
  const lalu = new Date(Date.now() - 10 * 60000).toISOString();
  const kirimTiket = (ids) => call('POST', '/api/sync/push', { changes: ids.map((order_id, i) => ({ c: 'print_jobs', id: `uji-${Date.now()}-${i}`, patch: { target: 'produksi', kind: 'tiket', order_id, status: 'pending', created_at: lalu } })) });
  await kirimTiket([psn.aktif[0].id, psn.aktif[1].id, psn.selesai[0]]);
  const chip = A.getByTestId('station-chip');
  await A.waitForFunction(() => /2 tertunda/.test(document.querySelector('[data-testid=station-chip]')?.textContent || ''), null, { timeout: 15000 });
  assert(true, 'v1.24.4: tanda tertunda hanya menghitung pesanan yang belum selesai (2 dari 3 tiket)');
  await chip.click();
  const panel = A.getByTestId('tiket-tertunda');
  await panel.waitFor();
  assert((await panel.getByTestId('tiket-baris').count()) === 2 && (await panel.textContent()).includes(psn.aktif[0].no.split('-').pop()) && (await A.locator('.toast').count()) === 0, 'v1.24.4: diketuk → daftar tiket dengan tombol tindakan, bukan peringatan bertumpuk');
  await A.screenshot({ path: path.join(SHOTS, '31-tiket-tertunda.png') });
  const nLogTiket = await A.evaluate(() => window.__KB_PRINTLOG__.length);
  await panel.getByTestId('tiket-cetak').first().click();
  await A.waitForFunction(() => document.querySelectorAll('[data-testid=tiket-baris]').length === 1);
  const cetak = await A.evaluate((n) => ({ tambah: window.__KB_PRINTLOG__.length - n, isi: window.__KB_PRINTLOG__[0].lines.join('\n') }), nLogTiket);
  assert(cetak.tambah >= 1 && /TIKET PRODUKSI/.test(cetak.isi) && !/Rp/.test(cetak.isi), 'v1.24.4: "Cetak di sini" mencetak tiket produksi tanpa harga dan mengeluarkannya dari antrean');
  await panel.getByTestId('tiket-hapus').first().click();
  await panel.getByText('Semua tiket sudah ditangani.').waitFor();
  await A.getByRole('dialog').getByRole('button', { name: 'Tutup' }).last().click();
  await A.waitForFunction(() => !/tertunda/.test(document.querySelector('[data-testid=station-chip]')?.textContent || ''));
  assert(true, 'v1.24.4: antrean kosong → tanda tertunda hilang');
  // stasiun diaktifkan kembali: tiket aktif tercetak, tiket pesanan selesai ditutup tanpa dicetak
  await kirimTiket([psn.aktif[0].id, psn.selesai[0]]);
  await A.waitForFunction(() => /1 tertunda/.test(document.querySelector('[data-testid=station-chip]')?.textContent || ''), null, { timeout: 15000 });
  const bLog = await B.evaluate(() => window.__KB_PRINTLOG__.length);
  await stasiunB(true);
  await A.waitForFunction(() => !/tertunda/.test(document.querySelector('[data-testid=station-chip]')?.textContent || ''), null, { timeout: 20000 });
  await B.waitForTimeout(1500);
  assert((await B.evaluate(() => window.__KB_PRINTLOG__.length)) - bLog === 1, 'v1.24.4: stasiun yang baru aktif mencetak 1 tiket aktif dan melewati tiket pesanan yang sudah selesai');

  // ---------- v1.13: panel kanan penuh, foto & deskripsi varian, add-on wajib abu-abu, thumbnail, filter, template, log ----------
  await A.goto(BASE + '/#/kasir');
  const mkPng = async (color) => Buffer.from(await A.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.beginPath(); g.arc(320, 240, 120, 0, 7); g.fill(); return cv.toDataURL('image/png').split(',')[1]; }, color), 'base64');
  await A.getByTestId('cart-open-wide').click();
  const side = await A.getByTestId('cart-side').boundingBox();
  assert(side && Math.round(side.x + side.width) === 1280 && Math.round(side.y) === 0 && Math.round(side.height) === 800 && (await A.getByTestId('cart-empty').isVisible()),
    `panel keranjang + pembayaran menempel di kanan dari atas sampai bawah layar (${Math.round(side.width)} × ${Math.round(side.height)} px), tampil walau keranjang kosong`);
  // v1.18: pita pembaruan. Versi web: server lebih baru dari aplikasi yang terbuka → "Muat ulang"; "Nanti" menunda 24 jam
  assert((await A.getByTestId('update-banner').count()) === 0, 'v1.18: versi sama dengan server → tidak ada pita pembaruan');
  await A.route('**/api/app-update', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ server: '9.9.9', version: '9.9.9', apkUrl: 'https://github.com/givanorh/kasir-buket/releases/download/v9.9.9/kasir-buket-v9.9.9.apk', size: 4718592 }) }));
  await A.reload();
  await A.getByTestId('update-banner').waitFor({ timeout: 15000 });
  assert(/Versi 9\.9\.9 tersedia/.test(await A.getByTestId('update-banner').textContent()) && (await A.getByTestId('update-go').textContent()) === 'Muat ulang',
    'v1.18: server lebih baru → pita "Versi 9.9.9 tersedia" dengan tombol Muat ulang (versi web)');
  await A.getByTestId('update-later').click();
  await A.reload();
  await A.getByTestId('cart-open-wide').click();
  await A.waitForTimeout(1500);
  assert((await A.getByTestId('update-banner').count()) === 0, 'v1.18: "Nanti" menunda tawaran versi yang sama 24 jam');
  await A.unroute('**/api/app-update');
  // v1.16: Item custom pindah dari bilah pencarian ke kepala panel Keranjang
  assert((await A.locator('.pos-search').getByRole('button', { name: /Item custom/ }).count()) === 0 && await A.getByTestId('btn-item-custom').isVisible(),
    'v1.16: tombol Item custom tidak lagi di layar utama, tampil di kepala panel Keranjang (walau keranjang kosong)');
  await A.getByTestId('btn-item-custom').click();
  const icm = A.locator('.modal').filter({ hasText: 'Item custom' });
  assert((await icm.getByText('Potongan item').count()) === 1 && (await icm.getByText('Modal per unit (HPP)').count()) === 1, 'v1.20: owner tetap melihat Potongan item dan HPP');
  await icm.getByRole('textbox').first().fill('Buket kustom uji');
  await icm.locator('input').nth(2).fill('45000');
  await icm.getByRole('button', { name: 'Simpan' }).click();
  await A.getByTestId('cart-line').filter({ hasText: 'Buket kustom uji' }).waitFor();
  assert((await A.getByTestId('cart-total').textContent()).includes('45.000'), 'v1.16: Item custom dari panel Keranjang masuk sebagai baris keranjang (Rp 45.000)');
  A.once('dialog', dialog => dialog.accept());
  await A.getByRole('button', { name: 'Kosongkan' }).click();
  await A.getByTestId('cart-side').waitFor({ state: 'hidden' });
  const handCard = A.getByTestId('group-card').filter({ hasText: 'Hand Bouquet' });
  assert(await handCard.count() === 1 && (await handCard.locator('.pname').innerText()) === 'Hand Bouquet', 'v1.25: satu kartu Hand Bouquet');
  await handCard.click();
  assert((await cfg.locator('.cfg-step-title').allInnerTexts()).join() === 'Bahan' && (await cfg.getByTestId('cfg-level-0').getByRole('button').count()) === 5 && await cfg.getByTestId('cfg-tambah').isDisabled(),
    'v1.25: Hand Bouquet menanyakan bahan lebih dulu (Cello, Jute, Karton △, Karton ◯, Doff Texture)');
  await A.screenshot({ path: path.join(SHOTS, 'hand-bouquet-bahan.png') });
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Cello/ }).click();
  assert((await cfg.locator('.cfg-step-title').allInnerTexts()).join() === 'Bahan,Jenis buket' && (await cfg.getByTestId('cfg-judul').innerText()) === 'Hand Bouquet · Cello', 'v1.25: setelah bahan, muncul jenis buket milik bahan itu');
  await A.screenshot({ path: path.join(SHOTS, 'hand-bouquet-cello.png') });
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Jute/ }).click();
  await cfg.getByRole('button', { name: /^Lace/ }).click();
  assert((await cfg.getByTestId('cfg-wajib').count()) === 0 && (await cfg.getByTestId('cfg-harga').textContent()).includes('200.000') && /Harga varian\s*180\.000\+ Lace\s*20\.000/.test(await cfg.getByTestId('cfg-rincian').textContent()) && /200\.000/.test(await cfg.getByRole('button', { name: /^Lace/ }).textContent()),
    'v1.19.3: pembeda Lace terlihat: tombol 200.000 = 180.000 + Lace 20.000');
  await cfg.getByTestId('cfg-ganti-foto').locator('input[type=file]').setInputFiles({ name: 'jute.png', mimeType: 'image/png', buffer: await mkPng('#c98aa4') });
  await A.waitForFunction(() => /data:image\/jpeg/.test(document.querySelector('[data-testid=cfg-foto]')?.style.backgroundImage || ''));
  assert(true, 'owner mengunggah foto varian dari panel Kasir (diperkecil ke JPEG 480 px)');
  await cfg.locator('.photo-tools summary').click();
  // v1.24: foto dari tautan Instagram (jawaban server ditiru: carousel 2 foto, lalu galat akun privat)
  const igPng = [await mkPng('#3b6ea5'), await mkPng('#a53b6e')];
  await A.route('**/api/photo/instagram', async (r) => {
    const b = r.request().postDataJSON();
    if (/privat/i.test(b.url)) return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Foto tidak terbaca. Pastikan tautannya benar dan akunnya publik.' }) });
    const i = b.index ?? 0;
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ count: 2, index: i, data: 'data:image/png;base64,' + igPng[i].toString('base64') }) });
  });
  const fotoLama = await A.getByTestId('cfg-foto').evaluate((e) => e.style.backgroundImage);
  await cfg.getByTestId('foto-instagram').click();
  const igD = A.getByRole('dialog', { name: 'Foto dari Instagram' });
  await igD.getByTestId('ig-url').fill('https://www.instagram.com/p/privat1/');
  await igD.getByTestId('ig-ambil').click();
  await igD.getByTestId('ig-galat').filter({ hasText: 'publik' }).waitFor();
  assert(await igD.getByTestId('ig-pakai').isDisabled(), 'v1.24: akun privat → pesan jelas, tombol pakai nonaktif');
  await igD.getByTestId('ig-url').fill('https://www.instagram.com/p/AbC123x/');
  await igD.getByTestId('ig-ambil').click();
  await igD.getByRole('button', { name: 'Foto 2' }).click();
  await igD.locator('button.on', { hasText: 'Foto 2' }).waitFor();
  const dim = await igD.getByTestId('ig-preview').evaluate((e) => [e.naturalWidth, e.naturalHeight]);
  assert(Math.abs(dim[0] / dim[1] - 0.8) < 0.01, `v1.24: pratinjau Instagram dipotong 4:5 (${dim.join(' × ')})`);
  await A.screenshot({ path: path.join(SHOTS, 'foto-instagram.png') });
  await igD.getByTestId('ig-pakai').click();
  await igD.waitFor({ state: 'detached' });
  await A.waitForFunction((lama) => { const x = document.querySelector('[data-testid=cfg-foto]')?.style.backgroundImage || ''; return /data:image\/jpeg/.test(x) && x !== lama; }, fotoLama);
  assert(await cfg.isVisible(), 'v1.24: foto Instagram tersimpan sebagai foto varian, jendela pilih varian tetap terbuka');
  await A.unroute('**/api/photo/instagram');
  await cfg.getByTestId('cfg-jadikan-thumb').click();
  await cfg.getByTestId('cfg-thumb-aktif').waitFor();
  const juteImg = handCard.locator('.pimg');
  assert(/data:image\/jpeg/.test(await juteImg.evaluate((e) => e.style.background || e.style.backgroundImage)), '"Jadikan foto thumbnail": kartu Hand Bouquet memakai foto varian Lace');
  await cfg.getByRole('button', { name: /^Tanpa Lace/ }).click();
  assert(await cfg.getByTestId('cfg-foto').getByText('foto grup').isVisible(), 'varian tanpa foto sendiri menampilkan thumbnail grup dengan tanda "foto grup"');
  await A.screenshot({ path: path.join(SHOTS, '31-panel-foto-varian.png') });
  await cfg.getByRole('button', { name: 'Batal' }).click();
  // buket uang: ukuran tanpa foto meminjam foto ukuran lain; v1.25.2: mengunggah foto satu ukuran tidak mengubah ukuran lain
  await A.getByPlaceholder('Cari buket atau kode').fill('cello uang 10');
  await A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Uang 10 lembar' }).click();
  await cfg.getByTestId('cfg-ganti-foto').locator('input[type=file]').setInputFiles({ name: 'uang.png', mimeType: 'image/png', buffer: await mkPng('#6a9c78') });
  await A.waitForFunction(() => /data:image\/jpeg/.test(document.querySelector('[data-testid=cfg-foto]')?.style.backgroundImage || ''));
  await cfg.getByRole('button', { name: 'Batal' }).click();
  await A.getByPlaceholder('Cari buket atau kode').fill('cello uang');
  const uangCards = A.getByTestId('product-card').filter({ hasText: 'Hand Bouquet Cello Uang' });
  const uangPh = await uangCards.evaluateAll((els) => els.map((e) => /data:image\/jpeg/.test(e.querySelector('.pimg').style.background || '')));
  const uangStore = await A.evaluate(async () => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    const all = await new Promise((r) => { const q = dbx.transaction('products').objectStore('products').getAll(); q.onsuccess = () => r(q.result); });
    return all.filter((p) => p.catalog?.uang && p.catalog.group === 'Hand Bouquet · Cello' && p.photo).length;
  });
  assert(uangPh.length === 7 && uangPh.every(Boolean) && uangStore === 1, `buket uang: 1 foto tersimpan (${uangStore} record) dipakai ${uangPh.length} SKU Uang 10–50 lembar`);
  const fotoUang = (n) => A.evaluate(async (n) => { const req = indexedDB.open('kasir-buket'); const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); }); const all = await new Promise((r) => { const q = dbx.transaction('products').objectStore('products').getAll(); q.onsuccess = () => r(q.result); }); dbx.close(); return all.find((p) => p.catalog?.uang && p.catalog.group === 'Hand Bouquet · Cello' && p.catalog.jumlah === n && !p.deleted)?.photo || ''; }, n);
  const foto10 = await fotoUang(10);
  await uangCards.filter({ hasText: '15 lembar' }).click();
  assert(await cfg.getByTestId('cfg-foto').getByText('foto 10 lembar').isVisible(), 'v1.25.2: 15 lembar tanpa foto sendiri memberi tanda "foto 10 lembar"');
  await cfg.getByTestId('cfg-ganti-foto').locator('input[type=file]').setInputFiles({ name: 'uang15.png', mimeType: 'image/png', buffer: await mkPng('#b8542e') });
  await cfg.getByTestId('cfg-foto').getByText('foto 10 lembar').waitFor({ state: 'detached' });
  assert(foto10 && (await fotoUang(10)) === foto10 && (await fotoUang(15)) && (await fotoUang(15)) !== foto10, 'v1.25.2: foto 15 lembar tersimpan sendiri, foto 10 lembar tidak berubah');
  await cfg.getByRole('button', { name: 'Batal' }).click();
  await A.getByPlaceholder('Cari buket atau kode').fill('');
  // filter cepat: Thumbelina bawaan + terlaris buatan owner
  await A.getByTestId('kasir-filter').filter({ hasText: 'Thumbelina' }).click();
  assert((await A.getByTestId('product-card').count()) === 8 && (await A.getByTestId('group-card').count()) === 0, 'filter Thumbelina: 8 SKU dari 6 grup langsung tampil sebagai kartu');
  await A.screenshot({ path: path.join(SHOTS, '32-filter-thumbelina.png') });
  await A.getByTestId('filter-atur').click();
  await A.getByTestId('filter-modal').getByRole('radio', { name: 'Terlaris' }).click();
  await A.getByTestId('filter-label').fill('Laris');
  await A.getByTestId('filter-tambah').click();
  await A.getByTestId('filter-simpan').click();
  await A.getByTestId('kasir-filter').filter({ hasText: 'Laris' }).click();
  await A.getByTestId('filter-info').filter({ hasText: /^[1-9]\d* SKU terlaris/ }).waitFor();
  const laris = await A.getByTestId('product-card').allTextContents();
  assert(laris.length === 3 && laris.some((t) => t.includes('Round Bouquet Cello Bunga 20 kuntum')) && laris.some((t) => t.includes('Uang 30 lembar')), `filter Terlaris 30 hari: ${laris.length} SKU yang pernah terjual (produk arsip tidak ikut)`);
  await A.getByRole('button', { name: 'Semua', exact: true }).click();
  // contoh template daftar harga
  await A.goto(BASE + '/#/produk');
  await A.getByTestId('product-manage').click();
  const [dl] = await Promise.all([A.waitForEvent('download'), A.getByTestId('btn-template-harga').click()]);
  const tpl = fs.readFileSync(await dl.path());
  assert(tpl.subarray(0, 2).toString() === 'PK' && dl.suggestedFilename().endsWith('.xlsx') && tpl.includes('Harga Dasar') && tpl.includes('Petunjuk') && tpl.includes('Lace=20000'),
    `tombol Contoh template: ${dl.suggestedFilename()} (${Math.round(tpl.length / 1024)} KB) berisi kolom Harga Dasar, add-on "Nama=harga", lembar Petunjuk`);
  // log server: galat aplikasi dari perangkat tercatat, owner membacanya di Pengaturan
  await A.evaluate(() => { setTimeout(() => { throw new Error('uji galat e2e'); }, 0); });
  await A.waitForTimeout(800);
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Log server' }).click();
  await A.getByTestId('log-baris').waitFor();
  const errLines = await A.getByTestId('log-baris').textContent();
  assert(/ERROR \[aplikasi\] .*uji galat e2e/.test(errLines) && errLines.includes('vano v' + require('../app/package.json').version), 'galat JavaScript di perangkat kasir tercatat di log server (ERROR [aplikasi], akun & versi aplikasi)');
  await A.getByRole('radio', { name: 'Semua' }).click();
  await A.getByTestId('log-baris').getByText(/\[sync\] Push vano/).first().waitFor();
  assert((await A.getByTestId('log-baris').textContent()).includes('INFO  [proses] Kasir Buket server v' + require('../server/package.json').version + ' berjalan'), 'log harian memuat start server, kiriman data, dan galat');
  await A.screenshot({ path: path.join(SHOTS, '33-log-server.png') });
  const logFile = fs.readdirSync(path.join(dataDir, 'logs'));
  assert(logFile.length === 1 && /^server-\d{4}-\d{2}-\d{2}\.log$/.test(logFile[0]), `berkas log harian di DATA_DIR/logs: ${logFile[0]}`);

  // ---------- v1.14: SKU varian dari halaman Produk, foto 4:5 besar, print ucapan 55 × 91 mm ----------
  await A.goto(BASE + '/#/produk');
  await A.getByTestId('btn-produk-baru').click();
  await A.getByRole('radio', { name: 'Dengan varian' }).click();
  const pf = A.getByTestId('pf-varian');
  await pf.waitFor();
  assert((await pf.locator('[data-testid^=pf-varian-]').count()) === 1 && await A.getByTestId('pf-jenis').isVisible() && await A.getByTestId('pf-bahan').isVisible(),
    'produk baru menampilkan satu tingkat varian awal');
  await A.getByTestId('pf-jenis').selectOption('Hand Bouquet');
  await A.getByTestId('pf-bahan').selectOption('Jute');
  const v0 = await A.getByTestId('pf-varian-0').locator('option').allTextContents();
  assert(v0.includes('Thumbelina') && v0.some((t) => t.includes('Tambah baru')), `dropdown varian berisi varian yang ada (${v0.filter((t) => !t.startsWith('—') && !t.includes('Tambah')).join(', ')}) + Tambah baru`);
  await A.getByTestId('pf-varian-0').selectOption('__baru__');
  await A.getByTestId('pf-varian-0').fill('Mawar');
  await A.getByTestId('pf-size').click();
  await A.getByTestId('pf-jumlah').fill('12');
  await A.getByLabel('Harga dasar').fill('150000');
  await A.getByTestId('pf-advanced').locator('summary').click();
  await A.getByTestId('pf-wajib-tambah').click();
  await A.getByTestId('pf-wajib-nama-0').selectOption('Lace');
  await A.waitForFunction(() => /20\.000/.test(document.querySelector('[aria-label="Harga Lace"]')?.value || ''), null, { timeout: 3000 }).catch(() => {}); // MoneyInput memperbarui teks setelah render
  assert((await A.getByLabel('Harga Lace').inputValue()).includes('20.000'), 'pilih add-on "Lace" dari dropdown: harga terisi 20.000 (harga tersering di katalog)');
  await A.getByTestId('pf-opsional-tambah').click();
  await A.getByTestId('pf-opsional-nama-0').selectOption('__baru__');
  await A.getByTestId('pf-opsional-nama-0').fill('Kartu premium');
  await A.getByLabel('Harga Kartu premium').fill('10000');
  assert((await A.getByTestId('pf-harga-satuan').textContent()).includes('150.000') && (await A.getByTestId('produk-nama').inputValue()) === 'Hand Bouquet Jute Mawar 12 kuntum',
    'rincian: Rp 150.000 (Lace tanpa varian kembar tidak ditagih); nama otomatis "Hand Bouquet Jute Mawar 12 kuntum"');
  await A.screenshot({ path: path.join(SHOTS, '34-produk-varian-baru.png') });
  await A.getByTestId('btn-simpan-produk').click();
  await A.goto(BASE + '/#/kasir');
  await handCard.click();
  await cfg.getByTestId('cfg-level-0').getByRole('button', { name: /^Jute/ }).click();
  await cfg.getByTestId('cfg-level-1').getByRole('button', { name: /^Mawar/ }).click();
  assert((await cfg.getByTestId('cfg-harga').textContent()).includes('150.000'), 'SKU baru langsung tampil di Kasir: Mawar 12 kuntum = Rp 150.000 (harga dasar)');
  await cfg.getByTestId('cfg-level-1').getByRole('button', { name: /^Thumbelina/ }).click();
  await cfg.getByRole('button', { name: /^Lace/ }).click();
  const fb = await cfg.getByTestId('cfg-foto').boundingBox();
  assert(fb && fb.height >= 300 && Math.abs(fb.width / fb.height - 0.8) < 0.02, `foto varian di panel: ${Math.round(fb.width)} × ${Math.round(fb.height)} px, rasio 4:5 seperti feed Instagram`);
  await cfg.getByTestId('cfg-foto').click();
  await A.getByTestId('foto-besar').waitFor();
  await A.screenshot({ path: path.join(SHOTS, '35-foto-besar.png') });
  await A.getByTestId('foto-besar').click();
  await A.getByTestId('foto-besar').waitFor({ state: 'detached' });
  assert(true, 'klik foto: tampil layar penuh, klik lagi untuk menutup');
  await A.screenshot({ path: path.join(SHOTS, '36-panel-foto-4x5.png') });
  // pesanan Ready belum dibayar → langsung kolom Siap; kartu ucapan dicetak dari Produksi
  await cfg.getByRole('button', { name: /^Tanpa Lace/ }).click();
  await cfg.getByTestId('cfg-tambah').click();
  assert((await A.getByTestId('cart-line').first().locator('.cs-thumb').count()) === 1, 'baris keranjang memuat foto kecil 4:5');
  const tindih = await A.getByTestId('cart-line').first().evaluate((el) => { const t = el.querySelector('.cs-thumb').getBoundingClientRect(); return [...el.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left < t.right - 0.5 && r.right > t.left + 0.5 && r.top < t.bottom - 0.5 && r.bottom > t.top + 0.5; }).length; });
  assert(tindih === 0, 'v1.28: foto keranjang tidak menimpa tombol');
  await A.screenshot({ path: path.join(SHOTS, '44-keranjang-foto.png') });
  await A.getByTestId('btn-bayar').click();
  await A.waitForTimeout(400);
  if (await A.getByTestId('engage').isVisible().catch(() => false)) await A.getByRole('button', { name: 'Lewati' }).click();
  await A.getByTestId('cust-name').fill('Dewi');
  await A.getByTestId('greeting').locator('summary').click();
  await A.getByTestId('card').fill('Selamat ulang tahun, Dewi!\nSemoga panjang umur, sehat, dan bahagia selalu.\n\nDari: Mas Raka');
  await A.getByTestId('addon-kartu').uncheck(); // v1.19.1: kartu ucapan kini berbayar (Rp 5.000 bawaan); adegan ini menguji alur lama tanpa biaya kartu
  await A.getByRole('radio', { name: 'Bayar nanti' }).click();
  await A.getByTestId('btn-simpan').click();
  await A.getByTestId('btn-baru').click();
  await A.goto(BASE + '/#/produksi');
  const dewi = A.getByTestId('prod-card').filter({ hasText: 'Dewi' });
  // v1.26: nama pelanggan & perangkai menonjol, kode transaksi kecil, baris item seragam, kartu tidak terbelah
  const uk = await dewi.evaluate((el) => { const f = (q) => [...el.querySelectorAll(q)].map((x) => parseFloat(getComputedStyle(x).fontSize)); return { kode: f('.bc-no'), nama: f('.bc-people b'), item: [...new Set(f('.bc-item > span'))], tebal: [...new Set([...el.querySelectorAll('.bc-item > span')].map((x) => getComputedStyle(x).fontWeight))].length, susun: getComputedStyle(el).display }; });
  assert(uk.kode[0] === 11 && uk.nama.every((x) => x === 20) && uk.item.length === 1 && uk.tebal === 1 && uk.susun === 'flex', `v1.26: kartu Produksi: nama ${uk.nama[0]} px, kode ${uk.kode[0]} px, item seragam ${uk.item[0]} px, satu kolom`);
  await dewi.getByTestId('btn-print-ucapan').click();
  await A.getByTestId('kartu-modal').waitFor();
  await A.getByTestId('kartu-tpl-t2').click();
  await A.getByTestId('kartu-pratinjau').locator('img').waitFor();
  await A.screenshot({ path: path.join(SHOTS, '37-print-ucapan.png') });
  await A.getByTestId('kartu-print').click();
  await A.waitForFunction(() => (window.__KB_CARDLOG__ || []).length > 0);
  const card1 = await A.evaluate(() => window.__KB_CARDLOG__[0]);
  fs.writeFileSync(path.join(SHOTS, '38-kartu-ucapan.png'), Buffer.from(card1.png, 'base64'));
  assert(card1.template === 't2' && card1.width === 650 && card1.height === 1075 && card1.mm.w === 55 && card1.mm.h === 91 && card1.text.includes('Dewi'),
    `Print ucapan (kolom Siap): template Bunga, kartu ${card1.mm.w} × ${card1.mm.h} mm = ${card1.width} × ${card1.height} px (300 DPI)`);
  assert((await A.getByTestId('prod-card').filter({ hasText: 'Dewi' }).count()) === 1 && (await A.locator('.bcol').first().getByTestId('btn-print-ucapan').count()) === 0, 'tombol Print ucapan hanya di kolom Siap diambil/antar');
  await A.keyboard.press('Escape');
  // owner mengganti template 3 dengan gambar sendiri (mendatar) di Pengaturan › Kartu ucapan
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Kartu ucapan' }).click();
  const land = Buffer.from(await A.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 700; const g = c.getContext('2d'); g.fillStyle = '#e9d8c4'; g.fillRect(0, 0, 1200, 700); g.fillStyle = '#7d5a3a'; g.fillRect(0, 0, 1200, 90); g.fillRect(0, 610, 1200, 90); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
  await A.getByTestId('kartu-unggah-t3').setInputFiles({ name: 'latar.png', mimeType: 'image/png', buffer: land });
  await A.getByTestId('kartu-slot-t3').getByRole('radio', { name: /Mendatar/ }).and(A.locator('[aria-checked=true]')).waitFor({ timeout: 5000 }).catch(() => {}); // gambar diproses async
  assert(await A.getByTestId('kartu-slot-t3').getByRole('radio', { name: /Mendatar/ }).getAttribute('aria-checked') === 'true' && (await A.getByTestId('kartu-slot-t3').locator('input[type=color]').inputValue()) === '#3b1f36',
    'gambar 1200 × 700 dikenali mendatar (91 × 55 mm); area teks krem terang → warna teks otomatis gelap');
  await A.getByTestId('kartu-simpan-template').click();
  await A.goto(BASE + '/#/produksi');
  await dewi.getByTestId('btn-print-ucapan').click();
  await A.getByTestId('kartu-tpl-t3').click();
  await A.getByTestId('kartu-print').click();
  await A.waitForFunction(() => window.__KB_CARDLOG__.length > 1);
  const card2 = await A.evaluate(() => window.__KB_CARDLOG__[0]);
  assert(card2.template === 't3' && card2.width === 1075 && card2.height === 650 && card2.mm.w === 91, `template owner (mendatar): kartu ${card2.mm.w} × ${card2.mm.h} mm = ${card2.width} × ${card2.height} px`);
  fs.writeFileSync(path.join(SHOTS, '39-kartu-template-owner.png'), Buffer.from(card2.png, 'base64'));
  await A.keyboard.press('Escape');
  // v1.28: dihapus dari Riwayat = keluar dari Produksi di semua perangkat; dipulihkan = kembali
  await B.goto(BASE + '/#/produksi');
  const dewiB = B.getByTestId('prod-card').filter({ hasText: 'Dewi' });
  await dewiB.waitFor({ timeout: 15000 });
  for (const hapus of [true, false]) {
    await A.goto(BASE + '/#/riwayat');
    if (!hapus) await A.getByRole('radio', { name: 'Dihapus' }).click();
    await A.getByTestId('order-row').filter({ hasText: 'Dewi' }).getByTestId('history-action').click();
    await A.getByTestId('history-confirm').click();
    await dewiB.waitFor({ state: hapus ? 'detached' : 'visible', timeout: 15000 });
    await A.goto(BASE + '/#/produksi');
    await A.locator('.bcol').first().waitFor();
    await dewi.waitFor({ state: hapus ? 'detached' : 'visible' });
    assert((await dewi.count()) === (hapus ? 0 : 1), `v1.28: transaksi ${hapus ? 'dihapus dari Riwayat → keluar dari Produksi kasir dan perangkai' : 'dipulihkan → kembali ke Produksi'}`);
  }
  // ---------- v1.15: hapus transaksi massal (owner + sandi), perangkat lain ikut membuang ----------
  const countLocal = (P, st) => P.evaluate(async (name) => {
    const req = indexedDB.open('kasir-buket');
    const dbx = await new Promise((r) => { req.onsuccess = () => r(req.result); });
    return await new Promise((r) => { const q = dbx.transaction(name).objectStore(name).count(); q.onsuccess = () => r(q.result); });
  }, st);
  const waitCount = async (P, st, n) => { for (let i = 0; i < 60; i++) { if ((await countLocal(P, st)) === n) return true; await P.waitForTimeout(500); } return false; };
  await A.goto(BASE + '/#/pengaturan');
  await A.getByRole('radio', { name: 'Hapus transaksi' }).click();
  const ordA = await countLocal(A, 'orders'), payA = await countLocal(A, 'payments');
  assert(ordA > 0 && (await countLocal(B, 'orders')) > 0, `sebelum hapus: owner ${ordA} pesanan, perangkat perangkai ${await countLocal(B, 'orders')} pesanan`);
  const tomorrow = new Date(Date.now() + 86400e3), pad2 = (n) => String(n).padStart(2, '0');
  await A.getByTestId('hapus-dari').fill('2020-01-01');
  await A.getByTestId('hapus-sampai').fill(`${tomorrow.getFullYear()}-${pad2(tomorrow.getMonth() + 1)}-${pad2(tomorrow.getDate())}`);
  await A.getByTestId('hapus-pratinjau').click();
  await A.getByTestId('hapus-hasil').waitFor();
  const pvText = await A.getByTestId('hapus-hasil').textContent();
  assert(pvText.includes('Rentang mencakup hari ini') && pvText.includes('Pesanan') && pvText.includes('Pembayaran'), 'pratinjau tampil beserta peringatan rentang mencakup hari ini');
  assert((await countLocal(A, 'orders')) === ordA, 'pratinjau tidak menghapus apa pun');
  await A.screenshot({ path: path.join(SHOTS, '40-hapus-pratinjau.png') });
  await A.getByTestId('hapus-lanjut').click();
  await A.getByTestId('hapus-sandi').fill('salah');
  await A.getByTestId('hapus-eksekusi').click();
  await A.getByTestId('hapus-err').waitFor();
  assert(/Sandi owner salah/.test(await A.getByTestId('hapus-err').textContent()) && (await countLocal(A, 'orders')) === ordA, 'sandi salah ditolak dan tidak ada data yang terhapus');
  await A.getByTestId('hapus-sandi').fill(secret.afterReset); // sandi owner sudah diganti di tes lupa kata sandi
  await A.getByTestId('hapus-eksekusi').click();
  await A.getByTestId('hapus-selesai').waitFor();
  const doneText = await A.getByTestId('hapus-selesai').textContent();
  assert(/sebelum-hapus-\d{8}T\d{6}\.db/.test(doneText), 'hasil menyebut berkas cadangan sebelum-hapus-<waktu>.db');
  assert(await waitCount(A, 'orders', 0) && await waitCount(A, 'payments', 0), `perangkat owner: pesanan ${ordA} → 0 dan pembayaran ${payA} → 0 setelah sinkron`);
  assert(await waitCount(B, 'orders', 0), 'perangkat perangkai (akun lain) ikut membuang semua pesanan saat sinkron');
  const backups = fs.readdirSync(path.join(dataDir, 'backups')).filter((f) => /^sebelum-hapus-/.test(f));
  assert(backups.length === 1 && fs.statSync(path.join(dataDir, 'backups', backups[0])).size > 0, `cadangan sebelum hapus ada di DATA_DIR/backups: ${backups[0]}`);
  await A.screenshot({ path: path.join(SHOTS, '41-hapus-selesai.png') });
  smtp.close();
  console.log('\nSEMUA UJI E2E LULUS');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  srv.kill();
  routeSrv.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode || 0), 500);
}
