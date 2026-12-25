// v1.24: ambil foto dari satu postingan Instagram publik yang tautannya diberikan pengguna (halaman sematan resmi, tanpa login).
const HOST = /^(www\.|m\.)?instagram\.com$|^(www\.)?instagr\.am$/i;
const CDN = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (KasirBuket)', 'Accept-Language': 'id' };
const MAX_BYTES = 8 * 1024 * 1024;
const fail = (status, message) => Object.assign(new Error(message), { status });
const PAKAI_UPLOAD = 'Simpan fotonya dari Instagram, lalu pakai Upload file.';

/** Kode postingan dan nomor foto (img_index, mulai 1) dari tautan; null bila bukan tautan postingan. */
export function parsePostUrl(input) {
  let u;
  const s = String(input || '').trim();
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || !HOST.test(u.hostname)) return null;
  const code = u.pathname.match(/^(?:\/[\w.]+)?\/(?:p|reel|reels|tv)\/([\w-]{5,40})(?:\/|$)/)?.[1];
  const share = !code && /^\/share\//.test(u.pathname);
  return code || share ? { code: code || null, url: u.href, index: Math.max(0, (Number(u.searchParams.get('img_index')) || 1) - 1) } : null;
}

const unescapeHtml = (s) => s.replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&quot;/g, '"');
const isCdn = (s) => { try { const u = new URL(s); return u.protocol === 'https:' && CDN.test(u.hostname); } catch { return false; } };

/** Alamat semua foto pada halaman sematan: carousel dari data JSON (`display_url`), selain itu gambar utamanya. */
export function imagesFromEmbed(html) {
  const out = [];
  const seen = new Set();
  const add = (s) => {
    if (!isCdn(s)) return;
    const k = new URL(s).pathname; // foto yang sama bisa muncul dengan parameter berbeda
    if (!seen.has(k)) { seen.add(k); out.push(s); }
  };
  for (const m of html.matchAll(/\\"display_url\\":\\"(.*?)\\"/g)) {
    try { add(JSON.parse(`"${JSON.parse(`"${m[1]}"`)}"`)); } catch { /* format berubah: pakai gambar utama */ }
  }
  if (!out.length) {
    const tag = html.match(/<img[^>]*class="[^"]*EmbeddedMediaImage[^"]*"[^>]*>/)?.[0] || '';
    const src = tag.match(/\ssrc="([^"]+)"/)?.[1];
    if (src) add(unescapeHtml(src));
  }
  return out.slice(0, 20);
}

export function createInstagram(fetchFn = fetch, now = () => Date.now()) {
  const cache = new Map(); // kode → { at, images }; alamat CDN hanya berlaku sementara
  const get = async (url) => {
    try { return await fetchFn(url, { redirect: 'manual', headers: HEADERS, signal: AbortSignal.timeout(12000) }); }
    catch { throw fail(502, `Instagram tidak dapat dihubungi dari server. ${PAKAI_UPLOAD}`); }
  };
  async function postImages(code) {
    const hit = cache.get(code);
    if (hit && now() - hit.at < 10 * 60e3) return hit.images;
    const res = await get(`https://www.instagram.com/p/${code}/embed/captioned/`);
    if (res.status === 404) throw fail(404, 'Postingan tidak ditemukan.');
    if (res.status !== 200) throw fail(502, `Instagram sedang menolak permintaan. ${PAKAI_UPLOAD}`);
    const images = imagesFromEmbed(await res.text());
    if (!images.length) throw fail(404, `Foto tidak terbaca. Pastikan tautannya benar dan akunnya publik. ${PAKAI_UPLOAD}`);
    if (cache.size > 50) cache.clear();
    cache.set(code, { at: now(), images });
    return images;
  }
  /** { count, index, data } dengan data = data URL gambar. `index` kosong = img_index pada tautan, atau foto pertama. */
  return async function instagramPhoto(input, index) {
    let post = parsePostUrl(input);
    if (!post) throw fail(400, 'Tempel tautan postingan Instagram, mis. https://www.instagram.com/p/…');
    for (let hop = 0; !post.code && hop < 3; hop++) { // tautan "Bagikan" dialihkan ke postingan aslinya
      const loc = (await get(post.url)).headers.get('location');
      post = loc ? parsePostUrl(new URL(loc, post.url).href) : null;
      if (!post) throw fail(404, 'Tautan bagikan ini tidak mengarah ke postingan. Salin tautan dari postingannya langsung.');
    }
    if (!post.code) throw fail(404, 'Tautan bagikan ini tidak mengarah ke postingan. Salin tautan dari postingannya langsung.');
    const images = await postImages(post.code);
    const i = Math.min(images.length - 1, Math.max(0, Number.isInteger(index) ? index : post.index));
    const res = await get(images[i]);
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (res.status !== 200 || !/^image\/(jpeg|png|webp)$/.test(type)) { cache.delete(post.code); throw fail(502, `Foto gagal diambil dari Instagram. ${PAKAI_UPLOAD}`); }
    if (Number(res.headers.get('content-length')) > MAX_BYTES) throw fail(413, 'Ukuran foto terlalu besar.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw fail(413, 'Ukuran foto terlalu besar.');
    return { count: images.length, index: i, data: `data:${type};base64,${buf.toString('base64')}` };
  };
}
