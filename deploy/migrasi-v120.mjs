// Perubahan data daftar harga v1.20 (24 Des 2026). Jalankan SEKALI saat layanan kasir-buket berhenti (nomor urut ada di memori server):
//   node --disable-warning=ExperimentalWarning deploy/migrasi-v120.mjs <DATA_DIR>            → pratinjau, tanpa menulis
//   node --disable-warning=ExperimentalWarning deploy/migrasi-v120.mjs <DATA_DIR> --tulis    → cadangan lalu tulis
// Isi: (1) buket uang: harga bunga wajib dilebur ke harga; (2) Satin 435.000 diberi nama Satin Edelweiss;
// (3) Satin polos 5–50 tangkai; (4) produk Kertas Cello Kilat & Transparan; (5) tiga varian selempang bordir;
// (6) sewa akrilik: harga dasar = tujuan luar kampus, `sewa_kampus` + `antar_kampus` = Almaksum/Akbid/Unipal. Aman diulang: yang sudah benar dilewati.
import { openDb, snapshot } from '../server/src/db.js';

const [dir, mode] = process.argv.slice(2);
if (!dir) { console.error('DATA_DIR wajib diisi'); process.exit(2); }
const SATIN = { 5: 80000, 10: 150000, 15: 230000, 20: 320000, 25: 380000, 30: 450000, 35: 550000, 40: 640000, 45: 720000, 50: 800000 };
/** varian lama → [varian baru, harga]; varian lama kosong = SKU baru */
const SELEMPANG = [['Beludru Velvet', 'Beludru Velvet Bordir', 100000], ['Satin', 'Satin Bordir Biasa', 130000], [null, 'Satin Bordir Premium', 150000]];
/** sewa akrilik: [pola varian, luar kampus, kampus]; selisih Cutting Sticker − Biasa tetap 55.000 (110.000 − 55.000) */
const SEWA = [[/Cutting Sticker/i, 120000, 105000], [/Biasa/i, 65000, 50000]];
const ANTAR_KAMPUS = 30000;
const CELLO = [['prd-cello-kilat', 'Kertas Cello Kilat', 7000], ['prd-cello-transparan', 'Kertas Cello Transparan', 6000]];
/** Sama dengan fnv() di app/src/lib/catalog.ts agar ID cocok dengan impor daftar harga. */
export const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };

const store = openDb(dir);
const { db } = store;
const get = (c, id) => { const r = db.prepare('SELECT data FROM records WHERE c = ? AND id = ? AND del = 0').get(c, id); return r ? JSON.parse(r.data) : null; };
const now = new Date().toISOString();
const live = db.prepare("SELECT data FROM records WHERE c = 'products' AND del = 0").all().map((r) => JSON.parse(r.data))
  .filter((p) => p.catalog && !p.deleted && p.active !== false && !(p.valid_until && now >= p.valid_until));
const plan = [];
const add = (c, id, patch, note) => plan.push({ c, id, patch, note });
const rp = (n) => n.toLocaleString('id-ID');

for (const p of live.filter((x) => x.catalog.uang)) {
  const w = (p.catalog.wajib || []).reduce((s, a) => s + a.price, 0);
  if (w) add('products', p.id, { price: p.price + w, catalog: { ...p.catalog, wajib: p.catalog.wajib.map((a) => ({ ...a, price: 0 })) } }, `${p.name}: ${rp(p.price)} + bunga ${rp(w)} = ${rp(p.price + w)}`);
}
const old = live.find((p) => p.catalog.group === 'Round Bouquet · Cello' && p.catalog.varian === 'Satin' && p.price === 435000);
const base = old || live.find((p) => p.catalog.group === 'Round Bouquet · Cello' && p.catalog.varian === 'Satin Edelweiss');
if (!base) { console.error('Varian satin 435.000 tidak ditemukan, tidak ada yang ditulis'); process.exit(1); }
if (old) add('products', old.id, { name: 'Round Bouquet Cello Satin Edelweiss 10 tangkai', catalog: { ...old.catalog, varian: 'Satin Edelweiss', wajib: (old.catalog.wajib || []).map((a) => ({ ...a, price: 0 })) } }, `${old.name} ${rp(old.price)} → Satin Edelweiss 10 tangkai ${rp(old.price)}`);
const { list, group, jenis, bahan, plastik, row } = base.catalog;
Object.entries(SATIN).forEach(([n, price], i) => {
  const jumlah = Number(n);
  const id = `pl${list}-${fnv([jenis, bahan, 'Satin', jumlah].join('|') + '|')}`;
  if (get('products', id)) return;
  add('products', id, {
    name: `${jenis} ${bahan} Satin ${jumlah} tangkai`, price, cost: 0, type: 'buket', category_id: base.category_id, active: true, public: true, valid_from: null, valid_until: null, created_at: now,
    catalog: { list, group, jenis, bahan, varian: 'Satin', jumlah, satuan: 'tangkai', wajib: [], opsional: [], plastik, row: Math.round((row - 0.95 + i * 0.05) * 100) / 100 },
  }, `baru: ${jenis} ${bahan} Satin ${jumlah} tangkai ${rp(price)}`);
});
const sel = live.filter((p) => p.catalog.group === 'Selempang · Kain').sort((a, b) => a.catalog.row - b.catalog.row);
for (const [lama, baru, price] of sel.length ? SELEMPANG : []) {
  const ada = sel.find((p) => p.catalog.varian === baru), src = lama && sel.find((p) => p.catalog.varian === lama);
  const name = `Selempang Kain ${baru}`;
  if (ada) { if (ada.price !== price) add('products', ada.id, { price }, `${ada.name}: ${rp(ada.price)} → ${rp(price)}`); continue; }
  if (src) { add('products', src.id, { name, price, catalog: { ...src.catalog, varian: baru } }, `${src.name} ${rp(src.price)} → ${name} ${rp(price)}`); continue; }
  const m = sel[sel.length - 1], c = m.catalog;
  add('products', `pl${c.list}-${fnv(['Selempang', 'Kain', baru, 0].join('|') + '|')}`, {
    name, price, cost: 0, type: 'buket', category_id: m.category_id, active: true, public: true, valid_from: null, valid_until: null, created_at: now,
    catalog: { ...c, varian: baru, row: Math.round((c.row + 0.05) * 100) / 100 },
  }, `baru: ${name} ${rp(price)}`);
}
for (const p of live.filter((x) => x.catalog.sewa && x.catalog.sewa_kampus === undefined)) {
  const [, price, kampus] = SEWA.find(([re]) => re.test(p.catalog.varian)) || [];
  if (price) add('products', p.id, { price, catalog: { ...p.catalog, sewa_kampus: kampus, antar_kampus: ANTAR_KAMPUS } }, `${p.name}: ${rp(p.price)} → luar kampus ${rp(price)} + ongkir × 2; kampus ${rp(kampus)} + ${rp(ANTAR_KAMPUS)} = ${rp(kampus + ANTAR_KAMPUS)}`);
}
if (!get('categories', 'cat-kertas')) add('categories', 'cat-kertas', { name: 'Kertas buket', sort: 200, created_at: now }, 'kategori baru: Kertas buket');
for (const [id, name, price] of CELLO) if (!get('products', id)) add('products', id, { name, price, cost: 0, type: 'addon', category_id: 'cat-kertas', active: true, created_at: now }, `baru: ${name} ${rp(price)}`);

for (const x of plan) console.log('-', x.note);
if (mode !== '--tulis') { console.log(`PRATINJAU: ${plan.length} perubahan, belum ditulis`); process.exit(0); }
if (!plan.length) { console.log('Tidak ada yang perlu diubah'); process.exit(0); }
console.log('cadangan:', snapshot(store, dir, 'migrasi-v120'));
const up = db.prepare('INSERT INTO records (c, id, data, seq, del, updated_at, updated_by) VALUES (?, ?, ?, ?, 0, ?, NULL) ON CONFLICT(c, id) DO UPDATE SET data = excluded.data, seq = excluded.seq, del = 0, updated_at = excluded.updated_at');
store.tx(() => { for (const { c, id, patch } of plan) up.run(c, id, JSON.stringify({ ...(get(c, id) || {}), ...patch, id, updated_at: now, updated_by: null }), ++store.state.seq, now); });
console.log(`DITULIS: ${plan.length} perubahan, nomor urut terakhir ${store.state.seq}`);
