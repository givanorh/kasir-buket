// v1.32: cakupan toko untuk akun yang sedang masuk (tampilan awal Produksi, peringatan pesanan, pengingat sewa).
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from './live';
import { db } from './db';
import { useSession } from './session';
import { prodCfg, saringToko, sewaIngat, sewaTerbuka, tokoAktif, tokoAwal, type ProdCfg, type ProduksiSettings } from './produksi';
import type { Order, Outlet } from './types';

/** Setelan Pengaturan › Produksi & sewa. */
export function useProdCfg(): ProdCfg {
  const s = useLiveQuery(() => db.settings.get('produksi'));
  return useMemo(() => prodCfg(s as unknown as ProduksiSettings | undefined), [s]);
}

/** `awal` null selama data toko belum terbaca, supaya papan tidak sempat menampilkan pesanan toko lain. */
export function useToko(): { toko: Outlet[]; awal: string | null; cfg: ProdCfg } {
  const me = useSession().user;
  const d = useLiveQuery(async () => ({ outlets: await db.outlets.toArray(), s: await db.settings.get('produksi') }), []);
  return useMemo(() => {
    const cfg = prodCfg(d?.s as unknown as ProduksiSettings | undefined), toko = tokoAktif(d?.outlets || []);
    return { toko, awal: d ? tokoAwal(me, cfg, toko) : null, cfg };
  }, [d, me]);
}

/**
 * Papan akrilik yang perlu diingatkan ke akun ini. Dibaca lewat kunci indeks `due_at` (tanggal mulai sewa) 60 hari terakhir tanpa
 * impor Kasir Pintar (kpo-), karena halaman Kasir selalu terpasang. Daftar lengkap tetap di Produksi.
 */
export function useSewaIngat(aktif: boolean) {
  const { toko, awal, cfg } = useToko();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const nyala = aktif && cfg.ingat;
  const orders = useLiveQuery(async () => {
    if (!nyala) return [];
    const ids = (await db.orders.where('due_at').above(new Date(Date.now() - 60 * 864e5).toISOString()).primaryKeys()).filter((id) => !id.startsWith('kpo-'));
    return (await db.orders.bulkGet(ids)).filter((o): o is Order => !!o && sewaTerbuka(o));
  }, [nyala]);
  const grup = useMemo(() => sewaIngat(awal ? saringToko(orders || [], awal, toko) : [], Math.max(now, Date.now()), cfg.ingat_rentang), [orders, awal, toko, cfg.ingat_rentang, now]);
  return { ...grup, toko, awal, cfg, now };
}
