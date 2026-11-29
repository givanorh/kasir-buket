// v1.13: foto produk (dipakai Produk & panel Kasir). JPEG sisi terpanjang 480 px ≈ 25–45 KB per foto.
import { db } from './db';
import { save, saveMany } from './store';
import { photoHolder, type CatalogProduct } from './catalog';
import type { Product, Settings } from './types';

export async function resizePhoto(file: File, size = 480, quality = 0.78): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, size / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

/**
 * Simpan foto SKU. Buket uang (Money Flower / Uang): satu foto per grup+varian, disimpan di SKU baris teratas dan
 * foto lama di SKU saudaranya dikosongkan agar hanya ada 1 foto. Mengembalikan ID produk penyimpan foto.
 */
export async function setSkuPhoto(p: Product & CatalogProduct, groupItems: (Product & CatalogProduct)[], photo: string): Promise<string> {
  const holder = photoHolder(p, groupItems);
  if (!p.catalog?.uang) { await save<Product>('products', holder.id, { photo }); return holder.id; }
  const siblings = groupItems.filter((x) => x.id !== holder.id && x.catalog?.uang && x.catalog.varian === p.catalog!.varian && x.photo);
  await saveMany([{ c: 'products', id: holder.id, patch: { photo } }, ...siblings.map((x) => ({ c: 'products' as const, id: x.id, patch: { photo: '' } }))]);
  return holder.id;
}

/** Owner: jadikan foto SKU ini thumbnail kartu grup di Kasir. */
export async function setGroupThumb(group: string, productId: string) {
  const st = await db.settings.get('toko');
  await save<Settings>('settings', 'toko', { group_thumbs: { ...(st?.group_thumbs || {}), [group]: productId } });
}
