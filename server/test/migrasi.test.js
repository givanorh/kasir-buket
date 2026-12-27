// v1.24.3: skrip deploy/migrasi-v1243.mjs mengganti istilah tangkai → kuntum tanpa menyentuh harga, ID, foto, add-on wajib, dan transaksi.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';

test('migrasi istilah: pratinjau tidak menulis, tulis hanya mengubah istilah, aman diulang', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-mig-'));
  const s = openDb(dir);
  const put = (c, id, d) => s.db.prepare('INSERT INTO records (c, id, data, seq, del, updated_at) VALUES (?, ?, ?, ?, 0, ?)').run(c, id, JSON.stringify({ id, ...d }), ++s.state.seq, '2026-12-01');
  const cat = { satuan: 'tangkai', jumlah: 20, varian: 'Bunga', wajib: [{ name: 'Bunga 3 tangkai', price: 0 }], opsional: [{ name: 'Edelweiss', price: 50000, kasir: true }] };
  put('products', 'pl2612-a', { name: 'Round Bouquet Cello Bunga 20 tangkai', price: 250000, cost: 90000, photo: 'data:tangkai', catalog: cat, composition: [{ name: 'Mawar', qty: 10, unit: 'tangkai' }] });
  put('products', 'adn-1', { name: 'Edelweiss', price: 10000, unit: 'Tangkai' });
  put('products', 'pl2612-u', { name: 'Hand Bouquet Cello Uang 20 lembar', price: 90000, catalog: { satuan: 'lembar', jumlah: 20, varian: 'Uang', wajib: [], opsional: [] } });
  put('orders', 'o1', { items: [{ name: 'Round Bouquet Cello Bunga 20 tangkai', price: 250000 }] });
  const head = s.state.seq;
  s.db.close();
  const run = (...a) => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../../deploy/migrasi-v1243.mjs', import.meta.url)), dir, ...a], { encoding: 'utf8' });
  const read = () => { const x = openDb(dir); const m = Object.fromEntries(x.db.prepare('SELECT id, data, seq FROM records').all().map((r) => [r.id, { ...JSON.parse(r.data), seq: r.seq }])); x.db.close(); return m; };
  const before = read();
  assert.match(run(), /PRATINJAU: 2 rekaman/);
  assert.deepEqual(read(), before);
  assert.match(run('--tulis'), /DITULIS: 2 rekaman/);
  const after = read(), a = after['pl2612-a'];
  assert.deepEqual([a.name, a.price, a.cost, a.photo, a.catalog, a.composition], ['Round Bouquet Cello Bunga 20 kuntum', 250000, 90000, 'data:tangkai', { ...cat, satuan: 'kuntum' }, [{ name: 'Mawar', qty: 10, unit: 'kuntum' }]]);
  assert.equal(after['adn-1'].unit, 'Kuntum');
  assert.deepEqual([after['pl2612-u'], after.o1], [before['pl2612-u'], before.o1]);
  assert.deepEqual([a.seq, after['adn-1'].seq].sort(), [head + 1, head + 2], 'nomor urut naik agar semua perangkat menarik perubahan');
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
  assert.match(run('--tulis'), /Tidak ada yang perlu diubah/);
  fs.rmSync(dir, { recursive: true });
});
