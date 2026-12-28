// Uji layar sentuh khusus data simulasi. Jalankan setelah "npm run build" di app/.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tablet-'));
const shots = path.join(root, 'e2e/shots/tablet');
fs.mkdirSync(shots, { recursive: true });
const base = 'http://127.0.0.1:8793';
const browser = await chromium.launch();
const server = spawn(process.execPath, ['server/src/index.js'], {
  cwd: root, stdio: 'inherit',
  env: { ...process.env, HOST: '127.0.0.1', PORT: '8793', DATA_DIR: dataDir, STATIC_DIR: path.join(root, 'app/dist'), GITHUB_API_URL: base },
});
const ctx = await browser.newContext({
  viewport: { width: 1100, height: 622 }, screen: { width: 1100, height: 688 },
  deviceScaleFactor: 1600 / 1100, hasTouch: true, isMobile: true, timezoneId: 'Asia/Jakarta', reducedMotion: 'reduce',
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', err => errors.push(err.message));
p.setDefaultTimeout(10000);
const id = key => p.getByTestId(key);
const tap = name => p.getByRole('button', { name, exact: true }).tap();
const shot = name => p.screenshot({ path: path.join(shots, name + '.png') });
const frames = () => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

try {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Server uji gagal dimulai');
    if (await fetch(base + '/api/health').then(r => r.ok, () => false)) break;
    await delay(100);
  }
  await p.route('**/api/app-update', route => route.fulfill({json: {}}));
  await p.goto(base);
  await p.getByLabel('Nama toko').fill('Toko simulasi');
  await p.getByLabel('Nama pemilik').fill('Operator Uji');
  await p.getByLabel('Username').fill('operator');
  await p.getByLabel('Kata sandi (min. 6)').fill(randomUUID());
  await tap('Siapkan toko');
  await id('sync-badge').waitFor();
  await p.goto(base + '/#/shift');
  await id('btn-buka-shift').tap();
  await id('expected').waitFor();
  await p.waitForSelector('.sync.ok');
  // v1.27: katalog masih kosong → pesan sinkron/belum ada produk tampil, tidak tertutup kartu Add-on
  await p.goto(base + '/#/kasir');
  await p.locator('.pos .empty').first().waitFor();
  assert.equal(await id('addon-card').count(), 0);
  // Data setempat di profil sementara Chromium. Tidak mengirim data ke toko.
  await p.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('kasir-buket');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['products', 'orders', 'staff', 'settings', 'meta'], 'readwrite');
    const put = (k, value) => tx.objectStore(k).put(value);
    const names = ['Round Bouquet · Cello', 'Boneka Jumbo · Cello', 'Hand Bouquet · Cello', 'Hand Bouquet · Jute', 'Bunga segar', 'Buket wisuda dengan nama dan varian sangat panjang'];
    for (let i = 0; i < 240; i++) put('products', { id: 'sim-' + String(i).padStart(3, '0'),
      name: names[i % names.length] + (i < names.length ? '' : ' ' + i), active: true, type: 'buket', cost: 10000,
      price: [75000, 505000, 25000, 180000, 150000, 85000][i % names.length] });
    for (let i = 0; i < 4; i++) {
      const time = new Date();
      time.setHours(10 + i, 30, 0, 0);
      put('orders', { id: 'sim-' + i, no: 'TEST-TK300' + i, fulfillment: 'ambil', due_at: time.toISOString(),
        created_at: time.toISOString(), items: [{ name: names[i], price: 75000, qty: 1, discount: 0 }],
        total: 75000, subtotal: 75000, paid: 0, production_status: 'antri', florist: '' });
    }
    put('staff', { id: 'test-person', name: 'Perangkai Simulasi', role: 'perangkai', active: true });
    const req = tx.objectStore('settings').get('toko');
    req.onsuccess = () => put('settings', { ...req.result, id: 'toko', payment_methods: ['Tunai', 'QRIS', 'Transfer', 'Debit', 'OVO', 'GoPay'] });
    put('meta', { k: 'device_config', v: { outletId: 'outlet-utama', printers: { kasir: { mode: 'none' }, produksi: { mode: 'none' } } } });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await p.goto(base + '/#/kasir');
  await p.reload();
  await p.waitForFunction(() => document.querySelectorAll('.pos [data-testid=product-card]').length === 240);
  assert.equal(await id('addon-card').count(), 1);
  await p.evaluate(() => document.fonts.ready);
  await id('due-alert').waitFor();
  const dims = await p.evaluate(() => {
    const grid = document.querySelector('.pos .grid');
    return { width: grid.clientWidth, columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      alertHeight: document.querySelector('.due-strip').offsetHeight, sidebar: document.querySelector('nav.side').offsetWidth };
  });
  console.log('Katalog 240 produk', dims);
  assert.ok(dims.columns >= 3 && dims.sidebar === 0 && dims.alertHeight <= 50);
  assert.doesNotMatch(await id('due-alert').innerText(), /TK300/);
  await shot('01-katalog');
  await tap('Buka menu');
  await tap('Sematkan');
  await p.reload();
  await p.waitForSelector('nav.side');
  await tap('Tutup menu');
  await id('cart-side').waitFor({ state: 'hidden' });
  await id('cart-open-wide').tap();
  await id('cart-empty').waitFor();
  const openWidth = await p.locator('.pos .grid').evaluate(el => el.clientWidth);
  assert.ok(openWidth < dims.width);
  await tap('Tutup keranjang');
  await id('cart-side').waitFor({ state: 'hidden' });
  await p.getByText('Boneka Jumbo · Cello', {exact: true}).tap();
  await id('btn-bayar').tap();
  await id('addon-open').tap();
  await shot('05-addon');
  await p.getByLabel('Cari add-on').fill('mawar');
  assert.equal(await id('addon-dekor').locator('button').count(), 1);
  await id('dekor-bungaBiasa').tap();
  await tap('Selesai');
  assert.match(await id('addon-total').innerText(), /15\.000/);
  assert.match(await id('total').innerText(), /520\.000/);
  await p.getByRole('radio', { name: 'Diantar' }).tap();
  assert.match(await id('addon-total').innerText(), /15\.000/);
  await p.getByRole('radio', { name: 'Ready' }).tap();
  assert.match(await id('total').innerText(), /520\.000/);
  await id('cust-name').fill('Simulasi');
  assert.equal(await id('cart-line').count(),0);
  await id('kembali-keranjang').tap();
  await id('cart-line').waitFor();
  await id('btn-bayar').tap();
  await id('pay-overview').waitFor();
  assert.equal(await id('cust-name').inputValue(), 'Simulasi');
  await shot('07-pay');
  await tap('Tutup keranjang');
  await id('cart-side').waitFor({ state: 'hidden' });
  await id('cart-open-wide').tap();
  assert.equal(await id('cust-name').inputValue(), 'Simulasi');
  await p.getByRole('radio', { name: 'Ambil nanti' }).tap();
  await tap('Tutup keranjang');
  await p.locator('.due-open').tap();
  assert.equal(await p.locator('.due-order').count(), 4);
  await id('due-hari').getByRole('link').tap();
  await p.getByRole('radio', { name: 'Hari ini', checked: true }).waitFor();
  await id('cart-side').waitFor({ state: 'hidden' });
  await tap('Buka menu');
  await p.locator('nav.side a[href="#/kasir"]').tap();
  await id('cart-open-wide').tap();
  await id('cust-name').waitFor();
  assert.equal(await id('cust-name').inputValue(), 'Simulasi');
  await id('cust-phone').focus();
  await p.setViewportSize({ width: 1100, height: 382 });
  await frames();
  const input = await id('cust-phone').boundingBox(), body = await p.locator('.cs-body').boundingBox();
  const save = await id('btn-simpan').boundingBox();
  console.log('Tinggi saat mengetik', { input, body, save });
  assert.ok(input.y >= body.y - 1 && input.y + input.height <= body.y + body.height + 1 && save.y + save.height <= 383);
  const totalBox = await p.locator('.pay-actions .row.total').boundingBox();
  const toolsBox = await p.locator('.pay-actions .btns').boundingBox();
  assert.ok(totalBox.x + totalBox.width <= toolsBox.x && toolsBox.x + toolsBox.width <= save.x, 'Tombol tidak menutupi total saat mengetik');
  await shot('02-keyboard');
  await p.setViewportSize({ width: 1100, height: 622 });
  await frames();
  await id('florists').locator('summary').tap();
  await p.getByLabel('Cari perangkai').fill('simu');
  await tap('Perangkai Simulasi');
  assert.equal(await id('dp-wajib').count(), 0);
  await p.getByRole('radio', { name: 'DP', exact: true }).tap();
  assert.match(await id('dp-wajib').innerText(), /252\.500/);
  await tap('Metode lainnya');
  await tap('OVO');
  await id('dp-wajib').scrollIntoViewIfNeeded();
  await shot('03-dp');
  await p.getByRole('radio', { name: 'Lunas' }).tap();
  await tap('Tunai');
  assert.ok(await id('btn-simpan').isDisabled());
  await tap('Uang pas');
  assert.ok(await id('btn-simpan').isEnabled());
  await ctx.setOffline(true);
  await id('btn-simpan').evaluate(btn => { btn.click(); btn.click(); });
  await id('order-no').waitFor();
  const orders = await p.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('kasir-buket');
    req.onsuccess = () => {
      const count = req.result.transaction('orders').objectStore('orders').count();
      count.onsuccess = () => { resolve(count.result); req.result.close(); };
    };
  }));
  assert.equal(orders, 5);
  await ctx.setOffline(false);
  await id('btn-baru').tap();
  await id('cart-side').waitFor({ state: 'hidden' });
  console.log('OK Hari ini, draf, DP, metode lain, uang pas, dua ketukan offline menghasilkan satu pesanan');
  await p.goto(base + '/#/produk');
  await id('product-manage').tap();
  await id('btn-harga-addon').tap();
  await p.getByLabel('Tawarkan edelweiss per ikat').check();
  await p.getByLabel('Harga Edelweiss').fill('20000');
  const rpFits = await p.locator('.modal .money > span').evaluateAll(labels => labels.length > 10 && labels.every(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getClientRects().length === 1 && label.nextElementSibling.clientWidth > 50;
  }));
  assert.ok(rpFits);
  await id('addon-simpan').tap();
  await id('btn-produk-baru').tap();
  await id('produk-nama').fill('Buket Mawar dan Lily');
  await p.getByLabel('Harga jual', {exact: true}).fill('250000');
  await id('composition-options').locator('summary').tap();
  for (const [i, name, qty] of [[1, 'Mawar biasa', '10'], [2, 'Lily premium', '1']]) {
    await tap('Bahan');
    await p.getByLabel('Bahan ' + i, {exact:true}).fill(name);
    await p.getByLabel('Jumlah bahan ' + i).fill(qty);
  }
  await shot('06-buket');
  await id('btn-simpan-produk').tap();
  await id('btn-simpan-produk').waitFor({state: 'hidden'});
  await p.goto(base + '/#/kasir');
  await p.getByPlaceholder('Cari buket atau kode').fill('Buket Mawar dan Lily');
  await p.getByText('Buket Mawar dan Lily', {exact:true}).tap();
  await id('btn-bayar').tap();
  assert.match(await id('total').innerText(), /250\.000/);
  await id('addon-open').tap();
  await id('dekor-edelweiss').tap();
  await tap('Selesai');
  assert.match(await id('total').innerText(), /270\.000/);
  await tap('Uang pas');
  await id('btn-simpan').tap();
  await id('order-no').waitFor();
  await id('btn-baru').tap();
  console.log('OK Rp, komposisi, Ready, edelweiss dan harga saat pindah metode');
  const overflows = [];
  for (const [width, height] of [[1100,622],[688,1024],[390,800],[1023,622],[1024,622],[1280,800]]) {
    await p.setViewportSize({ width, height });
    for (const page of ['kasir','produksi','riwayat','ucapan','pelanggan','produk','shift','laporan','kalender','pengaturan']) {
      await p.goto(base + '/#/' + page);
      await p.locator('nav a[aria-current="page"][href="#/' + page + '"]').waitFor({state:'attached'});
      await frames();
      const extra = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (extra > 1) overflows.push({ width, page, extra });
      if (page === 'kasir' && width === 688) await shot('04-potret');
    }
    console.log('10 halaman', width, height);
  }
  console.log('Overflow', JSON.stringify(overflows), 'Errors', errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(overflows, []);
  console.log('Uji tablet lulus');
} catch (error) {
  await shot('gagal').catch(() => {});
  console.error(errors);
  throw error;
} finally {
  await browser.close();
  if (server.exitCode === null) { const stopped = once(server, 'exit'); server.kill(); await stopped; }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
