import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cmpVersion, decideOffer } from '../src/lib/update';

test('v1.18: bandingkan versi a.b.c (bukan urutan teks)', () => {
  assert.ok(cmpVersion('1.18.0', '1.17.0') > 0);
  assert.ok(cmpVersion('1.10.0', '1.9.9') > 0, '10 > 9 secara angka');
  assert.equal(cmpVersion('v1.17.0', '1.17.0'), 0);
  assert.ok(cmpVersion('1.17.0', '1.18.0') < 0);
  assert.ok(cmpVersion('rusak', '0.0.1') < 0);
});

test('v1.18: tawaran pembaruan APK hanya bila rilis lebih baru dan tautan APK dari github.com; web ditawari muat ulang bila server lebih baru', () => {
  const info = { server: '1.18.0', version: '1.18.0', apkUrl: 'https://github.com/givanorh/kasir-buket/releases/download/v1.18.0/kasir-buket-v1.18.0.apk', size: 4600000 };
  assert.deepEqual(decideOffer(info, '1.17.0', true), { kind: 'apk', version: '1.18.0', apkUrl: info.apkUrl, size: 4600000 });
  assert.equal(decideOffer(info, '1.18.0', true), null, 'sudah versi terbaru');
  assert.equal(decideOffer({ ...info, apkUrl: 'https://evil.example/x.apk' }, '1.17.0', true), null, 'tautan selain github.com ditolak');
  assert.deepEqual(decideOffer(info, '1.17.0', false), { kind: 'web', version: '1.18.0' });
  assert.equal(decideOffer({ ...info, server: '1.17.0' }, '1.17.0', false), null);
  assert.equal(decideOffer(null, '1.17.0', true), null);
});
