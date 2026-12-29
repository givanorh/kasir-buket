// v1.12: pengenal teks pesanan pelanggan (halaman /pesan) berbasis aturan, tanpa AI.
// Contoh: "buket uang 20 lembar pakai edelweiss" → kandidat SKU dari katalog + pilihan add-on.
// Bila kandidat > 1, `ask` berisi tingkat pembeda (jenis › bahan › varian › jumlah › add-on wajib) untuk ditanyakan lewat tombol.
import { levelsIn, levelsOf, TUJUAN_SEWA, unitLabel, unitOf, type CatalogProduct, type Choice } from './catalog';

const norm = (s: string) => ` ${s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9,.\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;

/** Sinonim → kata kanonik yang ada di nama katalog. */
const SYN: [RegExp, string][] = [
  [/\b(bulat|round|bunder)\b/g, 'round'],
  [/\b(genggam|tangan|hand)\b/g, 'hand'],
  [/\b(tumbelina|thumbelina|tumbellina|thumbelia)\b/g, 'thumbelina'],
  [/\b(duit|uang|money)\b/g, 'uang'],
  [/\b(lbr|lembar|lmbr)\b/g, 'lembar'],
  [/\b(tgk|tangkai|tkai|kuntum|batang)\b/g, 'kuntum'],
  [/\b(edelweis|edelwis|edelweiss|edelwiss)\b/g, 'edelweiss'],
  [/\b(renda|lace|les)\b/g, 'lace'],
  [/\b(goni|jute)\b/g, 'jute'],
  [/\b(kupu kupu|kupu2|kupukupu|butterfly|segitiga)\b/g, 'butterfly'],
  [/\b(lingkaran|bulatan)\b/g, 'lingkaran'],
  [/\b(snack|jajan|jajanan|makanan)\b/g, 'jajanan'],
  [/\b(hijab|kerudung|jilbab)\b/g, 'jilbab'],
  [/\b(detergen|deterjen|sabun)\b/g, 'sabun'],
  [/\b(beludru|velvet)\b/g, 'velvet'],
  [/\b(acrylic|akrilik|akrilic)\b/g, 'akrilik'],
  [/\b(bingkai|frame|pigura)\b/g, 'bingkai'],
  [/\b(selempang|sash)\b/g, 'selempang'],
  [/\b(cutting|cuting)\b/g, 'cutting'],
  [/\bal maksum\b/g, 'almaksum'],
  [/\b(kriwil|keriwil|kriwel|keriting|kriting)\b/g, 'kriwil'],
];

const STOP = new Set(['buket', 'bouquet', 'bucket', 'mau', 'pesan', 'ingin', 'saya', 'yang', 'pakai', 'dengan', 'dan', 'plus', 'tambah', 'isi', 'ya', 'kak', 'min', 'satu', 'buah', 'bunga', 'tolong', 'bisa', 'kah', 'harga', 'berapa', 'untuk']);

export function normalize(text: string): string {
  let t = norm(text);
  for (const [re, w] of SYN) t = t.replace(re, w);
  return t;
}

/** Kata kunci katalog per produk (dari jenis/bahan/varian). */
function keysOf(p: CatalogProduct): string {
  const c = p.catalog!;
  let k = normalize(`${c.jenis} ${c.bahan} ${c.varian}`);
  if (/karton ◯|karton o\b/i.test(c.bahan)) k += ' lingkaran ';
  if (/△/.test(c.bahan)) k += ' butterfly segitiga ';
  if (c.uang) k += ' uang ';
  if (c.sewa) k += ' sewa ';
  if (/beli/i.test(c.bahan)) k += ' beli ';
  return k;
}

export interface Parsed {
  candidates: CatalogProduct[];
  qty: number;
  jumlah?: number;
  choice: Choice;
  /** tingkat yang perlu ditanyakan (indeks levelsOf) beserta pilihannya; kosong bila sudah tunggal */
  ask?: { level: number; options: string[] };
  unknown: string[];
}

/** Pilihan pembeda pertama di antara kandidat (urut tingkat). */
export function nextQuestion(cands: CatalogProduct[]): { level: number; options: string[] } | undefined {
  if (cands.length < 2) return undefined;
  cands = [...cands].sort((a, b) => (a.catalog!.row ?? 0) - (b.catalog!.row ?? 0)); // urutan pilihan = urutan daftar harga
  const groups = [...new Set(cands.map((p) => p.catalog!.group))];
  if (groups.length > 1) return { level: -1, options: groups };
  const depth = Math.max(...cands.map((p) => levelsIn(p, cands).length));
  for (let k = 0; k < depth; k++) {
    const vals = [...new Set(cands.map((p) => levelsIn(p, cands)[k] ?? ''))];
    // ukuran (5 kuntum, 10 kuntum …) urut angka, sama dengan pemilih varian di Kasir
    if (vals.length > 1) return { level: k, options: vals.every((v) => /^\d+ (kuntum|lembar)$/.test(v)) ? vals.sort((a, b) => parseInt(a, 10) - parseInt(b, 10)) : vals };
  }
  return undefined;
}

/** Saring kandidat dengan jawaban tombol (`level` -1 = grup). */
export function narrow(cands: CatalogProduct[], level: number, value: string): CatalogProduct[] {
  return cands.filter((p) => (level < 0 ? p.catalog!.group === value : (levelsIn(p, cands)[level] ?? '') === value));
}

export function parseOrder(text: string, catalog: CatalogProduct[], tujuan: string[] = TUJUAN_SEWA.map((x) => x.nama)): Parsed {
  const t = normalize(text);
  const choice: Choice = {};
  // jumlah buket: "2x", "x2", "2 buket", "2 pcs"
  const qm = t.match(/\b(\d{1,2})\s*(x|pcs|buah|buket|bouquet)\b/) || t.match(/\bx\s*(\d{1,2})\b/);
  const qty = qm ? Math.max(1, Number(qm[1])) : 1;
  // kuntum / lembar
  const jm = t.match(/\b(\d{1,3})\s*(lembar)\b/) || t.match(/\b(\d{1,3})\s*(kuntum)\b/); // "uang 30 lembar + bunga 3 kuntum": ukuran = lembar
  const jumlah = jm ? Number(jm[1]) : undefined;
  // ukuran: 1,3 m / 1.5 meter / 25 cm / 15cm
  const um = t.match(/\b(\d)[,.](\d)\s*(m|meter)\b/);
  const cm = t.match(/\b(\d{2})\s*cm\b/);
  // add-on opsional
  // add-on berjumlah ("Bunga 3 kuntum") hanya cocok bila jumlahnya disebut, agar "3 kuntum" tidak ikut memilih "6 kuntum"
  const jumlahCocok = (name: string) => (normalize(name).match(/\b\d+ (kuntum|lembar)\b/g) || []).every((x) => t.includes(` ${x} `));
  const wantsAddon = (name: string) => jumlahCocok(name) && normalize(name).trim().split(' ').filter((w) => w.length > 2 && !STOP.has(w)).every((w) => t.includes(` ${w} `) || (w === 'tile' && /\btil[e]?\b/.test(t)));
  // uang dari toko + pecahan ("pecahan 2000", "2rb", "uang dari toko")
  if (/\b(dari toko|disediakan toko|uang toko|sediakan uang|toko sediakan)\b/.test(t)) {
    const pm = t.match(/\bpecahan\s*(\d+)\s*(rb|ribu|k)?\b/) || t.match(/\b(\d+)\s*(rb|ribu|k)\b/);
    const pec = pm ? Number(pm[1]) * (pm[2] ? 1000 : 1) : undefined;
    choice.uang = { sumber: 'toko', pecahan: pec && pec >= 1000 ? pec : undefined };
  }
  // sewa: hari & tujuan tetap
  if (/\bsewa\b/.test(t)) {
    const hm = t.match(/\b(\d{1,2})\s*(hari|x\s*24)\b/);
    const kampus = tujuan.find((k) => t.includes(norm(k))) || null;
    choice.sewa = { hari: hm ? Number(hm[1]) : 1, kampus };
  }
  if (/\b(pakai plastik|plus plastik|dengan plastik)\b/.test(t)) choice.plastik = true;

  // skor kandidat: setiap kata pesan yang muncul di kunci produk menambah skor; kata kunci jenis yang disebut wajib cocok
  const KNOWN = new Set(['kuntum', 'lembar', 'cm', 'm', 'meter', 'hari', 'pecahan', 'rb', 'ribu', 'toko', 'dari', 'disediakan', 'plastik', 'pcs', 'x', ...tujuan.flatMap((k) => norm(k).trim().split(' '))]);
  const words = t.trim().split(' ').filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+([.,]\d+)?$/.test(w) && !KNOWN.has(w));
  const unknown: string[] = [];
  let best: { p: CatalogProduct; score: number }[] = [];
  for (const p of catalog) {
    const k = keysOf(p);
    let score = 0;
    for (const w of words) if (k.includes(` ${w} `) || k.includes(` ${w}`)) score++;
    best.push({ p, score });
  }
  for (const w of words) if (!catalog.some((p) => keysOf(p).includes(` ${w}`)) && !catalog.some((p) => [...p.catalog!.opsional, ...p.catalog!.wajib].some((a) => normalize(a.name).includes(` ${w}`)))) unknown.push(w);
  const top = Math.max(0, ...best.map((b) => b.score));
  let cands = top > 0 ? best.filter((b) => b.score === top).map((b) => b.p) : [];
  // uang: buket uang tanpa kata "round" → Money Flower (round) dan Uang (hand) sama-sama kandidat
  const unit = jm?.[2] as 'kuntum' | 'lembar' | undefined;
  const fitsN = (p: CatalogProduct, n: number) => p.catalog!.jumlah === n && (!unit || unitOf(p.catalog!) === unit);
  if (jumlah !== undefined) {
    const exact = cands.filter((p) => fitsN(p, jumlah));
    if (exact.length) cands = exact;
    else if (!cands.length) cands = catalog.filter((p) => fitsN(p, jumlah));
  } else {
    // angka tanpa satuan ("uang 20") dipakai sebagai jumlah bila cocok dengan kandidat
    for (const m of t.matchAll(/\s(\d{1,3})(?=\s)(?!\s*(x|pcs|buah|buket|hari|cm|m|meter|mm|rb|ribu|k)\b)/g)) {
      const n = Number(m[1]);
      const f = cands.filter((p) => p.catalog!.jumlah === n);
      if (f.length) { cands = f; break; }
    }
  }
  if (um) { const v = `${um[1]},${um[2]}`; const f = cands.filter((p) => p.catalog!.varian.includes(v)); if (f.length) cands = f; }
  if (cm) { const f = cands.filter((p) => p.catalog!.varian.replace(/\s/g, '').includes(`${cm[1]}cm`)); if (f.length) cands = f; }
  // add-on opsional yang disebut
  const ops = new Set<string>();
  for (const p of cands) for (const a of p.catalog!.opsional) if (wantsAddon(a.name)) ops.add(a.name);
  if (ops.size) choice.opsional = [...ops];
  // add-on wajib yang disebut (mis. Lace) memilih varian kembar yang sesuai; tidak disebut → varian tanpa add-on itu
  const dupWajib = cands.filter((p) => p.catalog!.wajib.some((a) => wantsAddon(a.name)));
  if (dupWajib.length && dupWajib.length < cands.length) cands = dupWajib;
  else if (!dupWajib.length) {
    const keys = new Set(cands.map((p) => levelsOf(p).slice(0, -1).join('|')));
    if (keys.size < cands.length) cands = cands.filter((p) => !p.catalog!.wajib.length || !cands.some((o) => o !== p && levelsOf(o).slice(0, -1).join('|') === levelsOf(p).slice(0, -1).join('|') && !o.catalog!.wajib.length));
  }
  return { candidates: cands, qty, jumlah, choice, ask: nextQuestion(cands), unknown };
}

export const describe = (p: CatalogProduct) => `${p.name}${p.catalog && !p.catalog.jumlah && unitLabel(p.catalog) ? ` ${unitLabel(p.catalog)}` : ''}`;
