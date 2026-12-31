// v1.33: letak "From:" dan jenis huruf per bagian di ucapan papan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bersihPapan, FONT, HURUF, hurufPapan, hurufSendiri, pakaiKombinasi, PAPAN, tataPapan, UTUH_AWAL, type Papan } from '../src/lib/papan';

const ukur = (_f: string, t: string) => ({ w: t.length * 0.55, a: 0.75, d: 0.2 });
const pak: Papan = { ...UTUH_AWAL, ucapan: 'Barakallah', acara: 'Atas Rumah Barunya', nama: 'Adikku\n(Armen dan Icha)', komentar: 'Semoga menjadi rumah yang nyaman', dari: 'Bang Dedi kak Vicke', papan: '25' };
const baris = (p: Papan) => tataPapan(p, ukur)!.baris;
const dari = (p: Papan) => baris(p).filter((b) => b.peran === 'dari').map((b) => b.teks);

test('semua kombinasi siap pakai: huruf pemesan = huruf nama yang punya acara', () => {
  for (const huruf of Object.keys(HURUF) as (keyof typeof HURUF)[]) {
    const h = hurufPapan({ huruf });
    assert.equal(h.dari, h.nama);
    assert.equal(h.komentar, h.acara);
    const bs = baris({ ...pak, huruf });
    assert.equal(new Set(bs.filter((b) => b.peran === 'nama' || b.peran === 'dari').map((b) => b.font)).size, 1);
  }
});

test('letak From: kecil di atas nama (bawaan) atau satu baris; Enter tetap memecah baris', () => {
  assert.equal(dari(pak)[0], 'From:');
  assert.ok(baris(pak).find((b) => b.teks === 'From:')!.kecil);
  for (const papan of Object.keys(PAPAN) as (keyof typeof PAPAN)[]) for (const cara of ['potong', 'utuh'] as const) assert.deepEqual(dari({ ...pak, papan, cara, dari_sebaris: true }), ['From: Bang Dedi kak Vicke'], `${papan} ${cara}`);
  assert.deepEqual(dari({ ...pak, dari_sebaris: true, dari: 'Bang Dedi\nkak Vicke' }), ['From: Bang Dedi', 'kak Vicke']);
  assert.deepEqual(dari({ ...pak, dari_sebaris: true, dari: ' ' }), [], 'pemesan kosong: tidak ada "From:" sendirian');
});

test('huruf pilihan sendiri per bagian; pemesan ikut nama sampai dipilih; isian rusak diabaikan', () => {
  const p: Papan = { ...pak, font_nama: 'playfair', font_ucapan: 'vibes' };
  assert.deepEqual(hurufPapan(p), { ucapan: 'vibes', acara: 'kaushan', nama: 'playfair', komentar: 'kaushan', dari: 'playfair' });
  assert.equal(hurufPapan({ ...p, font_dari: 'cinzel' }).dari, 'cinzel');
  assert.deepEqual([...new Set(baris(p).filter((b) => b.peran === 'nama' || b.peran === 'dari' || b.kecil || b.peran === 'tanda').map((b) => b.font))], ['playfair']);
  assert.deepEqual(hurufPapan({ huruf: 'x' as any, font_nama: 'comic' as any }), hurufPapan({ huruf: 'meriah' }));
  for (const f of Object.keys(FONT) as (keyof typeof FONT)[]) assert.ok(tataPapan({ ...pak, font_ucapan: f, font_acara: f, font_nama: f }, ukur));
});

test('kembali ke preset melepas semua pilihan sendiri dan tidak mengubah isian lain', () => {
  const p = { ...pak, dari_sebaris: true, font_nama: 'cinzel' as const, font_dari: 'vibes' as const }, x = pakaiKombinasi(p, 'elegan');
  assert.ok(hurufSendiri(p) && !hurufSendiri(x));
  assert.deepEqual(x, { ...pak, dari_sebaris: true, huruf: 'elegan' });
  assert.ok(p.font_nama, 'data asal tidak berubah');
  assert.deepEqual(Object.keys(bersihPapan(p)).filter((k) => k.startsWith('font_')), ['font_nama', 'font_dari']);
  assert.ok(Object.keys({ ...p, font_ucapan: 1, font_acara: 1, font_komentar: 1 }).length <= 24, 'server menyimpan paling banyak 24 kolom');
});
