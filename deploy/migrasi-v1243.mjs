// Istilah "tangkai" menjadi "kuntum" pada data katalog v1.24.3 (27 Des 2026). Jalankan saat layanan kasir-buket berhenti (nomor urut ada di memori server):
//   node --disable-warning=ExperimentalWarning deploy/migrasi-v1243.mjs <DATA_DIR>            → pratinjau, tanpa menulis
//   node --disable-warning=ExperimentalWarning deploy/migrasi-v1243.mjs <DATA_DIR> --tulis    → cadangan lalu tulis
// Diubah: produk (nama, deskripsi, satuan, isi per buket), kategori, dan pengaturan toko. ID, harga, jumlah, foto, varian, dan add-on wajib
// (keduanya pembentuk ID SKU) tidak disentuh. Riwayat transaksi & belanja tetap seperti saat dicatat. Aman diulang.
import { openDb, snapshot } from '../server/src/db.js';

const [dir, mode] = process.argv.slice(2);
if (!dir) { console.error('DATA_DIR wajib diisi'); process.exit(2); }
const LEWATI = new Set(['id', 'photo', 'sku', 'varian', 'wajib', 'group', 'jenis', 'bahan', 'created_by', 'updated_by']);
const RE = /tangkai/gi;
const kata = (m) => (m === 'TANGKAI' ? 'KUNTUM' : m[0] === 'T' ? 'Kuntum' : 'kuntum');
const ganti = (v, k) => {
  if (LEWATI.has(k)) return v;
  if (typeof v === 'string') return v.replace(RE, kata);
  if (Array.isArray(v)) return v.map((x) => ganti(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([a, x]) => [a, ganti(x, a)]));
  return v;
};

const store = openDb(dir);
const { db } = store;
const now = new Date().toISOString();
const plan = [];
for (const r of db.prepare("SELECT c, id, data FROM records WHERE c IN ('products', 'categories', 'settings') AND del = 0 ORDER BY c, id").all()) {
  const lama = JSON.parse(r.data);
  if (lama.deleted) continue;
  const baru = ganti(lama);
  if (JSON.stringify(baru) !== r.data && JSON.stringify(baru) !== JSON.stringify(lama)) plan.push({ c: r.c, id: r.id, lama, baru });
}
const harga = (xs) => xs.reduce((s, p) => s + (p.price || 0), 0);
for (const x of plan) console.log('-', x.c, x.id, '|', x.lama.name || '', x.lama.name === x.baru.name ? '(rincian saja)' : `→ ${x.baru.name}`);
const sisa = db.prepare("SELECT c, COUNT(*) n FROM records WHERE del = 0 AND lower(data) LIKE '%tangkai%' GROUP BY c ORDER BY c").all().map((x) => `${x.c} ${x.n}`).join(', ');
console.log(`Rekaman memuat "tangkai" sebelum diubah: ${sisa || 'tidak ada'}`);
console.log(`Jumlah harga produk yang berubah nama: ${harga(plan.map((x) => x.lama))} = ${harga(plan.map((x) => x.baru))}`);
if (mode !== '--tulis') { console.log(`PRATINJAU: ${plan.length} rekaman, belum ditulis`); process.exit(0); }
if (!plan.length) { console.log('Tidak ada yang perlu diubah'); process.exit(0); }
console.log('cadangan:', snapshot(store, dir, 'migrasi-v1243'));
const up = db.prepare('UPDATE records SET data = ?, seq = ?, updated_at = ?, updated_by = NULL WHERE c = ? AND id = ?');
store.tx(() => { for (const { c, id, baru } of plan) up.run(JSON.stringify({ ...baru, updated_at: now, updated_by: null }), ++store.state.seq, now, c, id); });
console.log(`DITULIS: ${plan.length} rekaman, nomor urut terakhir ${store.state.seq}`);
