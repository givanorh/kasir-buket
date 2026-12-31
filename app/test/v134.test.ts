// v1.34: ukuran huruf ucapan papan bisa diatur; baris lebih panjang dari A4 dipotong di antara kata.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A4, gantiPapan, muatPapan, PAPAN, sebesarMungkin, tataPapan, tinggiKapital, ukuranDari, ukuranOtomatis, ukuranSendiri, UTUH_AWAL, type Papan, type Tata } from '../src/lib/papan';

const L: Record<string, number> = { bevan: 0.62, kaushan: 0.45, pacifico: 0.47, playfair: 0.55, vibes: 0.4, cinzel: 0.65 };
const ukur = (f: string, t: string) => ({ w: t.length * L[f], a: t === 'x' ? 0.5 : 0.75, d: 0.2 });
const pak: Papan = { ...UTUH_AWAL, ucapan: 'Selamat', acara: 'Rumah baru', nama: 'Rumah baru', komentar: 'Semoga menjadi rumah yang nyaman damai dan dilimpah rezeki yang berkah', dari: 'Bang Dedi kak Vicky', dari_sebaris: true, papan: '50x80' };
const cm = (t: Tata) => Object.fromEntries(Object.entries(tinggiKapital(t, ukur)).map(([k, v]) => [k, Math.round(v!) / 10]));
/** Semua potongan tercetak sekali, di dalam area cetak, tidak bertumpuk, dan bila disambung kembali menjadi barisnya. */
function periksa(t: Tata, ket: string) {
  assert.deepEqual(t.lembar.flat().map((l) => l.i).sort((a, b) => a - b), t.potongan.map((_, i) => i), ket);
  t.baris.forEach((b, i) => assert.equal(t.potongan.filter((x) => x.baris === i).map((x) => x.teks).join(' '), b.teks, ket));
  const [W, H] = t.mendatar ? [t.kertas.h, t.kertas.w] : [t.kertas.w, t.kertas.h];
  for (const l of t.lembar) for (const [n, a] of l.entries()) {
    assert.ok(a.x >= A4.tepi - 1e-6 && a.y >= A4.tepi - 1e-6 && a.x + a.w <= W - A4.tepi + 1e-6 && a.y + a.h <= H - A4.tepi + 1e-6, ket);
    for (const b of l.slice(0, n)) assert.ok(a.x >= b.x + b.w - 1e-6 || b.x >= a.x + a.w - 1e-6 || a.y >= b.y + b.h - 1e-6 || b.y >= a.y + a.h - 1e-6, ket);
  }
}

test('contoh toko (Pak Junaidi, 50 × 80 cm): kedua lembar terpakai dan tulisan selebar papan, tidak lagi ditahan panjang A4', () => {
  const t = tataPapan(pak, ukur)!;
  periksa(t, 'otomatis');
  assert.equal(t.lembar.length, 2);
  assert.ok(t.tumpuk.w > 0.9 * 0.92 * 500, `lebar ${t.tumpuk.w.toFixed(0)} mm`);
  assert.ok(t.potongan.length > t.baris.length, 'ada baris yang dipotong di antara kata');
  assert.ok(tataPapan({ ...pak, lembar: 3 }, ukur)!.lembar.length <= 3);
});

test('ukuran sendiri: tercetak sesuai angka, lembar mengikuti ukuran, tidak melebihi papan', () => {
  const p = { ...pak, tinggi_nama: 40, tinggi_acara: 30, tinggi_ucapan: 30, tinggi_komentar: 15, tinggi_dari: 15 }, t = tataPapan(p, ukur)!;
  assert.deepEqual([t.em, t.mentok, t.penuh], [1, {}, undefined]);
  assert.deepEqual(cm(t), { ucapan: 3, acara: 3, nama: 4, komentar: 1.5, dari: 1.5 });
  periksa(t, 'sendiri');
  const besar = tataPapan({ ...p, tinggi_acara: 50, tinggi_ucapan: 50, tinggi_komentar: 28 }, ukur)!;
  assert.ok(besar.lembar.length > t.lembar.length, 'huruf lebih besar = kertas lebih banyak');
  for (const papan of Object.keys(PAPAN) as (keyof typeof PAPAN)[]) for (const cara of ['potong', 'utuh'] as const) for (const f of [0.3, 1, 2.5, 10]) {
    const x = tataPapan({ ...p, papan, cara, ...Object.fromEntries(['nama', 'acara', 'ucapan', 'komentar', 'dari'].map((b) => [`tinggi_${b}`, (p as any)[`tinggi_${b}`] * f])) }, ukur)!;
    periksa(x, `${papan} ${cara} × ${f}`);
    assert.ok(muatPapan({ w: x.tumpuk.w * 0.999, h: x.tumpuk.h * 0.999 }, papan), `${papan} ${cara} × ${f}`);
  }
});

test('bagian yang mentok berhenti sendiri, bagian lain tetap sesuai permintaan', () => {
  const t = tataPapan({ ...pak, tinggi_nama: 40, tinggi_acara: 30, tinggi_ucapan: 30, tinggi_komentar: 15, tinggi_dari: 90 }, ukur)!;
  assert.equal(t.mentok!.dari, 'papan', 'From satu baris: selebar papan');
  assert.ok(cm(t).dari! < 9 && cm(t).nama === 4 && cm(t).ucapan === 3);
  assert.equal(tataPapan({ ...pak, tinggi_nama: 300 }, ukur)!.mentok!.nama, 'kata', 'satu kata tidak dipotong: paling panjang selebar A4');
});

test('bagian yang belum diatur mengikuti perbandingan bawaan; tulisan kecil selalu paling kecil', () => {
  const x = cm(tataPapan({ ...pak, tinggi_nama: 30 }, ukur)!);
  assert.ok(x.nama === 3 && x.acara! < x.nama! && x.ucapan! < x.acara! && x.dari! < x.ucapan!);
  const t = tataPapan({ ...pak, acara: 'Atas Rumah baru', dari_sebaris: undefined, tinggi_nama: 40, tinggi_komentar: 8 }, ukur)!, kecil = t.baris.filter((b) => b.kecil || b.peran === 'tanda');
  assert.equal(kecil.length, 3);
  assert.ok(Math.max(...kecil.map((b) => b.k)) < Math.min(...t.baris.filter((b) => !kecil.includes(b)).map((b) => b.k)));
});

test('sebesar mungkin, ganti papan, dan kembali ke otomatis', () => {
  for (const papan of Object.keys(PAPAN) as (keyof typeof PAPAN)[]) {
    const p = { ...pak, papan }, awal = tataPapan(p, ukur)!, x = tataPapan({ ...p, ...sebesarMungkin(p, awal, ukur) }, ukur)!;
    assert.ok(!x.penuh && !x.mentok!.nama && cm(x).nama! >= cm(awal).nama! - 0.1, `${papan}: ${cm(awal).nama} → ${cm(x).nama} cm`);
  }
  const s = { ...pak, ...ukuranDari(tataPapan(pak, ukur)!, ukur) }, k = gantiPapan(s, '25');
  assert.ok(ukuranSendiri(s) && !ukuranSendiri(pak));
  assert.ok(Math.abs(k.tinggi_nama! / k.tinggi_dari! - s.tinggi_nama! / s.tinggi_dari!) < 0.05 && k.tinggi_nama! < s.tinggi_nama! * 0.5, 'perbandingan tetap, ukuran menyesuaikan papan');
  assert.deepEqual(gantiPapan(pak, '25'), { ...pak, papan: '25' });
  assert.deepEqual(ukuranOtomatis(s), pak);
  assert.deepEqual(tataPapan(s, ukur)!.lembar.length, tataPapan(pak, ukur)!.lembar.length, 'pindah ke Atur sendiri tidak menambah kertas');
});
