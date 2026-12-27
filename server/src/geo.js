// Bantuan lokasi di sisi server: membuka link pendek Google Maps & menghitung jarak jalan (OSRM).
// Dijalankan di server karena browser/HP tidak bisa mengikuti redirect lintas domain (CORS).
const ALLOWED = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|((maps|www)\.)?google\.(com|co\.id|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2}))$/i;

const okLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90;
const okLng = (v) => Number.isFinite(v) && v >= -180 && v <= 180;

/**
 * Koordinat PIN di dalam teks/URL Google Maps. Hanya pola yang menunjuk titik tempat:
 * !3d<lat>!4d<lng> (titik tempat) dan parameter q/query/ll/destination/daddr berisi angka.
 * v1.17: pola "@lat,lng" (tengah tampilan peta) dan APP_INITIALIZATION_STATE TIDAK dipakai lagi.
 * Keduanya pusat tampilan peta yang ditentukan Google dari lokasi IP pengambil halaman,
 * sehingga dari VPS menghasilkan titik ratusan sampai ribuan km dari pelanggan.
 */
export function coordsFromText(text) {
  let s = String(text || '');
  try { s = decodeURIComponent(s); } catch { /* biarkan */ }
  const pats = [
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|sll|destination|daddr)=(?:loc:)?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
  ];
  for (const re of pats) {
    const m = s.match(re);
    if (!m) continue;
    const lat = Number(m[1]), lng = Number(m[2]);
    if (okLat(lat) && okLng(lng)) return { lat, lng };
  }
  return null;
}

/** Teks tempat/alamat di URL Google Maps tanpa koordinat: /maps/place/<teks>/, /maps/search/<teks>/, ?q=<teks>. */
export function placeQueryFromUrl(href) {
  let url;
  try { url = new URL(href); } catch { return null; }
  const dec = (t) => { try { return decodeURIComponent(t.replace(/\+/g, ' ')); } catch { return t.replace(/\+/g, ' '); } };
  const m = url.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/);
  let q = m ? dec(m[1]) : '';
  if (!q) q = dec(url.searchParams.get('q') || url.searchParams.get('query') || url.searchParams.get('daddr') || '');
  q = q.replace(/\s+/g, ' ').trim();
  if (!q || /^loc:/.test(q) || /^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(q)) return null;
  return q.slice(0, 300);
}

/**
 * Ikuti redirect link Google Maps (maks. 6 langkah), hanya ke domain Google.
 * Hasil: { url, lat, lng } bila URL memuat pin, atau { url, query } (teks tempat/alamat) bila tidak.
 * Isi halaman TIDAK dibaca: halaman tanpa JavaScript hanya memuat tengah peta menurut IP server.
 */
export async function expandMapsUrl(input, fetchFn = fetch) {
  let url;
  try { url = new URL(String(input).trim()); } catch { throw Object.assign(new Error('Link tidak valid'), { status: 400 }); }
  for (let hop = 0; hop < 6; hop++) {
    if (!['http:', 'https:'].includes(url.protocol) || !ALLOWED.test(url.hostname)) {
      throw Object.assign(new Error('Hanya link Google Maps yang didukung'), { status: 400 });
    }
    const direct = coordsFromText(url.href);
    if (direct) return { url: url.href, ...direct };
    if (/\/maps\/(place|search)\//.test(url.pathname) || (/\/maps/.test(url.pathname) && url.searchParams.get('q'))) {
      const query = placeQueryFromUrl(url.href);
      if (query) return { url: url.href, query };
    }
    const res = await fetchFn(url.href, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (KasirBuket)', 'Accept-Language': 'id' }, signal: AbortSignal.timeout(8000) });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue; }
    const query = placeQueryFromUrl(url.href);
    if (query) return { url: url.href, query };
    break;
  }
  throw Object.assign(new Error('Titik tidak ditemukan di link ini. Minta pelanggan mengirim "titik" (pin / bagikan lokasi) atau Plus Code.'), { status: 422 });
}

/** Jarak garis lurus (haversine), km. */
export function haversineKm(a, b) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Daftar kueri dari paling rinci ke paling kasar untuk teks Google Maps
 * "Ridho Store, Jl. Jend. Sudirman No.38, Perdamaian, Kec. Stabat, Kabupaten Langkat, Sumatera Utara 20811".
 * Data alamat OpenStreetMap di daerah sering hanya lengkap sampai kelurahan, jadi kueri dipendekkan bertahap.
 */
export function geocodeQueries(text) {
  const clean = (t) => t.replace(/\b(Kec\.|Kecamatan|Kel\.|Kelurahan|Desa|Kab\.)\s*/gi, '').replace(/\b\d{5}\b/g, '').replace(/\s+/g, ' ').trim();
  const parts = String(text || '').split(',').map((x) => clean(x)).filter(Boolean);
  const out = [];
  const add = (arr) => { const q = arr.filter(Boolean).join(', '); if (q && !out.includes(q)) out.push(q); };
  if (!parts.length) return out;
  add(parts);
  const isStreet = (t) => /^(jl\.?|jln\.?|jalan|gg\.?|gang|lr\.?|lorong|komplek|kompleks|perumahan|dusun|dsn\.?)\b/i.test(t);
  let i = parts.findIndex(isStreet);
  if (i > 0) add(parts.slice(i)); // tanpa nama tempat di depan
  if (i < 0) i = 0;
  const noNum = parts.map((t) => t.replace(/\s*(No\.?|Nomor)\s*\S+/i, '').trim());
  add(noNum.slice(i));
  // tanpa jalan: kelurahan, kecamatan, kabupaten
  const rest = parts.slice(i).filter((t) => !isStreet(t));
  // paling kasar = kelurahan/desa + kecamatan + kabupaten; tidak turun ke tingkat kecamatan/kabupaten saja (meleset belasan km)
  if (rest.length >= 2) add(rest.slice(0, 3));
  return out.slice(0, 4);
}

// v1.25.1: api.openrouteservice.org ditutup November 2026 (membalas 410); layanan dan kunci yang sama pindah ke api.heigit.org
export const ORS_BASE = 'https://api.heigit.org/openrouteservice';
export const ORS_GEOCODE = 'https://api.heigit.org/pelias/v1/search';
/** Hanya hasil setingkat jalan/tempat. Titik tengah kota/kecamatan ditolak: "Jl. Proklamasi, Stabat" menjadi 4,3 km, padahal 1,7 km. */
const FINE_LAYER = /^(address|street|intersection|venue|neighbourhood)$/;

/**
 * Geocoding alamat dalam lingkaran radius dari toko. OpenRouteService (bila ada kunci) lalu Nominatim.
 * Hasil di luar radius dibuang (nama jalan sama di kota lain). Tanpa hasil → null.
 */
export async function geocodeNear(text, ref, { fetchFn = fetch, orsKey, orsGeocode = ORS_GEOCODE, nominatimBase = 'https://nominatim.openstreetmap.org', radiusKm = 60, pause = 1100 } = {}) {
  if (!ref || !okLat(Number(ref.lat)) || !okLng(Number(ref.lng))) throw Object.assign(new Error('Lokasi toko belum diatur'), { status: 400 });
  const R = { lat: Number(ref.lat), lng: Number(ref.lng) };
  const qs = geocodeQueries(text);
  const near = (p) => p && okLat(p.lat) && okLng(p.lng) && haversineKm(R, p) <= radiusKm;
  const errors = [];
  for (let n = 0; n < qs.length; n++) {
    const q = qs[n];
    if (orsKey) {
      try {
        const u = `${orsGeocode}?text=${encodeURIComponent(q)}&boundary.country=IDN&boundary.circle.lat=${R.lat}&boundary.circle.lon=${R.lng}&boundary.circle.radius=${radiusKm}&focus.point.lat=${R.lat}&focus.point.lon=${R.lng}&size=3`;
        const res = await fetchFn(u, { headers: { Authorization: orsKey, Accept: 'application/json', 'User-Agent': 'KasirBuket/1.17' }, signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          const j = await res.json();
          for (const f of j?.features || []) {
            if (!FINE_LAYER.test(f?.properties?.layer || '')) continue;
            const [lng, lat] = f?.geometry?.coordinates || [];
            const p = { lat: Number(lat), lng: Number(lng) };
            if (near(p)) return { ...p, query: q, label: f?.properties?.label || q, level: n, source: 'ors' };
          }
        } else errors.push(`ORS geocode ${res.status}`);
      } catch (e) { errors.push(`ORS geocode: ${e.message}`); }
    }
    try {
      if (n > 0 && pause) await new Promise((r) => setTimeout(r, pause)); // kebijakan Nominatim: maks. 1 permintaan/detik
      const d = radiusKm / 111;
      const vb = [R.lng - d, R.lat + d, R.lng + d, R.lat - d].join(',');
      const u = `${nominatimBase}/search?format=json&limit=5&countrycodes=id&bounded=1&viewbox=${vb}&q=${encodeURIComponent(q)}`;
      const res = await fetchFn(u, { headers: { 'User-Agent': 'KasirBuket/1.17 (aplikasi kasir toko buket)', Accept: 'application/json', 'Accept-Language': 'id' }, signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const arr = await res.json();
        for (const x of Array.isArray(arr) ? arr : []) {
          const p = { lat: Number(x.lat), lng: Number(x.lon) };
          if (near(p)) return { ...p, query: q, label: x.display_name || q, level: n, source: 'nominatim' };
        }
      } else errors.push(`Nominatim ${res.status}`);
    } catch (e) { errors.push(`Nominatim: ${e.message}`); }
  }
  return null;
}

/** Jarak jalan mobil/motor lewat OSRM (layanan rute gratis berbasis OpenStreetMap). */
export async function roadDistanceKm(from, to, { fetchFn = fetch, base = 'https://router.project-osrm.org' } = {}) {
  for (const p of [from, to]) if (!p || !okLat(Number(p.lat)) || !okLng(Number(p.lng))) throw Object.assign(new Error('Koordinat tidak valid'), { status: 400 });
  const u = `${base}/route/v1/driving/${Number(from.lng)},${Number(from.lat)};${Number(to.lng)},${Number(to.lat)}?overview=false&alternatives=false`;
  const res = await fetchFn(u, { headers: { 'User-Agent': 'KasirBuket/1.2' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Object.assign(new Error(`Layanan rute membalas ${res.status}`), { status: 502 });
  const j = await res.json();
  const m = j?.routes?.[0]?.distance;
  if (j?.code !== 'Ok' || !Number.isFinite(m)) throw Object.assign(new Error('Rute tidak ditemukan'), { status: 502 });
  return Math.round((m / 1000) * 100) / 100;
}

/**
 * Jarak jalan lewat OpenRouteService (profil driving-car). Butuh kunci API gratis dari account.heigit.org
 * (kuota 2.000 rute/hari, 40/menit). Kunci hanya disimpan di server.
 */
export async function orsDistanceKm(from, to, { fetchFn = fetch, key, base = ORS_BASE } = {}) {
  for (const p of [from, to]) if (!p || !okLat(Number(p.lat)) || !okLng(Number(p.lng))) throw Object.assign(new Error('Koordinat tidak valid'), { status: 400 });
  if (!key) throw Object.assign(new Error('Kunci OpenRouteService belum diisi'), { status: 400 });
  const res = await fetchFn(`${base}/v2/directions/driving-car`, {
    method: 'POST',
    headers: { Authorization: key, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'KasirBuket/1.3' },
    // radiuses: titik boleh berjarak ≤ 5 km dari jalan terdekat (rumah di dalam kebun/gang belum terpetakan)
    body: JSON.stringify({ coordinates: [[Number(from.lng), Number(from.lat)], [Number(to.lng), Number(to.lat)]], radiuses: [5000, 5000], instructions: false }),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error(res.status === 403 ? 'Kuota harian OpenRouteService habis atau kunci ditolak' : 'Kunci OpenRouteService tidak valid'), { status: 502 });
  if (res.status === 429) throw Object.assign(new Error('Terlalu banyak permintaan rute per menit (batas 40/menit)'), { status: 502 });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`OpenRouteService: ${j?.error?.message || res.status}`), { status: 502 });
  const s = j?.routes?.[0]?.summary;
  if (!s || !Number.isFinite(s.distance)) throw Object.assign(new Error('Rute tidak ditemukan'), { status: 502 });
  return { km: Math.round((s.distance / 1000) * 100) / 100, minutes: Math.round((s.duration || 0) / 60) };
}
