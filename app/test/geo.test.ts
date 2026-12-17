import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coordsFromText, deliveryFee, haversineKm, mapsLink, olcDecode, olcEncode, olcRecover, parseLocalInput, plusCodeIn, routeCheck } from '../src/lib/geo';

const near = (a: number, b: number, eps = 1e-5) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('Plus Code: encode/decode sesuai contoh resmi Open Location Code', () => {
  assert.equal(olcEncode(47.365562, 8.524875), '8FVC9G8F+6X');
  const d = olcDecode('8FVC9G8F+6X');
  near(d.lat, 47.365562, 1e-4); near(d.lng, 8.524875, 1e-4);
  const r = olcRecover('9G8F+6X', { lat: 47.4, lng: 8.6 });
  near(r.lat, d.lat); near(r.lng, d.lng);
});

test('Plus Code pendek dipulihkan dekat toko (Stabat) dan dikenali di teks alamat', () => {
  const toko = { lat: 3.7536, lng: 98.4497 };
  const full = olcEncode(3.76921, 98.46012);
  const short = full.slice(4); // buang 4 karakter awal seperti di Google Maps
  assert.equal(plusCodeIn(`${short} Stabat, Kabupaten Langkat`), short);
  const p = parseLocalInput(`${short} Stabat, Kabupaten Langkat, Sumatera Utara`, toko)!;
  near(p.lat, 3.76921, 1e-3); near(p.lng, 98.46012, 1e-3);
  assert.equal(p.source, 'plus code');
});

test('link Google Maps: titik tempat diutamakan dari tengah peta', () => {
  const url = 'https://www.google.com/maps/place/Toko/@3.7500,98.4400,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d3.7612!4d98.4555?entry=ttu';
  assert.deepEqual(coordsFromText(url), { lat: 3.7612, lng: 98.4555 });
  assert.deepEqual(coordsFromText('https://maps.google.com/?q=3.761,98.455'), { lat: 3.761, lng: 98.455 });
  assert.deepEqual(coordsFromText('https://www.google.com/maps/search/?api=1&query=3.7612%2C98.4555'), { lat: 3.7612, lng: 98.4555 });
  assert.deepEqual(coordsFromText('3.761234, 98.455678'), { lat: 3.761234, lng: 98.455678 });
  assert.equal(coordsFromText('Jl. Proklamasi No. 212'), null);
  assert.deepEqual(coordsFromText(' 3.80, 98.50 '), { lat: 3.8, lng: 98.5 });
});

test('v1.17: "@" tengah peta dan halaman tanpa pin tidak dibaca sebagai titik; pengaman radius & rasio rute', () => {
  assert.equal(coordsFromText('https://www.google.com/maps/@3.7500,98.4400,17z'), null);
  assert.equal(coordsFromText('https://www.google.com/maps/place/Ridho+Store,+Jl.+Jend.+Sudirman+No.38/data=!4m2!3m1!1s0x30372b0030871ead:0xd482143ea8610362'), null);
  assert.deepEqual(coordsFromText('https://www.google.com/maps/place/Ridho+Store/@3.7504337,98.4619406,1427m/data=!3m1!1e3!4m6!3m5!8m2!3d3.7504337!4d98.4619406'), { lat: 3.7504337, lng: 98.4619406 });
  assert.equal(parseLocalInput('https://www.google.com/maps/@3.75,98.44,15z'), null);
  const toko = { lat: 3.7553, lng: 98.4486 };
  // kasus 17 Des 2026: titik di Jakarta, rute 1.912,3 km → ditolak sebelum rute dihitung
  const jkt = routeCheck(toko, { lat: -6.2088, lng: 106.8456 }, null, 60);
  assert.equal(jkt.ok, false);
  assert.ok(jkt.straightKm > 1400 && /di luar radius layanan 60 km/.test(jkt.reasons[0]));
  // Ridho Store: Δlat 0,00487° = 0,54 km, Δlng 0,01334° × 111,08 = 1,48 km → √(0,54² + 1,48²) ≈ 1,58 km; rute 2,4 km → aman
  const ok = routeCheck(toko, { lat: 3.7504337, lng: 98.4619406 }, 2.4, 60);
  assert.equal(ok.ok, true);
  near(ok.straightKm, 1.58, 0.01);
  // rute memutar: garis lurus 4 km, rute 20 km → konfirmasi
  const twist = routeCheck(toko, { lat: 3.7553, lng: 98.4846 }, 20, 60);
  assert.equal(twist.ok, false);
  assert.match(twist.reasons[0], /3 × garis lurus/);
  // rute > 1,5 × radius
  assert.match(routeCheck(toko, { lat: 3.7553 + 0.45, lng: 98.4486 }, 95, 60).reasons[0], /melebihi 90 km/);
  // jarak pendek: rasio besar tetapi < 5 km tidak dipermasalahkan
  assert.equal(routeCheck(toko, { lat: 3.7563, lng: 98.4486 }, 1.2, 60).ok, true);
  assert.equal(mapsLink({ lat: 3.7504337, lng: 98.4619406 }), 'https://www.google.com/maps?q=3.750434,98.461941');
});

test('jarak & ongkir: km × Rp 3.000, minimum Rp 15.000, dibulatkan ke atas Rp 1.000', () => {
  near(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 111.195, 1e-2);
  const r = { rate: 3000, min: 15000, round: 1000 };
  assert.deepEqual(deliveryFee(3.2, r), { kmBilled: 3.2, raw: 9600, fee: 15000, usedMin: true });
  assert.deepEqual(deliveryFee(7.41, r), { kmBilled: 7.5, raw: 22500, fee: 23000, usedMin: false });
  assert.deepEqual(deliveryFee(5, r), { kmBilled: 5, raw: 15000, fee: 15000, usedMin: false });
});
