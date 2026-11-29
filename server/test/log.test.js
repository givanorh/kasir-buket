import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger, wibDate, oneLine } from '../src/log.js';

test('tanggal berkas mengikuti WIB (UTC+7): 17.30 UTC = 00.30 WIB hari berikutnya', () => {
  assert.equal(wibDate(new Date('2026-11-28T17:30:00Z')), '2026-11-29');
  assert.equal(wibDate(new Date('2026-11-28T16:59:59Z')), '2026-11-28');
});

test('satu baris per kejadian, retensi 30 hari, baca dengan saringan & batas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kblog-'));
  let t = new Date('2026-10-01T03:00:00Z');
  const log = createLogger(dir, { keepDays: 30, now: () => t });
  log.error('http', 'POST /api/x → 500', 'Error: rusak\n    at a (b.js:1)\n    at c');
  log.info('sync', 'Push tiara');
  assert.equal(fs.readFileSync(path.join(dir, 'logs', 'server-2026-10-01.log'), 'utf8').split('\n').filter(Boolean).length, 2);
  assert.ok(!oneLine('a\nb').includes('\n'));
  t = new Date('2026-11-01T03:00:00Z'); // 31 hari kemudian: berkas 1 Oktober dihapus saat baris pertama hari ini ditulis
  log.warn('login', 'Login gagal');
  assert.deepEqual(log.files().map((f) => f.date), ['2026-11-01']);
  for (let i = 0; i < 10; i++) log.info('sync', `baris ${i}`);
  assert.equal(log.read('2026-11-01', { limit: 3 }).length, 3);
  assert.match(log.read('2026-11-01', { limit: 3 })[2], /baris 9$/);
  assert.equal(log.read('2026-11-01', { level: 'WARN' }).length, 1);
  assert.deepEqual(log.read('2026-12-31'), []);
  assert.throws(() => log.read('../kasir'), /tidak valid/);
  fs.rmSync(dir, { recursive: true, force: true });
});
