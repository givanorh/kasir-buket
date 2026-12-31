// v1.28: ucapan papan: teks → baris → lembar A4 sepadat mungkin (boleh diputar), dan komposisi di papan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A4, bersihPapan, HURUF, layakCetak, muatPapan, PAPAN, PRESET, papanDari, pecah, rapat, ringkasPapan, susun, tampak, tataPapan, tegakkan, UTUH_AWAL, type Papan } from '../src/lib/papan';
import { priceItem, rapikanTujuan, sewaKe, skuKey, TUJUAN_SEWA, type CatalogInfo } from '../src/lib/catalog';
import { parseOrder } from '../src/lib/parse-order';
import { storeCfg } from '../src/lib/settings';
import type { Settings } from '../src/lib/types';

// ukuran huruf tiruan: lebar 0,55 em per huruf, naik 0,75 em, turun 0,2 em
const ukur = (_f: string, t: string) => ({ w: t.length * 0.55, a: 0.75, d: 0.2 });
const contoh: Papan = { ...UTUH_AWAL, ucapan: 'Selamat dan Sukses', acara: 'Atas Grand Opening', nama: 'Toko Sepatu Akira Sneakers', dari: 'Toko Zayyan Listrik Dan Elektronik', cara: 'potong', lembar: 2, papan: '50x80' };
const tumpang = (a: any, b: any) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

test('5 preset, 3 kombinasi huruf, tiap ucapan paling banyak 3 jenis huruf', () => {
  assert.equal(PRESET.length, 5);
  assert.equal(Object.keys(HURUF).length, 3);
  for (const id of Object.keys(HURUF)) assert.ok(new Set(tataPapan({ ...contoh, huruf: id as any }, ukur)!.baris.map((b) => b.font)).size <= 3);
});

test('pecah baris seimbang; baris buatan kasir dihormati; kata tidak pernah dipotong', () => {
  assert.deepEqual(pecah('Toko Sepatu Akira Sneakers', 2), ['Toko Sepatu', 'Akira Sneakers']);
  assert.deepEqual(pecah('Bapak\nSuryono Hadi', 3), ['Bapak', 'Suryono Hadi']);
  assert.equal(pecah('Suryono', 2), null);
});

test('susun: semua potongan di dalam lembar, tidak tumpang tindih, boleh diputar', () => {
  const r = [{ w: 280, h: 40 }, { w: 270, h: 50 }, { w: 190, h: 60 }, { w: 60, h: 100 }, { w: 90, h: 30 }];
  const s = susun(r, 204, 291, 1)!;
  assert.equal(s.length, 5);
  assert.ok(s.some((p) => p.putar), 'potongan 280 mm hanya muat bila diputar');
  for (const p of s) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 204 + 1e-6 && p.y + p.h <= 291 + 1e-6);
  for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) assert.ok(!(s[i].lembar === s[j].lembar && tumpang(s[i], s[j])));
  assert.equal(susun([{ w: 300, h: 40 }], 204, 291, 3), null);
});

test('contoh toko (Grand Opening) memenuhi 2 lembar A4, setiap bagian tercetak tepat sekali', () => {
  const t = tataPapan(contoh, ukur)!;
  assert.equal(t.lembar.length, 2);
  const teks = t.baris.map((b) => b.teks);
  assert.deepEqual([...teks].join(' '), 'Selamat dan Sukses Atas Grand Opening Toko Sepatu Akira Sneakers From: Toko Zayyan Listrik Dan Elektronik @buketstabatlangkat');
  assert.deepEqual(t.lembar.flatMap((l) => l.map((p) => p.i)).sort((a, b) => a - b), t.potongan.map((_, i) => i)); // v1.34: satu baris bisa beberapa potongan
  for (const l of t.lembar) for (const p of l) assert.ok(p.x >= A4.tepi - 1e-6 && p.y >= A4.tepi - 1e-6 && p.x + p.w <= A4.w - A4.tepi + 1e-6 && p.y + p.h <= A4.h - A4.tepi + 1e-6, 'di dalam area cetak printer');
  const isi = t.lembar.flat().reduce((s, p) => s + p.w * p.h, 0) / (2 * (A4.w - 2 * A4.tepi) * (A4.h - 2 * A4.tepi));
  assert.ok(isi > 0.6, `area terpakai ${(isi * 100).toFixed(0)}%`);
  assert.ok(tataPapan({ ...contoh, lembar: 1 }, ukur)!.em < t.em, 'lembar lebih banyak = huruf lebih besar');
  const tiga = tataPapan({ ...contoh, lembar: 3 }, ukur)!;
  assert.ok(tiga.em >= t.em - 1e-9 && (tiga.lembar.length < 3 || tiga.em > 1.05 * t.em), 'lembar ketiga hanya dipakai bila hurufnya membesar > 5%');
});

test('v1.28.1 urutan besar huruf: nama > jenis acara > ucapan > komentar = pemesan > tanda toko = "Atas" = "From:"', () => {
  const beda = (f: string, t: string) => ({ w: t.length * 0.5, a: (f === 'bevan' ? 0.7 : f === 'kaushan' ? 0.55 : 0.9) * (t === 'x' ? 0.6 : 1), d: 0.2 }); // jenis huruf dengan tinggi tampak berbeda
  for (const papan of Object.keys(PAPAN)) for (const acara of ['Atas Grand Opening', 'Atas Berpulangnya', 'On Your Graduation', '']) for (const huruf of Object.keys(HURUF)) for (const lembar of [1, 2]) {
    const t = tataPapan({ ...contoh, papan: papan as any, huruf: huruf as any, acara, lembar, komentar: 'Semoga makmur sejahtera langgeng selamanya' }, beda)!;
    const besar = (cocok: (b: any) => boolean) => t.baris.filter(cocok).map((b) => b.k * tampak(beda, b.font));
    const [nama, ac, uc, ko, da] = ['nama', 'acara', 'ucapan', 'komentar', 'dari'].map((r) => besar((b) => b.peran === r && !b.kecil)), kecil = besar((b) => b.kecil || b.peran === 'tanda');
    const urut = [nama, ac, uc, ko, kecil].filter((x) => x.length);
    urut.forEach((x, i) => { if (i) assert.ok(Math.max(...x) < Math.min(...urut[i - 1]), `${papan} ${acara} ${huruf}: ${urut.map((y) => y[0].toFixed(2))}`); });
    assert.ok(Math.max(...da) <= Math.min(...ko) + 1e-9 && Math.min(...da) > Math.max(...kecil));
    assert.ok(Math.max(...kecil) - Math.min(...kecil) < 1e-9, 'Atas, From:, dan tanda toko sama besar');
    assert.equal(t.baris.some((b) => b.teks === 'Atas'), acara.startsWith('Atas'));
    assert.match(t.baris.map((b) => b.teks).join(' '), /Sneakers Semoga makmur sejahtera langgeng selamanya From:/);
  }
});

test('tidak pernah lebih besar daripada papannya (15 cm, 25 cm, 50 × 80 cm)', () => {
  for (const id of Object.keys(PAPAN)) for (const cara of ['potong', 'utuh'] as const) {
    const t = tataPapan({ ...contoh, papan: id as any, cara, lembar: 3 }, ukur)!;
    assert.ok(muatPapan(t.tumpuk, id as any), `${id} ${cara}: ${t.tumpuk.w.toFixed(0)} × ${t.tumpuk.h.toFixed(0)} mm`);
    if (cara === 'utuh') assert.equal(t.lembar.length, 1);
  }
  assert.equal(tataPapan({ ...contoh, papan: '15', lembar: 3 }, ukur)!.lembar.length, 1, 'papan kecil tidak menghabiskan 3 lembar');
});

test('bagian kosong dilewati; semua kosong = tidak ada yang dicetak', () => {
  assert.deepEqual(tataPapan({ ...contoh, acara: '', dari: '', watermark: false }, ukur)!.baris.map((b) => b.peran).filter((x, i, a) => a.indexOf(x) === i), ['ucapan', 'nama']);
  assert.equal(tataPapan({ ...contoh, ucapan: '', acara: '', nama: '', dari: '' }, ukur), null);
});

test('ukuran papan dibaca dari nama barang; ringkasan dan pembersihan isian', () => {
  assert.equal(papanDari('Papan Ucapan Bloombox 25 cm Biasa XL Full Bunga 18 kuntum'), '25');
  assert.equal(papanDari('Papan Ucapan (Beli) Akrilik 15cm Biasa M'), '15');
  assert.equal(papanDari('Papan Ucapan (Sewa) Acrylic 50 x 80cm 2mm Biasa Full Bunga 10 kuntum'), '50x80');
  assert.equal(ringkasPapan(contoh), 'Selamat dan Sukses · Atas Grand Opening · Toko Sepatu Akira Sneakers · From: Toko Zayyan Listrik Dan Elektronik');
  assert.equal(bersihPapan({ ...contoh, nama: 'x'.repeat(400) }).nama.length, 160);
});

import { alasan, baca, kemampuan, OP, permintaan, pwg, T, urf } from '../src/lib/ipp';

test('IPP: permintaan dan jawaban bolak-balik, isi koleksi (media-col) tidak mengganggu', () => {
  const b = permintaan(OP.print, 7, { 'printer-uri': [T.uri, 'ipp://10.0.0.5/ipp/print'], 'document-format': [T.mime, 'image/pwg-raster'] },
    { copies: [T.int, 2], 'media-col': [T.col, { 'media-size': [T.col, { 'x-dimension': [T.int, 21000], 'y-dimension': [T.int, 29700] }], 'media-type': [T.key, 'stationery'] }], sides: [T.key, 'one-sided'] }, new Uint8Array([1, 2, 3]));
  const r = baca(b);
  assert.equal(r.status, OP.print);
  assert.deepEqual([r.a['printer-uri'], r.a.copies, r.a.sides, 'media-size' in r.a], [['ipp://10.0.0.5/ipp/print'], [2], ['one-sided'], false]);
  assert.deepEqual([...b.slice(-4)], [3, 1, 2, 3], 'data gambar tepat setelah penutup');
});

const buka = (b: Uint8Array, at: number, W: number, H: number, n: number) => { // pembaca pembanding, ditulis terpisah dari penulisnya
  const out: number[][] = [];
  while (out.length < H) {
    const ulang = b[at++] + 1; const l: number[] = [];
    while (l.length < W * n) { const c = b[at++]; if (c < 128) { for (let k = 0; k <= c; k++) l.push(...b.subarray(at, at + n)); at += n; } else { l.push(...b.subarray(at, at + (257 - c) * n)); at += (257 - c) * n; } }
    for (let k = 0; k < ulang; k++) out.push(l);
  }
  return { out, at };
};
test('raster PWG & URF: piksel kembali sama persis, transparan = putih, 300 → 600 dpi', () => {
  const w = 37, h = 21, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(i % 7 < 3 ? [0, 0, 0, 0] : [(i * 13) % 256, i % 5 ? 200 : 10, 90, 255], i * 4);
  for (const abu of [false, true]) for (const kali of [1, 2]) {
    const n = abu ? 1 : 3, p = pwg([{ w, h, data, abu }], 300 * kali, { w: 55, h: 91 }, kali);
    const r = buka(p, 4 + 1796, w * kali, h * kali, n);
    assert.equal(r.at, p.length);
    for (const y of [0, 5, h - 1]) for (const x of [0, 3, w - 1]) {
      const s = (y * w + x) * 4, c = data[s + 3] ? [...data.slice(s, s + 3)] : [255, 255, 255];
      assert.deepEqual(r.out[y * kali].slice(x * kali * n, x * kali * n + n), abu ? [Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2])] : c);
    }
    assert.deepEqual(buka(urf([{ w, h, data, abu }], 300, kali), 44, w * kali, h * kali, n).out, r.out);
  }
});

test('kemampuan printer AirPrint/Mopria dan pesan gangguan', () => {
  assert.deepEqual(kemampuan({ 'document-format-supported': ['image/urf', 'image/jpeg'], 'urf-supported': ['W8', 'SRGB24', 'RS600'], 'printer-make-and-model': ['Canon G500 series'] }), { nama: 'Canon G500 series', format: 'image/urf', dpi: 600, kertas: [], warna: true });
  assert.equal(kemampuan({ 'document-format-supported': ['image/pwg-raster'], 'pwg-raster-document-resolution-supported': [300, 600] })!.dpi, 300);
  assert.equal(kemampuan({ 'document-format-supported': ['application/pdf'] }), null);
  assert.equal(alasan(['media-empty-error']), 'Kertas habis atau belum terpasang');
  assert.equal(alasan(['none']), '');
});

test('tujuan sewa: Stabat Kota sama dengan kampus = tarif khusus + antar-jemput 30.000; tanpa tarif khusus = harga dasar; setelan menang atas data varian lama', () => {
  const c = { list: '2611', group: 'g', jenis: 'Papan Ucapan', bahan: '(Sewa) Acrylic', varian: 'Biasa', jumlah: 10, satuan: 'kuntum', wajib: [], opsional: [], plastik: 0, sewa: true, sewa_kampus: 50000, antar_kampus: 25000 } as unknown as CatalogInfo;
  const unit = (nama: string | null, hari = 1, daftar = TUJUAN_SEWA) => priceItem(c, 65000, { sewa: sewaKe(hari, nama, daftar) }, { kasir: true }).unit;
  assert.equal(unit('Stabat Kota'), 80000);
  assert.equal(unit('Hinai', 1, [{ nama: 'Hinai', antar: 30000, khusus: false }]), 95000);
  assert.equal(unit('Almaksum'), 80000);
  assert.equal(unit('Almaksum', 3), 180000, '3 × 50.000 + 30.000');
  assert.equal(unit(null), 65000);
  assert.equal(unit('Stabat Kota', 1, [{ nama: 'Stabat Kota', antar: 40000, khusus: true }]), 90000);
  assert.equal(unit('Sudah dihapus'), 65000);
  // harga sewa per tujuan dan per varian bisa diketik owner; kunci varian tetap berlaku setelah ganti versi daftar harga
  const p = { id: 'pl2611-abc', price: 65000, catalog: c }, baru = { ...p, id: 'pl2701-abc' }, lain = { ...p, id: 'pl2611-xyz' };
  const kota = [{ nama: 'Stabat Kota', antar: 35000, khusus: true, sewa: { [skuKey(p.id)]: 47000 } }];
  const total = (x: typeof p) => priceItem(x.catalog, x.price, { sewa: sewaKe(1, 'Stabat Kota', kota, x) }, { kasir: true });
  assert.deepEqual([total(p).unit, total(p).base, total(baru).unit, total(lain).unit], [82000, 47000, 82000, 85000]);
  assert.deepEqual(rapikanTujuan([{ ...kota[0], sewa: { abc: 47000.6 } }])[0].sewa, { abc: 47001 });
  assert.deepEqual(rapikanTujuan([{ nama: '  Stabat   Kota ', antar: 30000.4, khusus: false }, { nama: 'stabat kota', antar: 1, khusus: true }, { nama: ' ', antar: 5, khusus: false }]), [{ nama: 'Stabat Kota', antar: 30000, khusus: false }]);
  assert.deepEqual(storeCfg({ id: 'toko', delivery: { rate: 3500 } } as Settings).delivery.tujuan!.map((x) => x.nama), ['Almaksum', 'Akbid', 'Unipal', 'Stabat Kota'], 'setelan lama tanpa daftar tetap mendapat bawaan');
  assert.equal(parseOrder('sewa akrilik ke stabat kota', []).choice.sewa?.kampus, 'Stabat Kota');
});

test('v1.28.1 rapat: pita selebar kertas, tanpa tumpang tindih, jauh lebih pendek daripada susunan lama', () => {
  const r = [[111, 17], [93, 17], [103, 11], [83, 11], [56, 9], [52, 5], [18, 6], [16, 6]].map(([w, h]) => ({ w: w + 4, h: h + 4 })); // ukuran dari gambar toko, 28 Des 2026
  const a = rapat(r, 204, 291)!, batas = r.reduce((s, x) => s + x.w * x.h, 0) / 204;
  assert.equal(a.letak.length, r.length);
  for (const [n, p] of a.letak.entries()) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 204 + 1e-6 && p.y + p.h <= a.tinggi + 1e-6);
    for (const q of a.letak.slice(0, n)) assert.ok(!tumpang(p, q));
  }
  assert.ok(a.tinggi <= batas * 1.2, `pita ${a.tinggi.toFixed(0)} mm, batas teoretis ${batas.toFixed(0)} mm`);
  assert.deepEqual(rapat(r, 204, 291), a, 'hasil selalu sama untuk isian yang sama');
});

test('v1.28.1 kertas sisa: persegi panjang bebas potongan di semua ukuran papan, cara, dan jumlah lembar', () => {
  let ada = 0;
  for (const papan of Object.keys(PAPAN)) for (const cara of ['potong', 'utuh'] as const) for (const lembar of [1, 2, 3]) for (const latar of ['transparan', 't2'] as const) {
    const t = tataPapan({ ...contoh, papan: papan as any, cara, lembar, latar }, ukur)!, W = t.mendatar ? A4.h : A4.w, H = t.mendatar ? A4.w : A4.h;
    assert.equal(t.potong.length, t.lembar.length);
    t.lembar.forEach((l, n) => {
      for (const p of l) assert.ok(p.x >= A4.tepi - 1e-6 && p.y >= A4.tepi - 1e-6 && p.x + p.w <= W - A4.tepi + 1e-6 && p.y + p.h <= H - A4.tepi + 1e-6, 'di dalam area cetak');
      l.forEach((p, i) => l.slice(0, i).forEach((q) => assert.ok(!tumpang(p, q))));
      const s = t.potong[n];
      if (!s) return;
      ada++;
      assert.ok(layakCetak(s.sisa));
      assert.ok(l.every((p) => (s.arah === 'y' ? p.y + p.h : p.x + p.w) <= s.di - 2 + 1e-6), 'garis potong berjarak 2 mm dari potongan');
      assert.deepEqual(s.sisa, s.arah === 'y' ? tegakkan(W, H - s.di) : tegakkan(W - s.di, H));
    });
    if (cara === 'utuh' && latar === 't2' && papan !== '15') assert.deepEqual(t.potong, [null], 'latar penuh memakai seluruh lembar');
  }
  assert.ok(ada >= 12, `${ada} lembar menyisakan kertas utuh`);
  const kecil = tataPapan({ ...contoh, papan: '25', lembar: 1 }, ukur)!;
  assert.ok(kecil.potong[0]!.sisa.w * kecil.potong[0]!.sisa.h > 0.55 * A4.w * A4.h, `papan 25 cm: sisa utuh ${JSON.stringify(kecil.potong[0]!.sisa)}`);
});

test('v1.28.1 mencetak di kertas sisa: muat, huruf tidak mengecil bila cukup, bulat 15 cm utuh tidak dipaksakan', () => {
  const p = { ...contoh, papan: '25' as const, lembar: 2 }, a = tataPapan(p, ukur)!, k = a.potong[0]!.sisa, b = tataPapan(p, ukur, k)!;
  assert.deepEqual([b.lembar.length, b.kertas], [1, k]);
  assert.ok(b.em >= 0.98 * a.em);
  for (const l of b.lembar[0]) assert.ok(l.x + l.w <= k.w - A4.tepi + 1e-6 && l.y + l.h <= k.h - A4.tepi + 1e-6);
  // papan 15 cm: satu A4 dipakai berulang sampai habis, huruf tetap sama besar
  let kertas = { w: 210, h: 297 }, kali = 0;
  for (const awal = tataPapan({ ...p, papan: '15' }, ukur)!.em; kertas; kali++) { const x = tataPapan({ ...p, papan: '15' }, ukur, kertas); if (!x || x.em < 0.98 * awal) break; kertas = x.potong[0]?.sisa as any; }
  assert.ok(kali >= 4, `${kali} ucapan 15 cm dari satu A4`);
  assert.ok(tataPapan(p, ukur, { w: 60, h: 120 })!.em < 0.6 * a.em);
  assert.equal(tataPapan({ ...p, papan: '15', cara: 'utuh' }, ukur, { w: 140, h: 210 }), null);
  assert.deepEqual(tegakkan(210, 123.9), { w: 123, h: 210 });
  assert.ok(!layakCetak({ w: 50, h: 200 }) && !layakCetak({ w: 60, h: 80 }) && layakCetak({ w: 55, h: 89 }));
});
