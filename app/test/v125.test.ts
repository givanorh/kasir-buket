// v1.25: satu kartu per jenis buket (Hand Bouquet), bahan menjadi pilihan pertama.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { optionLabel, cardThumb, cascade, groupsOf, parsePriceList, pathOf, productsFromRows, type CatalogProduct } from '../src/lib/catalog';
import { parseXlsxGrid } from '../src/lib/sheet';
import { narrow, nextQuestion } from '../src/lib/parse-order';

const load = async () => {
  const b = fs.readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
  const grid = await parseXlsxGrid(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  return productsFromRows(parsePriceList(grid).rows, '2611').products as CatalogProduct[];
};

test('Hand Bouquet lima bahan menjadi satu kartu; jenis lain tidak berubah', async () => {
  const all = await load();
  const g = groupsOf(all);
  assert.deepEqual(g.map((x) => x.group), ['Round Bouquet · Cello', 'Boneka Jumbo · Cello', 'Hand Bouquet', 'Selempang · Kain', 'Bingkai Foto · Fiber/Kayu', 'Papan Ucapan'], 'v1.28: Papan Ucapan ikut satu kartu');
  const papan = g[5];
  assert.equal(papan.items.length, 12 + 4 + 2);
  const s = cascade(papan.items, []).steps[0];
  assert.deepEqual([s.title, ...s.options.map((o) => optionLabel(o.value, s.options))], ['Beli atau sewa', 'Bloombox', 'Beli papan akrilik', 'Sewa papan akrilik']);
  const hand = g[2];
  assert.equal(hand.items.length, 18 + 2 + 1 + 2 + 2);
  assert.equal(g.reduce((s, x) => s + x.items.length, 0), all.length, 'tidak ada SKU yang hilang');
  assert.equal(hand.min, Math.min(...hand.items.map((p) => p.price)));
});

test('pilihan: Bahan › Jenis buket › Jumlah kuntum › Pelengkap', async () => {
  const { items } = groupsOf(await load())[2];
  let r = cascade(items, []);
  assert.deepEqual([r.steps.length, r.steps[0].title, r.steps[0].show, r.product], [1, 'Bahan', true, null]);
  assert.deepEqual(r.steps[0].options.map((o) => o.value), ['Cello', 'Jute', 'Karton △ Butterfly', 'Karton ◯', 'Doff Texture']);
  r = cascade(items, ['Cello']);
  assert.equal(r.steps[1].title, 'Jenis buket');
  assert.ok(r.steps[1].options.some((o) => o.value === 'Matahari Kawat Bulu') && !r.steps[1].options.some((o) => o.value === 'Mawar'), 'hanya jenis milik bahan itu');
  r = cascade(items, ['Doff Texture']);
  assert.deepEqual(r.steps[1].options.map((o) => o.value), ['Thumbelina', 'Mawar']);
  // bahan dengan satu varian langsung jadi
  r = cascade(items, ['Karton △ Butterfly']);
  assert.equal(r.product?.catalog?.bahan, 'Karton △ Butterfly');
  assert.deepEqual(r.steps.filter((s) => s.show).map((s) => s.title), ['Bahan']);
  // pembeda Lace tetap bekerja, dan bahan diganti tidak membawa pilihan yang tidak ada
  r = cascade(items, ['Jute', 'Thumbelina', '10 kuntum', 'Lace']);
  assert.deepEqual([r.product?.catalog?.bahan, r.product?.catalog?.wajib[0]?.name, r.steps.at(-1)!.title], ['Jute', 'Lace', 'Pelengkap']);
});

test('setiap SKU dapat dicapai lewat jalurnya sendiri', async () => {
  for (const g of groupsOf(await load())) for (const p of g.items) assert.equal(cascade(g.items, pathOf(p, g.items)).product?.id, p.id, p.name);
});

test('/pesan: Hand Bouquet menanyakan bahan lebih dulu', async () => {
  const { items } = groupsOf(await load())[2];
  const q = nextQuestion(items)!;
  assert.equal(q.level, -1);
  assert.equal(q.options.length, 5);
  assert.ok(narrow(items, -1, 'Hand Bouquet · Jute').every((p) => p.catalog!.bahan === 'Jute'));
});

test('foto kartu gabungan: pilihan owner untuk kartu, lalu bahan pertama yang berfoto (bukan bahan lain yang kebetulan dipilih)', async () => {
  const { items } = groupsOf(await load())[2];
  const cello = items.find((p) => p.catalog!.bahan === 'Cello')!, jute = items.find((p) => p.catalog!.bahan === 'Jute')!;
  cello.photo = 'foto-cello'; jute.photo = 'foto-jute';
  const thumbs = { 'Hand Bouquet · Jute': jute.id };
  assert.equal(cardThumb(items, thumbs, 'Hand Bouquet').photo, 'foto-cello');
  assert.equal(cardThumb(items, { ...thumbs, 'Hand Bouquet': jute.id }, 'Hand Bouquet').photo, 'foto-jute');
  assert.equal(cardThumb(items.filter((p) => p.catalog!.bahan === 'Jute'), thumbs, 'Hand Bouquet · Jute').photo, 'foto-jute');
  cello.photo = undefined;
  assert.equal(cardThumb(items, thumbs, 'Hand Bouquet').photo, 'foto-jute');
});
