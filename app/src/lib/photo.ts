// v1.13: foto produk (dipakai Produk & panel Kasir). v1.14: rasio 4:5 (Instagram), 800 × 1000 px ≈ 70–130 KB per foto.
import { db } from './db';
import { save } from './store';
import type { Product, Settings } from './types';

/** Rasio foto produk = rasio potret feed Instagram 4:5 (1080 × 1350). Disimpan 800 × 1000 px agar tajam di panel Kasir. */
export const PHOTO_RATIO = 4 / 5;
export const PHOTO_SIZE = { w: 800, h: 1000 };

/** Potong tengah ke 4:5 lalu perkecil (tidak diperbesar) ke maks. 800 × 1000 px, JPEG. */
export async function resizePhoto(file: Blob, quality = 0.8): Promise<string> {
  const img = await createImageBitmap(file);
  const r = img.width / img.height;
  // area sumber 4:5 di tengah gambar
  const sw = r > PHOTO_RATIO ? img.height * PHOTO_RATIO : img.width;
  const sh = r > PHOTO_RATIO ? img.height : img.width / PHOTO_RATIO;
  const k = Math.min(1, PHOTO_SIZE.w / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

/** Simpan foto satu SKU. Hanya SKU itu yang ditulis; foto ukuran atau varian lain tidak disentuh (v1.25.2). */
export const setSkuPhoto = (id: string, photo: string) => save<Product>('products', id, { photo });

/** Owner: jadikan foto SKU ini thumbnail kartu grup di Kasir. */
export async function setGroupThumb(group: string, productId: string) {
  const st = await db.settings.get('toko');
  await save<Settings>('settings', 'toko', { group_thumbs: { ...(st?.group_thumbs || {}), [group]: productId } });
}
