// v1.25.2: foto buket uang disimpan per ukuran; mengubah satu ukuran tidak mengubah atau menghapus foto ukuran lain.
import 'fake-indexeddb/auto';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../src/lib/db';
import { setSkuPhoto } from '../src/lib/photo';

(globalThis as any).window ??= { location: { origin: 'http://x' }, addEventListener() {}, dispatchEvent() {} };
const mk = (bahan: string, varian: string, jumlah: number, row: number, photo?: string): any => ({
  id: `${bahan}-${varian}-${jumlah}`, name: `${varian} ${jumlah}`, price: 1, active: true, ...(photo ? { photo } : {}),
  catalog: { list: '2611', group: `Hand Bouquet · ${bahan}`, jenis: 'Hand Bouquet', bahan, varian, jumlah, satuan: 'lembar', uang: true, wajib: [], opsional: [], plastik: 0, row },
});
afterEach(async () => { await db.products.clear(); await db.outbox.clear(); });
const foto = async () => Object.fromEntries((await db.products.toArray()).map((p) => [p.id, p.photo || '-']));

test('ubah foto 15 lembar: hanya 15 lembar yang berubah', async () => {
  const items = [mk('Cello', 'Uang', 10, 1, 'A'), mk('Cello', 'Uang', 15, 2, 'B'), mk('Cello', 'Uang', 20, 3)];
  await db.products.bulkPut(items);
  await setSkuPhoto(items[1].id, 'C');
  assert.deepEqual(await foto(), { 'Cello-Uang-10': 'A', 'Cello-Uang-15': 'C', 'Cello-Uang-20': '-' });
});

test('kartu gabungan: foto Uang di bahan lain tidak terhapus', async () => {
  const items = [mk('Cello', 'Uang', 10, 1, 'A'), mk('Jute', 'Uang', 10, 2, 'J')];
  await db.products.bulkPut(items);
  await setSkuPhoto(items[0].id, 'C');
  assert.equal((await foto())['Jute-Uang-10'], 'J');
});
