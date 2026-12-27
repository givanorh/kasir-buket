import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coordsFromText, expandMapsUrl, roadDistanceKm, placeQueryFromUrl, geocodeQueries, geocodeNear, haversineKm, orsDistanceKm } from '../src/geo.js';

const resp = (status, { location, body = '', json } = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (k) => (k.toLowerCase() === 'location' ? location || null : null) },
  text: async () => body, json: async () => json,
});

// Kasus nyata 17 Des 2026: link pelanggan "Ridho Store" (pin 3.7504337, 98.4619406). Redirect server berakhir di
// /maps/place/<alamat>/data=!4m2!3m1!1s<ftid> TANPA koordinat; isi halaman hanya memuat tengah peta menurut IP
// pengambil (dari IP Stabat 3.7388288, 98.435072; dari VPS ribuan km). Kode lama memakai angka itu → ongkir Rp 5,7 juta.
const RIDHO_PLACE = 'https://www.google.com/maps/place/Ridho+Store,+Jl.+Jend.+Sudirman+No.38,+Perdamaian,+Kec.+Stabat,+Kabupaten+Langkat,+Sumatera+Utara+20811/data=!4m2!3m1!1s0x30372b0030871ead:0xd482143ea8610362!18m1!1e1?utm_source=mstt_1&entry=gps&g_st=ac';
const RIDHO_FULL = 'https://www.google.com/maps/place/Ridho+Store/@3.7504337,98.4619406,1427m/data=!3m1!1e3!4m6!3m5!1s0x30372b0030871ead:0xd482143ea8610362!8m2!3d3.7504337!4d98.4619406!16s%2Fg%2F11vr9hgntk?entry=ttu';

test('v1.17: link tempat tanpa pin TIDAK memakai tengah peta (APP_INITIALIZATION_STATE / staticmap) dari isi halaman', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (url.startsWith('https://maps.app.goo.gl/')) return resp(302, { location: RIDHO_PLACE });
    return resp(200, { body: '<html>;window.APP_INITIALIZATION_STATE=[[[31850.6,106.8456,-6.2088]]];<meta content="https://maps.google.com/maps/api/staticmap?center=-6.2088%2C106.8456">' });
  };
  const r = await expandMapsUrl('https://maps.app.goo.gl/g2Tgz6knTepJDx2J8?g_st=ac', fake);
  assert.equal(r.lat, undefined, 'tidak boleh ada koordinat tebakan');
  assert.equal(r.query, 'Ridho Store, Jl. Jend. Sudirman No.38, Perdamaian, Kec. Stabat, Kabupaten Langkat, Sumatera Utara 20811');
  assert.equal(calls.length, 1, 'halaman tempat tidak perlu diambil');
});

test('v1.17: URL lengkap dari bilah alamat (setelah JavaScript Google) memberi pin tepat; "@" tengah peta diabaikan', async () => {
  const r = await expandMapsUrl(RIDHO_FULL, async () => { throw new Error('tidak boleh dipanggil'); });
  assert.deepEqual([r.lat, r.lng], [3.7504337, 98.4619406]);
  assert.equal(coordsFromText('https://www.google.com/maps/@3.75,98.44,15z'), null);
  assert.equal(coordsFromText(';window.APP_INITIALIZATION_STATE=[[[2345.6,98.4561,3.7623]]]'), null);
  assert.equal(placeQueryFromUrl('https://www.google.com/maps/search/Masjid+Raya+Stabat/'), 'Masjid Raya Stabat');
  assert.equal(placeQueryFromUrl('https://maps.google.com/?q=3.7,98.4'), null);
});

test('v1.17: kueri geocoding bertahap sampai kelurahan, tidak turun ke kecamatan/kabupaten saja', () => {
  assert.deepEqual(geocodeQueries('Ridho Store, Jl. Jend. Sudirman No.38, Perdamaian, Kec. Stabat, Kabupaten Langkat, Sumatera Utara 20811'), [
    'Ridho Store, Jl. Jend. Sudirman No.38, Perdamaian, Stabat, Kabupaten Langkat, Sumatera Utara',
    'Jl. Jend. Sudirman No.38, Perdamaian, Stabat, Kabupaten Langkat, Sumatera Utara',
    'Jl. Jend. Sudirman, Perdamaian, Stabat, Kabupaten Langkat, Sumatera Utara',
    'Perdamaian, Stabat, Kabupaten Langkat',
  ]);
});

test('v1.17: geocodeNear membuang hasil di luar radius dan jatuh ke tingkat kelurahan (data Nominatim 17 Des 2026)', async () => {
  const toko = { lat: 3.7553, lng: 98.4486 };
  const asked = [];
  const fake = async (u) => {
    asked.push(u);
    const q = decodeURIComponent(new URL(u).searchParams.get('q') || '');
    if (/^Ridho Store/.test(q)) return resp(200, { json: [{ lat: '-6.2088', lon: '106.8456', display_name: 'Jl. Sudirman, Jakarta' }] }); // nama jalan sama di kota lain
    if (/^Perdamaian, Stabat/.test(q)) return resp(200, { json: [{ lat: '3.7500355', lon: '98.4745477', display_name: 'Perdamaian, Stabat, Kabupaten Langkat' }] });
    return resp(200, { json: [] });
  };
  const g = await geocodeNear('Ridho Store, Jl. Jend. Sudirman No.38, Perdamaian, Kec. Stabat, Kabupaten Langkat, Sumatera Utara 20811', toko, { fetchFn: fake, pause: 0, radiusKm: 60 });
  assert.deepEqual([g.lat, g.lng, g.level, g.source], [3.7500355, 98.4745477, 3, 'nominatim']);
  assert.ok(asked.every((u) => /bounded=1/.test(u) && /viewbox=/.test(u)), 'pencarian dibatasi kotak sekitar toko');
  // selisih ke pin asli ≈ 1,40 km (tingkat kelurahan)
  assert.ok(Math.abs(haversineKm(g, { lat: 3.7504337, lng: 98.4619406 }) - 1.40) < 0.05);
  assert.equal(await geocodeNear('Jl. Tidak Ada, Antah Berantah', toko, { fetchFn: async () => resp(200, { json: [] }), pause: 0 }), null);
});

test('v1.17: geocodeNear memakai OpenRouteService lebih dulu bila ada kunci (lingkaran radius dari toko)', async () => {
  const asked = [];
  const fake = async (u, o) => {
    asked.push([u, o?.headers?.Authorization]);
    if (u.includes('/pelias/v1/search')) return resp(200, { json: { features: [{ geometry: { coordinates: [98.4619, 3.7504] }, properties: { layer: 'street', label: 'Jalan Sudirman, Stabat' } }] } });
    return resp(200, { json: [] });
  };
  const g = await geocodeNear('Jl. Sudirman, Stabat', { lat: 3.7553, lng: 98.4486 }, { fetchFn: fake, orsKey: 'k123', pause: 0 });
  assert.equal(g.source, 'ors');
  assert.ok(asked[0][0].startsWith('https://api.heigit.org/pelias/v1/search?text='), 'v1.25.1: alamat baru layanan geocoding');
  assert.match(asked[0][0], /boundary\.circle\.radius=60/);
  assert.equal(asked[0][1], 'k123');
});

test('v1.25.1: titik tengah kota dari OpenRouteService ditolak, lanjut ke Nominatim', async () => {
  const fake = async (u) => (u.includes('/pelias/') ? resp(200, { json: { features: [{ geometry: { coordinates: [98.45, 3.79] }, properties: { layer: 'locality', accuracy: 'centroid', label: 'Stabat, SU, Indonesia' } }] } })
    : resp(200, { json: [{ lat: '3.7600', lon: '98.4600', display_name: 'Jalan Proklamasi, Kwala Bingai, Stabat' }] }));
  const g = await geocodeNear('Jl. Proklamasi, Stabat, Langkat', { lat: 3.7553, lng: 98.4486 }, { fetchFn: fake, orsKey: 'k', pause: 0 });
  assert.deepEqual([g.source, g.label], ['nominatim', 'Jalan Proklamasi, Kwala Bingai, Stabat']);
});

test('link non-Google ditolak (mencegah server dipakai ke alamat lain)', async () => {
  await assert.rejects(expandMapsUrl('http://192.168.1.1/admin', async () => resp(200)), /Hanya link Google Maps/);
  await assert.rejects(expandMapsUrl('https://maps.app.goo.gl/x', async () => resp(302, { location: 'http://evil.example/' })), /Hanya link Google Maps/);
  await assert.rejects(expandMapsUrl('https://google.com.evil.example/maps', async () => resp(200)), /Hanya link Google Maps/);
  await assert.doesNotReject(expandMapsUrl('https://www.google.co.id/maps/place/Stabat/', async () => resp(200)));
});

test('koordinat langsung dari URL panjang tanpa permintaan jaringan', async () => {
  const r = await expandMapsUrl('https://www.google.com/maps/place/X/data=!3d3.75!4d98.44', async () => { throw new Error('tidak boleh dipanggil'); });
  assert.deepEqual([r.lat, r.lng], [3.75, 98.44]);
  assert.deepEqual(coordsFromText('https://maps.google.com/?q=loc:3.7,98.4'), { lat: 3.7, lng: 98.4 });
});

test('jarak jalan OSRM dalam km; galat layanan diteruskan', async () => {
  let asked = '';
  const km = await roadDistanceKm({ lat: 3.75, lng: 98.44 }, { lat: 3.76, lng: 98.46 }, { fetchFn: async (u) => { asked = u; return resp(200, { json: { code: 'Ok', routes: [{ distance: 7412.6 }] } }); } });
  assert.equal(km, 7.41);
  assert.match(asked, /driving\/98\.44,3\.75;98\.46,3\.76/);
  await assert.rejects(roadDistanceKm({ lat: 3.75, lng: 98.44 }, { lat: 3.76, lng: 98.46 }, { fetchFn: async () => resp(503) }), /503/);
});

test('v1.25.1: rute OpenRouteService memakai api.heigit.org (alamat lama ditutup, membalas 410)', async () => {
  let asked;
  const r = await orsDistanceKm({ lat: 3.75, lng: 98.44 }, { lat: 3.77, lng: 98.46 }, { key: 'k', fetchFn: async (u, o) => { asked = [u, o.headers.Authorization]; return resp(200, { json: { routes: [{ summary: { distance: 3230, duration: 360 } }] } }); } });
  assert.deepEqual(asked, ['https://api.heigit.org/openrouteservice/v2/directions/driving-car', 'k']);
  assert.deepEqual(r, { km: 3.23, minutes: 6 });
  await assert.rejects(orsDistanceKm({ lat: 3.75, lng: 98.44 }, { lat: 3.77, lng: 98.46 }, { key: 'k', fetchFn: async () => resp(410) }), /410/);
});
