import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstagram, imagesFromEmbed, parsePostUrl } from '../src/instagram.js';

const cdn = (n, q = '') => `https://scontent-cgk1-1.cdninstagram.com/v/t51/${n}.jpg?stp=x${q}`;
const esc = (u) => JSON.stringify(JSON.stringify(u).slice(1, -1).replace(/\//g, '\\/')).slice(1, -1).replace(/&/g, '\\\\u0026');
const single = `<img class="EmbeddedMediaImage" alt="a" src="${cdn('satu', '&amp;b=2')}" srcset="${cdn('satu')} 640w">`;
const carousel = `<script>"{\\"display_url\\":\\"${esc(cdn('a', '&z=1'))}\\",\\"edges\\":[{\\"display_url\\":\\"${esc(cdn('a', '&z=9'))}\\"},{\\"display_url\\":\\"${esc(cdn('b'))}\\"}]}"</script>${single}`;
const res = (body, { status = 200, headers = {} } = {}) => new Response(body, { status, headers });

test('v1.24 Instagram: tautan postingan, reel, profil/p, img_index; tautan lain ditolak', () => {
  assert.deepEqual([parsePostUrl('https://www.instagram.com/p/AbC_-123/?img_index=3'), parsePostUrl('instagram.com/reel/AbC123x/?igsh=q')].map((x) => [x.code, x.index]), [['AbC_-123', 2], ['AbC123x', 0]]);
  assert.equal(parsePostUrl('https://www.instagram.com/toko.buket/p/AbC123x/').code, 'AbC123x');
  for (const u of ['', 'abc', 'https://www.instagram.com/toko/', 'https://instagram.com.jahat.id/p/AbC123x/', 'http://127.0.0.1/p/AbC123x/', 'ftp://instagram.com/p/AbC123x/', 'https://user@evil.id/p/AbC123x']) assert.equal(parsePostUrl(u), null, u);
});

test('v1.24 Instagram: foto tunggal dan carousel terbaca, foto ganda digabung, alamat di luar CDN dibuang', () => {
  assert.deepEqual(imagesFromEmbed(single), [cdn('satu', '&b=2')]);
  assert.deepEqual(imagesFromEmbed(carousel), [cdn('a', '&z=1'), cdn('b')]);
  assert.deepEqual(imagesFromEmbed('<img class="EmbeddedMediaImage" src="https://evil.id/x.jpg">'), []);
  assert.deepEqual(imagesFromEmbed('<html>login</html>'), []);
});

test('v1.24 Instagram: ambil foto ke-n, cache halaman, tautan bagikan, dan galat yang jelas', async () => {
  const calls = [];
  const web = {
    'https://www.instagram.com/p/AbC123x/embed/captioned/': () => res(carousel),
    'https://www.instagram.com/p/Privat1/embed/captioned/': () => res('<html></html>'),
    'https://www.instagram.com/p/Tolak11/embed/captioned/': () => res('', { status: 302, headers: { location: 'https://www.instagram.com/accounts/login/' } }),
    'https://www.instagram.com/share/p/Zz9/': () => res('', { status: 302, headers: { location: 'https://www.instagram.com/p/AbC123x/?img_index=2' } }),
    'https://www.instagram.com/share/Lain/': () => res('', { status: 302, headers: { location: 'http://127.0.0.1:8080/api/health' } }),
    [cdn('a', '&z=1')]: () => res('AAA', { headers: { 'content-type': 'image/jpeg' } }),
    [cdn('b')]: () => res('BBB', { headers: { 'content-type': 'image/jpeg' } }),
  };
  const get = createInstagram(async (u) => { calls.push(u); if (!web[u]) throw new Error('tidak boleh dipanggil: ' + u); return web[u](); });
  const b64 = (s) => `data:image/jpeg;base64,${Buffer.from(s).toString('base64')}`;
  assert.deepEqual(await get('https://www.instagram.com/p/AbC123x/'), { count: 2, index: 0, data: b64('AAA') });
  assert.deepEqual(await get('https://www.instagram.com/p/AbC123x/', 1), { count: 2, index: 1, data: b64('BBB') });
  assert.equal(calls.filter((u) => u.includes('/embed/')).length, 1, 'halaman sematan dibaca sekali untuk pilihan foto berikutnya');
  assert.equal((await get('https://www.instagram.com/share/p/Zz9/')).index, 1, 'tautan bagikan mengikuti img_index');
  await assert.rejects(get('https://toko.id/p/AbC123x/'), { status: 400 });
  await assert.rejects(get('https://www.instagram.com/p/Privat1/'), (e) => e.status === 404 && /publik/.test(e.message));
  await assert.rejects(get('https://www.instagram.com/p/Tolak11/'), (e) => e.status === 502 && /Upload file/.test(e.message));
  await assert.rejects(get('https://www.instagram.com/share/Lain/'), { status: 404 });
  assert.ok(!calls.some((u) => /127\.0\.0\.1/.test(u)), 'pengalihan ke luar Instagram tidak diikuti');
});
