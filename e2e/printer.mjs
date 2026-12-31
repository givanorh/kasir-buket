// v1.32.2: layar Printer di aplikasi Android (jembatan native tiruan) dan di browser, plus catatan ke log server.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-printer-')), base = 'http://127.0.0.1:8798';
const sv = spawn(process.execPath, ['server/src/index.js'], { stdio: 'ignore', env: { ...process.env, HOST: '127.0.0.1', PORT: '8798', DATA_DIR: DATA, STATIC_DIR: 'app/dist', GITHUB_API_URL: base } });
const br = await chromium.launch();
let n = 0;
const assert = (ok, m) => { if (!ok) throw new Error('GAGAL: ' + m); n++; console.log('• OK', m); };
const post = (p, b, t) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
const log = () => fs.readdirSync(DATA + '/logs').map((f) => fs.readFileSync(`${DATA}/logs/${f}`, 'utf8')).join('');
async function tunggu(f, ms = 8000) { for (let i = 0; i < ms / 100; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; }
/** Aplikasi Android tiruan: window.Capacitor + jembatan; `alat` = perangkat terpasang, `hasil` = jawaban printBluetooth. */
async function hp(native, ua) {
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, reducedMotion: 'reduce', ...(ua ? { userAgent: ua } : {}) });
  if (native) await ctx.addInitScript((base) => {
    window.__bt = { alat: [], enabled: true, galat: '', cetak: [], buka: 0 };
    window.androidBridge = { postMessage() {} };
    const m = ['listPaired', 'printBluetooth', 'openBluetoothSettings', 'keepAwake', 'printTcp'];
    window.Capacitor = { PluginHeaders: [{ name: 'ThermalPrinter', methods: m.map((name) => ({ name, rtype: 'promise' })) }],
      nativePromise: async (_p, name, o) => {
        const b = window.__bt;
        if (name === 'listPaired') return { devices: b.alat, enabled: b.enabled };
        if (name === 'openBluetoothSettings') { b.buka++; return {}; }
        if (name === 'printBluetooth') { await new Promise((r) => setTimeout(r, 400)); if (b.galat) throw new Error(b.galat); b.cetak.push(o); return { jejak: 'aman: tersambung' }; }
        return {};
      } };
  }, base);
  const p = await ctx.newPage(); p.setDefaultTimeout(9000);
  await p.goto(base);
  if (native) { const s = p.getByPlaceholder('https://'); await s.fill(base); await p.getByRole('button', { name: /Sambungkan|tersambung/ }).click(); }
  await p.getByLabel('Username').fill('putri'); await p.getByLabel('Kata sandi').fill('uji-lokal-123');
  await p.getByRole('button', { name: 'Masuk', exact: true }).click(); await p.getByTestId('sync-badge').waitFor();
  await p.goto(base + '/#/pengaturan'); await p.getByRole('radio', { name: 'Printer' }).click(); await p.getByTestId('printer-kasir').waitFor();
  return p;
}
try {
  await tunggu(() => fetch(base + '/api/health').then((r) => r.ok, () => false));
  await post('/api/setup', { storeName: 'Contoh', ownerName: 'Contoh', username: 'operator', password: 'uji-lokal-123' });
  const { token } = await post('/api/auth/login', { username: 'operator', password: 'uji-lokal-123' });
  await post('/api/users', { name: 'Putri', username: 'putri', password: 'uji-lokal-123', role: 'kasir', roles: ['kasir'] }, token);

  const a = await hp(true), k = a.getByTestId('printer-kasir'), cara = k.locator('select').first();
  assert(await cara.inputValue() === 'bluetooth' && !(await cara.locator('option').allInnerTexts()).some((t) => /Dialog/.test(t)), 'aplikasi Android: bawaan Bluetooth, tanpa pilihan "Dialog cetak sistem"');
  assert(/Belum ada printer yang dipasangkan/.test(await k.innerText()) && await a.getByTestId('tes-kasir').isDisabled(), 'belum ada printer: petunjuk memasangkan tampil, Tes cetak tidak bisa ditekan');
  await a.getByTestId('bt-buka-kasir').click();
  assert(await a.evaluate(() => window.__bt.buka) === 1, 'tombol "Pasangkan printer baru" membuka Bluetooth HP');
  await a.evaluate(() => { window.__bt.alat = [{ name: 'Galaxy Buds2', address: 'AA:00:00:00:00:01', type: 1 }, { name: 'RPP02N', address: 'BB:00:00:00:00:02', type: 3, printer: true }]; document.dispatchEvent(new Event('visibilitychange')); });
  assert(await tunggu(async () => await a.getByTestId('bt-kasir').inputValue() === 'BB:00:00:00:00:02'), 'kembali dari Bluetooth HP: daftar dibaca ulang dan satu-satunya printer dipilihkan');
  await a.getByTestId('tes-kasir').click();
  assert(/Menghubungi printer/.test(await a.getByTestId('tes-kasir').innerText()), 'selama menyambung tombol bertuliskan "Menghubungi printer…"');
  await a.getByTestId('tes-hasil').filter({ hasText: 'Terkirim ke printer' }).waitFor();
  const c = await a.evaluate(() => window.__bt.cetak);
  assert(c.length === 1 && c[0].address === 'BB:00:00:00:00:02' && Buffer.from(c[0].data, 'base64').length > 100, `data ESC/POS ${Buffer.from(c[0].data, 'base64').length} byte dikirim ke printer yang dipilih`);
  assert(await tunggu(() => /Cetak tes kasir \(bluetooth "RPP02N"\): terkirim/.test(log())), 'tes berhasil tercatat di log server');
  await a.evaluate(() => { window.__bt.galat = 'Printer tidak menjawab. Pastikan printer menyala. [aman: read failed (12 ms)]'; });
  await a.getByTestId('tes-kasir').click();
  await a.getByTestId('tes-hasil').filter({ hasText: 'Printer tidak menjawab' }).waitFor();
  assert(await tunggu(() => /WARN +\[aplikasi\] Cetak tes kasir \(bluetooth "RPP02N"\): Printer tidak menjawab/.test(log())) && !/BB:00/.test(log()), 'tes gagal: alasan tampil di layar dan tercatat di log server, tanpa alamat printer');
  await a.screenshot({ path: 'e2e/shots/printer-hp.png' });
  await a.evaluate(() => { window.__bt.enabled = false; document.dispatchEvent(new Event('visibilitychange')); });
  await k.getByText('Bluetooth HP mati').waitFor(); n++; console.log('• OK Bluetooth mati diberitahukan');

  const w = await hp(false, 'Mozilla/5.0 (Linux; Android 14; SM-G990E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36');
  assert(/tidak bisa tersambung ke printer Bluetooth/.test(await w.getByTestId('bt-web').innerText()) && await w.getByTestId('bt-web').getByRole('link').count() === 1, 'browser HP Android: penjelasan dan tautan aplikasi tampil');
  assert(await w.getByTestId('printer-kasir').locator('select').first().inputValue() === 'system', 'browser: cara cetak bawaan tidak berubah');
  await w.screenshot({ path: 'e2e/shots/printer-web.png' });
  console.log(`\nSEMUA UJI PRINTER LULUS (${n} pemeriksaan)`);
} finally { await br.close(); sv.kill(); fs.rmSync(DATA, { recursive: true, force: true }); }
