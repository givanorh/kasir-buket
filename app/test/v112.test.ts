// v1.12: daftar harga varian (Excel), aturan harga (plastik, add-on, uang dari toko, sewa), pemilih bertingkat, parser pesan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseXlsxGrid } from '../src/lib/sheet.ts';
import { cascade, catalogItem, isSellable, optionLabel, parsePriceList, priceItem, productsFromRows, rentalDueBack, rentalFee, rentalFines, rentalKampus } from '../src/lib/catalog.ts';
import { narrow, parseOrder } from '../src/lib/parse-order.ts';
import { minDownPayment } from '../src/lib/calc.ts';
import { buildStruk, buildTiket } from '../src/lib/print/receipts.ts';
import { layout } from '../src/lib/print/escpos.ts';
import type { Order } from '../src/lib/types.ts';

const buf = fs.readFileSync(new URL('./fixtures/varian-buket.xlsx', import.meta.url));
const grid = await parseXlsxGrid(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const { rows, warnings } = parsePriceList(grid);
const { products, categories } = productsFromRows(rows, '2612');
const P = (re: RegExp) => { const f = products.filter((p) => re.test(p.name)); assert.equal(f.length, 1, `${re} → ${f.map((x) => x.name).join(', ')}`); return f[0]; };

test('Excel daftar harga: 69 SKU, sel gabungan, sub-judul lembar uang, Gratis, ID deterministik', () => {
  assert.deepEqual(warnings, []);
  assert.equal(products.length, 69);
  assert.equal(new Set(products.map((p) => p.id)).size, 69);
  assert.deepEqual(categories.map((c) => c.name), ['Round Bouquet', 'Boneka Jumbo', 'Hand Bouquet', 'Selempang', 'Bingkai Foto', 'Papan Ucapan']);
  const count = (g: string) => products.filter((p) => p.catalog.group === g).length;
  assert.deepEqual([count('Round Bouquet · Cello'), count('Hand Bouquet · Cello'), count('Papan Ucapan · Bloombox')], [20, 18, 12]);
  // Money Flower & Uang dihitung per lembar
  assert.equal(P(/Money Flower 20 lembar/).catalog.satuan, 'lembar');
  assert.equal(P(/Cello Uang 40 lembar/).catalog.wajib[0].name, 'Bunga 6 Kuntum');
  // sel gabungan G37:H41 "Bunga 3 kuntum 15.000" berlaku untuk 10–30 lembar
  assert.deepEqual([P(/Hand Bouquet Cello Uang 25 lembar/).price, P(/Hand Bouquet Cello Uang 25 lembar/).catalog.wajib], [100000, [{ name: 'Bunga 3 kuntum', price: 0 }]], 'v1.20: 85.000 + bunga 15.000 dilebur ke harga');
  assert.deepEqual(P(/Cello Uang 50 lembar/).catalog.wajib, [{ name: 'Bunga 8 Kuntum', price: 0 }], '"Gratis" = 0');
  assert.equal(P(/Uang 20 lembar/i.test('') ? /x/ : /Cello Uang 20 lembar/).catalog.plastik, 0, 'buket uang tanpa plastik (sesuai Excel)');
  assert.equal(P(/Jilbab/).catalog.plastik_opsional, true);
  assert.ok(P(/\(Sewa\) Acrylic 50 x 80cm 2mm Biasa/).catalog.sewa);
  assert.match(P(/Jute Thumbelina 10 tangkai \+ Lace/).name, /\+ Lace$/);
  // impor ulang daftar yang sama → ID sama (tidak menggandakan)
  assert.deepEqual(productsFromRows(rows, '2612').products.map((p) => p.id), products.map((p) => p.id));
  assert.notEqual(productsFromRows(rows, '2701').products[0].id, products[0].id, 'versi baru → ID baru, harga lama tidak tertimpa');
});

test('aturan harga: plastik gratis ≤ 300.000 (harga dasar), add-on wajib tidak ditagih, opsional ditagih', () => {
  const unit = (re: RegExp, ch = {}) => { const p = P(re); return priceItem(p.catalog, p.price, ch).unit; };
  assert.equal(unit(/Bunga 20 tangkai/, { opsional: ['Edelweiss + Tile'] }), 300000, '250.000 + 50.000, plastik gratis');
  assert.equal(unit(/Bunga 25 tangkai/), 300000, 'tepat 300.000: plastik gratis');
  assert.equal(unit(/Bunga 30 tangkai/), 355000, '350.000 + plastik 5.000');
  assert.equal(unit(/Round Bouquet Cello Thumbelina 15/), 350000, '345.000 + plastik 5.000; Edelweiss wajib tidak ditagih');
  for (const [n, dasar] of [[10, 70000], [15, 80000], [20, 90000], [25, 100000], [30, 115000], [40, 180000], [50, 250000]] as const) assert.equal(unit(new RegExp(`Hand Bouquet Cello Uang ${n} lembar`)), dasar, `buket uang ${n} lembar sudah termasuk bunga = harga lama Kasir Pintar`);
  const th = P(/Round Bouquet Cello Thumbelina 15/);
  const r = priceItem(th.catalog, th.price);
  assert.deepEqual(r.parts.map((x) => [x.label, x.amount, x.show !== false]), [['Plastik', 5000, true]]);
  const b20 = P(/Bunga 20 tangkai/);
  assert.equal(priceItem(b20.catalog, b20.price).parts.find((x) => x.kind === 'plastik')!.show, false, 'plastik gratis tidak ditulis');
  const j = P(/Jilbab/);
  assert.deepEqual(priceItem(j.catalog, j.price).spec, ['Tanpa plastik']);
  assert.deepEqual(priceItem(j.catalog, j.price, { plastik: true }).spec, ['+ Plastik']);
});

test('uang dari toko: + lembar × pecahan (HPP) + 15.000; sewa: per 24 jam, kampus = tarif kampus + antar-jemput 30.000, ongkir pulang-pergi', () => {
  const u = P(/Cello Uang 30 lembar/);
  const r = priceItem(u.catalog, u.price, { uang: { sumber: 'toko', pecahan: 2000 } });
  assert.equal(r.unit, 115000 + 30 * 2000 + 15000);
  assert.equal(r.cost, 60000, 'nominal uang titipan masuk HPP');
  assert.deepEqual(r.spec, ['+ Bunga 3 kuntum', 'Uang dari toko: 30 lembar pecahan 2.000']);
  assert.deepEqual(priceItem(u.catalog, u.price, { uang: { sumber: 'pelanggan' } }).spec.slice(-1), ['Uang dari pelanggan: 30 lembar']);
  const sw = P(/\(Sewa\) Acrylic 50 x 80cm 2mm Biasa/);
  assert.equal(priceItem(sw.catalog, sw.price, { sewa: { hari: 1 } }).unit, 55000);
  assert.equal(priceItem(sw.catalog, sw.price, { sewa: { hari: 1, kampus: 'Almaksum' } }).unit, 85000, 'tanpa tarif kampus: harga dasar 55.000 + 30.000');
  assert.equal(priceItem(sw.catalog, sw.price, { sewa: { hari: 3, kampus: 'Unipal' } }).unit, 55000 * 3 + 30000);
  const it = catalogItem(sw, { sewa: { hari: 2, kampus: null } });
  assert.deepEqual(rentalDueBack('2026-12-05T03:00:00.000Z', [it]), { days: 2, due: '2026-12-07T03:00:00.000Z' });
  assert.equal(rentalKampus([it]), null);
  assert.equal(rentalFee(15000, null), 30000, 'antar + jemput');
  assert.equal(rentalFee(15000, 'Akbid'), 0);
  const f = rentalFines({ flowersLost: 3, tripodLost: true, boardLost: false, lateMs: 25 * 3600e3, perDay: 55000 });
  assert.deepEqual(f.lines.map((l) => l.amount), [30000, 100000, 110000]);
  assert.equal(f.total, 240000);
  assert.equal(rentalFines({ flowersLost: 3, tripodLost: false, boardLost: true, lateMs: 0, perDay: 55000 }).total, 400000, 'papan + bunga menggantikan denda bunga');
});

test('DP 50% memakai harga dasar ≥ 300.000; pemilih varian bertingkat; masa berlaku daftar harga', () => {
  const b25 = catalogItem(P(/Bunga 25 tangkai/));
  const b30 = catalogItem(P(/Bunga 30 tangkai/));
  const mf = catalogItem(P(/Money Flower 100 lembar/), { uang: { sumber: 'toko', pecahan: 5000 } });
  assert.equal(minDownPayment([b25]).min, 150000);
  assert.equal(minDownPayment([b30, catalogItem(P(/Hand Bouquet Cello Wisuda/))]).min, Math.ceil(355000 / 2));
  assert.equal(minDownPayment([mf]).min, Math.ceil((500000 + 5000 + 500000 + 15000) / 2), 'nilai baris termasuk uang dari toko');
  const bloom = products.filter((p) => p.catalog.group === 'Papan Ucapan · Bloombox');
  let c = cascade(bloom, []);
  assert.deepEqual(c.steps[0].options.map((o) => o.value), ['25 cm', '15cm']);
  assert.equal(c.product, null);
  c = cascade(bloom, ['15cm', 'Cutting Sticker M', 'Full Bunga', '7 tangkai']);
  assert.equal(c.product?.price, 165000);
  const jute = products.filter((p) => p.catalog.group === 'Hand Bouquet · Jute');
  c = cascade(jute, ['Thumbelina', '10 tangkai']);
  assert.deepEqual(c.steps[2].options.map((o) => o.value), ['', 'Lace'], 'pembeda tanpa/dengan Lace');
  assert.deepEqual(c.steps[2].options.map((o) => optionLabel(o.value, c.steps[2].options)), ['Tanpa Lace', 'Lace']);
  assert.equal(isSellable({ valid_from: '2026-12-01T00:00:00Z' }, '2026-11-30T23:00:00Z'), false);
  assert.equal(isSellable({ valid_until: '2026-12-01T00:00:00Z' }, '2026-12-01T00:00:00Z'), false);
  assert.equal(isSellable({ valid_until: '2026-12-01T00:00:00Z' }, '2026-11-30T00:00:00Z'), true);
});

test('parser pesan pelanggan: sinonim, jumlah, add-on, pertanyaan pembeda', () => {
  const one = (q: string) => { const r = parseOrder(q, products); assert.equal(r.candidates.length, 1, `${q} → ${r.candidates.map((x) => x.name).join(' | ')}`); return r; };
  let r = one('round bouquet 20 tangkai pakai edelweiss tile');
  assert.match(r.candidates[0].name, /Bunga 20 tangkai/);
  assert.deepEqual(r.choice.opsional, ['Edelweiss + Tile']);
  assert.match(one('buket goni tumbelina pakai renda').candidates[0].name, /Jute Thumbelina 10 tangkai \+ Lace/);
  assert.match(one('buket kupu kupu thumbelina').candidates[0].name, /Butterfly/);
  r = one('hand bouquet uang 30 lembar uang dari toko pecahan 2rb');
  assert.deepEqual(r.choice.uang, { sumber: 'toko', pecahan: 2000 });
  r = one('sewa akrilik biasa 2 hari almaksum');
  assert.deepEqual(r.choice.sewa, { hari: 2, kampus: 'Almaksum' });
  assert.equal(one('2 buket snack').qty, 2);
  r = parseOrder('buket uang 20 lembar', products);
  assert.equal(r.candidates.length, 2);
  assert.deepEqual(r.ask, { level: -1, options: ['Round Bouquet · Cello', 'Hand Bouquet · Cello'] });
  assert.match(narrow(r.candidates, -1, 'Hand Bouquet · Cello')[0].name, /Cello Uang 20 lembar/);
  assert.equal(parseOrder('kue ulang tahun', products).candidates.length, 0);
});

test('struk merinci add-on (plastik gratis tidak ditulis); tiket memuat spesifikasi tanpa harga', () => {
  const items = [catalogItem(P(/Bunga 20 tangkai/), { opsional: ['Edelweiss + Tile'] }), catalogItem(P(/Cello Uang 20 lembar/), { uang: { sumber: 'toko', pecahan: 5000 } })];
  const total = items.reduce((s, i) => s + i.price, 0);
  const order = { id: 'o', no: '261205-KK001', outlet_id: 'outlet-utama', items, subtotal: total, item_discount: 0, order_discount: 0, extra_fee: 0, total, cost_total: 0, fulfillment: 'ambil', due_at: '2026-12-06T03:00:00Z', production_status: 'antri', created_at: '2026-12-05T03:00:00Z' } as Order;
  const struk = layout(buildStruk(order, [], undefined), 80).map((x) => x.text).join('\n');
  assert.match(struk, /\+ Edelweiss \+ Tile\s+50\.000/);
  assert.match(struk, /Harga dasar\s+250\.000/);
  assert.match(struk, /Jasa\s+90\.000/, 'v1.20: buket uang menulis Jasa, bukan Harga dasar');
  assert.doesNotMatch(struk, /Plastik/i);
  assert.match(struk, /Penyediaan pecahan uang\s+15\.000/);
  const tiket = layout(buildTiket(order, undefined), 80).map((x) => x.text).join('\n');
  assert.match(tiket, /\+ Edelweiss \+ Tile/);
  assert.match(tiket, /Uang dari toko: 20 lembar pecahan 5\.000/);
  assert.doesNotMatch(tiket, /Rp|300\.000|250\.000/);
});
