import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from '../lib/live';
import qrcode from 'qrcode-generator';
import { db, getMeta, setMeta } from '../lib/db';
import { cartTotals, pointsEarned, scheduledQtyOn } from '../lib/calc';
import { dpAwal, dpPilihan, minDownPayment } from '../lib/dp';
import { addDays, dayKey, fmtDate, fmtTime, fromLocalInput, memberNo, num, rp, toLocalInput } from '../lib/format';
import { activeOutletId, activeShift, checkout, getDeviceConfig, newId, openShift, save, stockLevels, type CheckoutInput, type DeviceConfig } from '../lib/store';
import { canBeStation, openTickets, printOrder, stationHealth, ThermalPrinter, type PrintResult } from '../lib/print';
import { StationPanel } from '../components/StationPanel';
import { notify, rowsFromItems, rpS, shareCart, shareDoc, SHARE_FOOTER, storeHeader } from '../lib/share';
import { buildStruk, buildTiket } from '../lib/print/receipts';
import { pickSurvey, storeCfg } from '../lib/settings';
import { addonHigh, addonLines, addonOptions, defaultPlastikQty, EMPTY_PICK, isAddon, type AddonPick } from '../lib/addons';
import { AddonPicker } from '../components/AddonPicker';
import { PapanIsian } from '../components/PapanIsian';
import { isiPapan, isPapan, papanDari, UTUH_AWAL, type Papan } from '../lib/papan';
import { CheckoutAddons } from '../components/CheckoutAddons';
import { compositionSpec } from '../lib/composition';
import { budgetLeft, monthKey, monthStartIso, reviewTiers, reviewUsage, tierOffer } from '../lib/review';
import { api, isNative, useSession } from '../lib/session';
import { deliveryFee, isShortMapsLink, mapsLink, parseLocalInput, routeCheck, type LatLng } from '../lib/geo';
import { Badge, Field, Modal, MoneyInput, Seg, toast } from '../components/ui';
import { Icon } from '../components/icons';
import { ReceiptPreview } from '../components/ReceiptPreview';
import { useFlorists } from '../lib/staff';
import type { Fulfillment, Order, OrderItem, PointSource, Product, Settings } from '../lib/types';
import { bestSellers, diKatalog, searchText, tandaiPembeda, DEFAULT_FILTERS, filterHit, cardThumb, groupsOf, isSellable, photoOf, skuPrice, visibleParts, rentalDueBack, rentalFee, rentalKampus, type CatalogProduct, type KasirFilter } from '../lib/catalog';
import { cashIssue, cashOptions } from '../lib/tender';
import { FloristPicker, PaymentMethods } from '../components/CashierChoices';
import { Configurator } from '../components/Configurator';
import { useSyncStatus } from '../lib/sync';

// v1.17: asal titik antar (pin tepat / perkiraan dari alamat) dan alasan ORS gagal, ditampilkan ke kasir
type GeoMeta = { pointSource?: PointSource; label?: string; orsError?: string };
type GeoState = GeoMeta & { point: LatLng | null; km: number; source: 'ors' | 'osrm' | 'manual'; minutes?: number };
const g2 = (km: number) => km.toLocaleString('id-ID', { maximumFractionDigits: 1 });

const TINTS = ['#f3dfe6', '#e3ece5', '#efe6dc', '#e2e6f1', '#ece3f0', '#f2ecd8'];

/** Katalog kosong: bedakan "data toko masih dimuat" (perangkat baru) dari "memang belum ada produk". */
function NoProducts({ loaded }: { loaded: boolean }) {
  const st = useSyncStatus();
  if (!loaded) return <>Memuat produk…</>;
  if (st.lastSync) return <>Belum ada produk. Tambahkan di menu Produk, atau pakai Item custom di panel Keranjang.</>;
  return <>{st.online && !st.error ? 'Memuat data toko dari server…' : 'Data toko belum termuat. Periksa koneksi internet, aplikasi mencoba lagi otomatis.'}</>;
}

export interface EngageResult { reviewDiscount: number; reviewTier?: string; survey: Record<string, string> }

export default function Kasir() {
  const loaded = useLiveQuery(() => db.products.toArray(), []);
  const products = loaded || [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) || [];
  const stock = useLiveQuery(() => stockLevels(), []) || new Map<string, number>();
  const shift = useLiveQuery(async () => (await activeShift()) ?? null, []); // undefined = memuat, null = belum dibuka
  const role = useSession().user?.role;
  const owner = role === 'owner';
  const [opening, setOpening] = useState<number | null>(null); // null = modal kembalian bawaan dari Pengaturan
  // animasi masuk berurutan hanya saat halaman pertama dibuka, bukan setiap kali mencari/memfilter
  const [enter, setEnter] = useState(true);
  useEffect(() => { if (!products.length) return; const t = setTimeout(() => setEnter(false), 1000); return () => clearTimeout(t); }, [products.length > 0]); // eslint-disable-line
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  // v1.13: filter cepat buatan owner (kata kunci / terlaris)
  const [flt, setFlt] = useState('');
  const [allFilters, setAllFilters] = useState(false);
  const [fltEdit, setFltEdit] = useState(false);
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [review, setReview] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [custom, setCustom] = useState(false);
  const [engage, setEngage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pay, setPay] = useState<EngageResult | null>(null);
  const [done, setDone] = useState<{ order: Order; results: PrintResult[] } | null>(null);
  useEffect(() => { if (flash === null) return; const t = setTimeout(() => setFlash(null), 1400); return () => clearTimeout(t); }, [flash]);
  const paying = !!pay && !review;
  const [config, setConfig] = useState<{ group: string; productId?: string; editIdx?: number } | null>(null);
  useEffect(() => { if (!cart.length && !config) setDrawer(false); }, [cart.length, config]);
  useEffect(() => { if (!cart.length) setPay(null); }, [cart.length]);
  const gated = shift === null && role !== 'owner';
  // panel penuh di kanan: isi halaman (termasuk judul atas) diberi ruang selebar panel
  useEffect(() => {
    if (!drawer || gated || shift === undefined) return;
    document.documentElement.classList.add('kb-pos');
    return () => document.documentElement.classList.remove('kb-pos');
  }, [drawer, gated, shift === undefined]); // eslint-disable-line

  const nowIso = new Date().toISOString().slice(0, 13); // dihitung ulang per jam (daftar harga berlaku mulai tanggal)
  const dijual = useMemo(() => tandaiPembeda(products.filter((p) => p.type !== 'bahan' && isSellable(p) && !isAddon(p))), [products, nowIso]); // eslint-disable-line
  const catalogItems = useMemo(() => dijual.filter((p) => p.catalog) as (Product & CatalogProduct)[], [dijual]);
  // v1.35: yang dipajang mengikuti sakelar "Tampil di katalog"; baris keranjang lama tetap dikenali lewat catalogItems
  const sellable = useMemo(() => dijual.filter(diKatalog), [dijual]);
  const groups = useMemo(() => groupsOf(sellable.filter((p) => p.catalog) as (Product & CatalogProduct)[]), [sellable]);
  const groupItems = useMemo(() => new Map(groups.map((g) => [g.group, g.items])), [groups]);
  const cardOf = useMemo(() => new Map(groups.flatMap((g) => g.items.map((p) => [p.id, g.group] as const))), [groups]); // v1.25: kartu bisa memuat beberapa bahan
  const thumbs = settings?.group_thumbs || {};
  const filters = settings?.kasir_filters ?? DEFAULT_FILTERS;
  const activeF = filters.find((f) => f.id === flt);
  const sinceIso = useMemo(() => new Date(Date.now() - (activeF?.days || 30) * 86400e3).toISOString(), [activeF?.id, activeF?.days]); // eslint-disable-line
  const recentOrders = useLiveQuery(() => (activeF?.kind === 'terlaris' ? db.orders.where('created_at').above(sinceIso).toArray() : Promise.resolve([] as Order[])), [activeF?.kind, sinceIso]) || [];
  const s = searchText(q.trim());
  const words = s.split(/\s+/).filter(Boolean);
  const hit = (p: Product) => words.every((w) => searchText(p.name).includes(w) || (p.sku || '').toLowerCase().includes(w));
  const filtered = useMemo(() => {
    if (!activeF) return null;
    if (activeF.kind === 'terlaris') return bestSellers(recentOrders, sellable, sinceIso, activeF.limit || 12).map((x) => x.product);
    const qq = activeF.query || activeF.label;
    return sellable.filter((p) => (p.catalog ? filterHit(p, qq) : qq.toLowerCase().split(/\s+/).filter(Boolean).every((w) => p.name.toLowerCase().includes(w))))
      .sort((a, b) => (a.catalog?.row ?? 1e6) - (b.catalog?.row ?? 1e6) || a.name.localeCompare(b.name));
  }, [activeF, sellable, recentOrders, sinceIso]);
  // tanpa kata cari/filter: kartu grup varian + produk biasa; dengan kata cari/filter: SKU varian yang cocok langsung
  const list = useMemo(() => (filtered || sellable
    .filter((p) => !p.catalog || words.length > 0)
    .filter((p) => !cat || p.category_id === cat)
    .sort((a, b) => (a.catalog?.row ?? 1e6) - (b.catalog?.row ?? 1e6) || a.name.localeCompare(b.name)))
    .filter((p) => !words.length || hit(p)), [sellable, q, cat, filtered]); // eslint-disable-line
  const groupCards = words.length || filtered ? [] : groups.filter((g) => !cat || g.items[0].category_id === cat);
  const usedCats = new Set(sellable.map((p) => p.category_id));
  // v1.27: semua add-on terkumpul di satu kartu agar bisa dibeli satuan (mis. hanya cutting sticker)
  const [satuan, setSatuan] = useState<string | null>(null); // null = tertutup; isi = kata cari awal
  const addonOps = useMemo(() => addonOptions(storeCfg(settings).addons, products.filter((p) => isAddon(p) && isSellable(p)).sort((a, b) => a.name.localeCompare(b.name)), settings?.addons_katalog), [products, settings, nowIso]); // eslint-disable-line
  const addonHits = words.length ? addonOps.filter((o) => words.every((w) => searchText(o.name).includes(w))) : addonOps;
  const addonCard = dijual.length > 0 && !filtered && !cat && addonOps.length > 0 && // katalog kosong: biarkan pesan sinkron/belum ada produk tampil
    (addonHits.length > 0 || words.every((w) => 'add-on addon satuan'.includes(w)));
  const addonInCart = cart.filter((it) => addonOps.some((o) => o.id === it.product_id)).reduce((t, it) => t + it.qty, 0);
  const inCart = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of cart) if (it.product_id) m.set(it.product_id, (m.get(it.product_id) || 0) + it.qty);
    return m;
  }, [cart]);
  const totals = cartTotals(cart);

  /**
   * Klik kartu produk: belum ada di keranjang → masuk 1 dan panel terbuka; sudah ada → hanya menyorot barisnya
   * (tidak menambah jumlah, mengurangi salah klik). Jumlah diubah di panel.
   */
  function add(p: Product) {
    if (p.catalog) { setConfig({ group: cardOf.get(p.id) || p.catalog.group, productId: p.id }); return; }
    const i = cart.findIndex((x) => x.product_id === p.id);
    if (i >= 0) setFlash(i);
    else {
      setCart([...cart, { product_id: p.id, name: p.name, sku: p.sku, qty: 1, price: p.price, cost: p.cost || 0, discount: 0, type: p.type, spec: compositionSpec(p.composition) }]);
      setFlash(cart.length);
    }
    setDrawer(true);
  }
  const maxOf = (it: OrderItem) => {
    const p = it.product_id ? products.find((x) => x.id === it.product_id) : undefined;
    if (!p?.track_stock) return Infinity;
    const others = cart.filter((x) => x !== it && x.product_id === it.product_id).reduce((s, x) => s + x.qty, 0);
    return Math.max(1, (stock.get(p.id) || 0) - others);
  };
  const setQtyAt = (i: number, n: number) => setCart((c) => c.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Math.min(maxOf(x), Math.round(n) || 1)) } : x)));
  const removeAt = (i: number) => setCart((c) => c.filter((_, j) => j !== i));
  /** Hasil pemilih varian: ubah baris lama, gabung dengan baris identik, atau tambah baris baru. */
  function addConfigured(it: OrderItem, editAt?: number) {
    const same = (x: OrderItem) => x.product_id === it.product_id && JSON.stringify(x.choice || {}) === JSON.stringify(it.choice || {}) && (x.note || '') === (it.note || '') && !x.discount;
    if (editAt !== undefined) { setCart(cart.map((x, j) => (j === editAt ? { ...it, discount: x.discount } : x))); setFlash(editAt); }
    else {
      const i = cart.findIndex(same);
      if (i >= 0) { setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + it.qty } : x))); setFlash(i); }
      else { setCart([...cart, it]); setFlash(cart.length); }
    }
    setConfig(null);
    setDrawer(true);
  }
  /** Add-on satuan: gabung dengan baris yang sama persis, selain itu tambah baris baru. */
  function addSatuan(lines: OrderItem[]) {
    const next = [...cart];
    let at = 0;
    for (const it of lines) {
      at = next.findIndex((x) => x.product_id === it.product_id && x.price === it.price && !x.note && !x.discount);
      if (at >= 0) next[at] = { ...next[at], qty: next[at].qty + it.qty }; else at = next.push(it) - 1;
    }
    setCart(next); setFlash(at); setSatuan(null); setDrawer(true);
  }
  const editing = config?.editIdx !== undefined ? cart[config.editIdx] : undefined;
  const editProduct = editing ? catalogItems.find((p) => p.id === editing.product_id) : config?.productId ? catalogItems.find((p) => p.id === config.productId) : undefined;
  const cardItems = config ? groupItems.get(config.group) || [] : [];
  // baris keranjang yang produknya kemudian disembunyikan dari katalog tetap bisa diubah
  const configItems = editProduct && !cardItems.includes(editProduct) ? [...cardItems, editProduct] : cardItems;
  const cardPhoto = (p: Product) => (p.catalog ? photoOf(p as CatalogProduct, groupItems.get(cardOf.get(p.id) || '') || []) : p.photo);

  async function startPay() {
    setReview(false);
    if (pay) return;
    const cfg = storeCfg(settings).engage;
    if (cfg.enabled && cfg.every_n > 0) {
      const n = (await getMeta<number>('engage_count', 0)) + 1;
      await setMeta('engage_count', n);
      if (n % cfg.every_n === 0) { setEngage(true); return; }
    }
    setPay({ reviewDiscount: 0, survey: {} });
  }

  if (gated) return (
    <div className="gate" data-testid="shift-gate">
      <div className="gate-mark"><Icon name="shift" size={28} /></div>
      <h2>Buka shift untuk mulai berjualan</h2>
      <p className="muted">Kasir hanya bisa dipakai setelah shift dibuka, agar uang di laci bisa direkap saat tutup shift. Owner tetap bisa berjualan tanpa shift.</p>
      <Field label="Kas awal di laci kasir" hint={`Modal kembalian, biasanya ${rp(storeCfg(settings).drawerFloat)}`}><MoneyInput value={opening ?? storeCfg(settings).drawerFloat} onChange={setOpening} ariaLabel="Kas awal" /></Field>
      <button className="btn primary big" onClick={async () => { await openShift(opening ?? storeCfg(settings).drawerFloat); toast('Shift dibuka. Selamat berjualan'); }} data-testid="gate-buka-shift">Buka shift</button>
    </div>
  );

  const cartBody = (
    <>
      <div className="cs-list">
        {!cart.length && !config && <div className="cs-empty" data-testid="cart-empty"><Icon name="bag" size={28} /><b>Keranjang kosong</b><span className="muted small">Pilih buket atau tambah item custom.</span></div>}
        {cart.map((it, i) => {
          const lp = it.product_id ? products.find((x) => x.id === it.product_id) : undefined;
          // foto SKU; tanpa foto sendiri → thumbnail grup (sama dengan panel pemilih varian)
          const th = lp ? cardPhoto(lp) || (lp.catalog ? cardThumb((groupItems.get(cardOf.get(lp.id) || '') || []).filter((x) => x.catalog!.group === lp.catalog!.group), thumbs, lp.catalog.group).photo : undefined) : undefined;
          return (
          <div key={`${it.product_id || it.name}-${i}`} className={`cs-item ${th ? 'has-thumb' : ''} ${flash === i ? 'flash' : ''}`} data-testid="cart-line">
            {th && <div className="cs-thumb" style={{ backgroundImage: `url(${th})` }} aria-hidden="true" />}
            <button type="button" className="cs-main" onClick={() => {
              const p = it.choice !== undefined || it.parts ? catalogItems.find((x) => x.id === it.product_id) : undefined;
              if (p) setConfig({ group: cardOf.get(p.id) || p.catalog!.group, editIdx: i }); else setEditIdx(i);
            }} title="Ubah item">
              <div className="cname">{it.name}</div>
              <div className="csub">{num(it.price)}{visibleParts(it.parts).map((p) => ` · ${p.kind === 'kurang' ? '' : '+'}${p.label}`).join('')}{it.discount ? ` · potongan ${num(it.discount)}` : ''}{it.note ? ` · ${it.note}` : ''}</div>
            </button>
            <div className="qty">
              <button onClick={() => setQtyAt(i, it.qty - 1)} disabled={it.qty <= 1} aria-label={`Kurangi ${it.name}`} data-testid="line-minus"><Icon name="minus" size={16} /></button>
              <input type="number" inputMode="numeric" min={1} value={it.qty} onChange={(e) => setQtyAt(i, Number(e.target.value))} aria-label={`Jumlah ${it.name}`} data-testid="line-qty" />
              <button onClick={() => setQtyAt(i, it.qty + 1)} disabled={it.qty >= maxOf(it)} aria-label={`Tambah ${it.name}`} data-testid="line-plus"><Icon name="plus" size={16} /></button>
            </div>
            <div className="cline">{num(it.qty * it.price - it.discount)}</div>
            <button className="icon-btn cs-del" onClick={() => removeAt(i)} aria-label={`Hapus ${it.name}`} data-testid="line-remove"><Icon name="close" size={14} /></button>
          </div>
          );
        })}
      </div>
    </>
  );

  const side = (
    <>
      <div className={`cart-scrim ${paying ? 'pay-shade' : ''} ${drawer ? 'open' : ''}`} onClick={() => { setDrawer(false); setConfig(null); }} aria-hidden="true" />
      <aside inert={!drawer || !!config} id="cashier-cart" className={`cart-side ${drawer ? 'open' : ''} ${paying ? 'paying' : ''}`} aria-label="Keranjang dan pembayaran" data-testid="cart-side">
        <div className="cs-head" inert={saving}>
          <h2>{paying ? 'Pembayaran' : 'Keranjang'} <span className="muted">{totals.qty} item</span></h2>
          {!paying && <button className="btn ghost small" aria-label="Item custom" onClick={() => setCustom(true)} data-testid="btn-item-custom"><Icon name="plus" size={16} />Custom</button>}
          {cart.length > 0 && !paying && <button className="btn ghost small" onClick={() => { if (window.confirm("Kosongkan semua item?")) { setCart([]); setConfig(null); } }}>Kosongkan</button>}
          <button className="icon-btn cs-close" onClick={() => { setDrawer(false); document.getElementById('cashier-cart-open')?.focus({ preventScroll: true }); }} aria-label="Tutup keranjang"><Icon name="close" /></button>
        </div>
        {pay && (
          <div className="payment-stage" hidden={review}>
            <Checkout onSaving={setSaving} items={cart} engage={pay} onClose={() => setReview(true)}
              onDone={(order, results) => { setPay(null); setCart([]); setConfig(null); setDone({ order, results }); }} />
          </div>
        )}
        {!paying && (
          <>
            <div className="cs-body">{cartBody}</div>
            {cart.length > 0 && <div className="cs-foot">
              <div className="row total"><span>Total</span><b data-testid="cart-total">{rp(totals.total)}</b></div>
              <div className="btns">
                <button className="btn ghost cs-more" onClick={() => setDrawer(false)}>Pilih produk lain</button>
                <button className="icon-btn" aria-label="Bagikan rincian" onClick={() => shareCart(cart)} data-testid="bagikan-keranjang"><Icon name="upload" size={18} /></button>
              </div>
              <button className="btn accent big" onClick={startPay} data-testid="btn-bayar">{pay ? 'Lanjut bayar' : 'Bayar'} <Icon name="right" /></button>
            </div>}
          </>
        )}
      </aside>
    </>
  );

  return (
    <div className="pos">
      <div className="pos-main" inert={saving || !!config || (paying && drawer)}>
        {shift === null && <div className="note warn">Shift belum dibuka. <a href="#/shift">Buka shift</a></div>}
        <div className="pos-search">
          <div className="search"><Icon name="search" /><input placeholder="Cari buket atau kode" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <button className="btn filter-toggle" aria-expanded={allFilters} onClick={() => setAllFilters(!allFilters)}>
            <Icon name="filter" />{allFilters ? 'Ringkas' : 'Filter'}
          </button>
          <StationChip />
          <button id="cashier-cart-open" className="btn cs-open-wide" onClick={() => setDrawer(!drawer)}
            aria-controls="cashier-cart" aria-expanded={drawer} data-testid="cart-open-wide">
            <Icon name="bag" />{paying && !drawer ? 'Lanjut bayar' : 'Keranjang'}{totals.qty > 0 && <b>{totals.qty}</b>}{!drawer && !pay && totals.qty > 0 && <span className="cs-closed-price">{rp(totals.total)}</span>}
          </button>
        </div>
        <div className={allFilters ? "chips catalog-filters" : "chips catalog-filters scroll"}>
          <button className={!cat && !flt ? 'on' : ''} onClick={() => { setCat(''); setFlt(''); }}>Semua</button>
          {filters.map((f) => (
            <button key={f.id} className={`kf ${flt === f.id ? 'on' : ''}`} onClick={() => { setFlt(flt === f.id ? '' : f.id); setCat(''); }} data-testid="kasir-filter" title={f.kind === 'terlaris' ? `${f.limit || 12} SKU terlaris ${f.days || 30} hari terakhir` : `Kata kunci: ${f.query || f.label}`}>
              <Icon name="star" size={14} />{f.label}
            </button>
          ))}
          {owner && <button className="kf-add" onClick={() => setFltEdit(true)} data-testid="filter-atur" title="Atur filter cepat">+ Filter</button>}
          {categories.filter((c) => !c.deleted && usedCats.has(c.id)).sort((a, b) => (a.sort || 0) - (b.sort || 0)).map((c) => (
            <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => { setCat(c.id); setFlt(''); }}>{c.name}</button>
          ))}
        </div>
        {activeF && <div className="muted small" data-testid="filter-info">{activeF.kind === 'terlaris' ? `${list.length} SKU terlaris ${activeF.days || 30} hari terakhir (jumlah terjual dari semua cabang)` : `${list.length} SKU cocok dengan "${activeF.query || activeF.label}"`}</div>}
        <div className={`grid ${enter ? 'enter' : ''}`}>
          {groupCards.map((g, i) => {
            const n = cart.filter((it) => g.items.some((p) => p.id === it.product_id)).reduce((t, it) => t + it.qty, 0);
            const th = cardThumb(g.items, thumbs, g.group).photo;
            return (
              <div key={g.group} className={`pwrap ${n ? 'in' : ''} ${config?.group === g.group ? 'cfg-on' : ''}`} style={{ ['--i' as string]: i }} data-testid="group-card">
                <button className="pcard" onClick={() => { setConfig({ group: g.group }); }}>
                  <div className={`pimg ${th ? '' : 'ph'}`} style={th ? { background: `center/cover url(${th})` } : { backgroundColor: TINTS[i % TINTS.length] }}>{!th && g.jenis.slice(0, 1).toUpperCase()}</div>
                  <div className="pinfo">
                    <span className="pname">{g.group}</span>
                    <span className="pprice">mulai {rp(g.min)}</span>
                    <span className="pstock">{g.items.length} varian</span>
                  </div>
                </button>
                {n > 0 && <span className="pin-badge" aria-label={`${n} di keranjang`}><Icon name="check" size={14} />{n}</span>}
              </div>
            );
          })}
          {addonCard && (
            <div className={`pwrap ${addonInCart ? 'in' : ''}`} style={{ ['--i' as string]: groupCards.length }} data-testid="addon-card">
              <button className="pcard" onClick={() => setSatuan(addonHits.length && words.length ? q.trim() : '')}>
                <div className="pimg ph" style={{ backgroundColor: TINTS[groupCards.length % TINTS.length] }}>+</div>
                <div className="pinfo">
                  <span className="pname">Add-on</span>
                  <span className="pprice">mulai {rp(Math.min(...addonHits.concat(addonHits.length ? [] : addonOps).map((o) => o.price)))}</span>
                  <span className="pstock">{words.length && addonHits.length ? addonHits.slice(0, 2).map((o) => o.name).join(', ') : `${addonOps.length} pilihan satuan`}</span>
                </div>
              </button>
              {addonInCart > 0 && <span className="pin-badge" aria-label={`${addonInCart} di keranjang`}><Icon name="check" size={14} />{addonInCart}</span>}
            </div>
          )}
          {list.map((p, i) => {
            const st = p.track_stock ? stock.get(p.id) || 0 : null;
            const n = inCart.get(p.id) || 0;
            const ph = cardPhoto(p);
            return (
              <div key={p.id} className={`pwrap ${n ? 'in' : ''}`} style={{ ['--i' as string]: i }} data-testid="product-card">
                <button className="pcard" onClick={() => add(p)} disabled={st !== null && st <= 0 && !n}>
                  <div className={`pimg ${ph ? '' : 'ph'}`} style={ph ? { background: `center/cover url(${ph})` } : { backgroundColor: TINTS[i % TINTS.length] }}>{!ph && p.name.slice(0, 1).toUpperCase()}</div>
                  <div className="pinfo">
                    <span className="pname">{p.name}</span>
                    <span className="pprice">{rp(p.catalog ? skuPrice(p as Product & CatalogProduct, catalogItems) : p.price)}</span>
                    {st !== null && <span className={`pstock ${st <= (p.min_stock || 0) ? 'low' : ''}`}>Stok {num(st)}</span>}
                  </div>
                </button>
                {n > 0 && <span className="pin-badge" data-testid="pin-badge" aria-label={`${n} di keranjang`}><Icon name="check" size={14} />{n}</span>}
              </div>
            );
          })}
          {!list.length && !groupCards.length && !addonCard && <div className="empty">{activeF ? (activeF.kind === 'terlaris' ? 'Belum ada penjualan pada periode ini.' : 'Tidak ada produk yang cocok dengan filter ini.') : <NoProducts loaded={!!loaded} />}</div>}
        </div>
      </div>

      {createPortal(side, document.body)}
      {satuan !== null && createPortal(<AddonPicker options={addonOps} initialQuery={satuan} onAdd={addSatuan} onCancel={() => setSatuan(null)} />, document.body)}
      {config && createPortal(
          <Configurator key={`${config.group}-${config.productId || ''}-${config.editIdx ?? ''}`} card={config.group} items={configItems} owner={owner} thumbs={thumbs} uangToko={settings?.uang_toko !== false} tujuan={storeCfg(settings).delivery.tujuan}
            initial={editing && editProduct ? { product: editProduct, choice: editing.choice, qty: editing.qty, note: editing.note } : editProduct ? { product: editProduct } : undefined}
            onAdd={(it) => addConfigured(it, config.editIdx)} onCancel={() => setConfig(null)} />, document.body)}
      {!cart.length && !drawer && <div className="tag-wrap cs-tag">
        <div className="cart-tag empty" data-testid="cart-tag-empty">
          <button className="tag-open" onClick={() => setDrawer(true)} data-testid="cart-open-empty">
            <span><span className="tag-count">Keranjang kosong</span><span className="tag-total" style={{ fontSize: 15 }}>Item custom</span></span>
          </button>
        </div>
      </div>}
      {cart.length > 0 && <div className="tag-wrap cs-tag">
        <div className="cart-tag" data-testid="cart-tag">
          <button className="tag-open" onClick={() => setDrawer(true)} aria-expanded={drawer} data-testid="cart-open">
            <span><span className="tag-count">{totals.qty} item · {paying ? 'lanjut bayar' : 'lihat keranjang'}</span><span className="tag-total">{rp(totals.total)}</span></span>
          </button>
        </div>
      </div>}

      {editIdx !== null && cart[editIdx] && (
        <ItemEditor locked={!!cart[editIdx].parts} item={cart[editIdx]} onClose={() => setEditIdx(null)}
          onSave={(it) => { setCart((c) => c.map((x, j) => (j === editIdx ? it : x))); setEditIdx(null); }}
          onRemove={() => { setCart((c) => c.filter((_, j) => j !== editIdx)); setEditIdx(null); }} />
      )}
      {custom && (
        <ItemEditor isNew item={{ name: 'Buket custom', qty: 1, price: 0, cost: 0, discount: 0, type: 'buket' }} onClose={() => setCustom(false)}
          onSave={(it) => { setCart((c) => [...c, it]); setFlash(cart.length); setDrawer(true); setCustom(false); }} />
      )}
      {engage && <EngageModal base={cartTotals(cart).subtotal - cartTotals(cart).item_discount} onClose={(r) => { setEngage(false); setPay(r); }} />}
      {fltEdit && <FilterManager filters={filters} sellable={sellable} onClose={() => setFltEdit(false)} />}
      {done && <Success order={done.order} results={done.results} onClose={() => setDone(null)} />}
    </div>
  );
}

/** v1.13: owner mengatur filter cepat Kasir: kata kunci (mis. Thumbelina) atau terlaris N hari. */
function FilterManager({ filters, sellable, onClose }: { filters: KasirFilter[]; sellable: Product[]; onClose: () => void }) {
  const [list, setList] = useState<KasirFilter[]>(filters);
  const [f, setF] = useState<{ label: string; kind: 'kata' | 'terlaris'; query: string; days: number; limit: number }>({ label: '', kind: 'kata', query: '', days: 30, limit: 12 });
  const count = (x: { kind: string; label: string; query?: string }) => x.kind === 'kata' ? sellable.filter((p) => p.catalog ? filterHit(p as CatalogProduct, x.query || x.label) : (x.query || x.label).toLowerCase().split(/\s+/).filter(Boolean).every((w) => p.name.toLowerCase().includes(w))).length : null;
  const n = f.kind === 'kata' && (f.query || f.label).trim() ? count(f) : null;
  const addOne = () => {
    const label = f.label.trim() || (f.kind === 'terlaris' ? `Terlaris ${f.days} hari` : f.query.trim());
    if (!label) return;
    setList([...list, f.kind === 'kata' ? { id: newId('kf'), label, kind: 'kata', query: (f.query.trim() || label).toLowerCase() } : { id: newId('kf'), label, kind: 'terlaris', days: f.days, limit: f.limit }]);
    setF({ ...f, label: '', query: '' });
  };
  const move = (i: number, d: number) => { const x = [...list]; const j = i + d; if (j < 0 || j >= x.length) return; [x[i], x[j]] = [x[j], x[i]]; setList(x); };
  async function persist() {
    await save<Settings>('settings', 'toko', { kasir_filters: list });
    toast('Filter Kasir disimpan');
    onClose();
  }
  return (
    <Modal title="Filter cepat Kasir" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary grow" onClick={persist} data-testid="filter-simpan">Simpan {list.length} filter</button></>}>
      <div className="stack" data-testid="filter-modal">
        <p className="muted small">Filter tampil sebagai tombol bintang di atas daftar produk Kasir, untuk semua kasir. Kata kunci mencari di nama, grup, dan varian SKU (semua kata harus cocok). Terlaris = SKU dengan jumlah terjual terbanyak dalam N hari terakhir.</p>
        {list.map((x, i) => (
          <div key={x.id} className="row kf-row" data-testid="filter-baris">
            <span className="grow"><b>{x.label}</b> <span className="muted small">{x.kind === 'terlaris' ? `${x.limit || 12} SKU terlaris ${x.days || 30} hari` : `kata kunci "${x.query || x.label}" · ${count(x)} SKU`}</span></span>
            <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Naikkan">↑</button>
            <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Turunkan">↓</button>
            <button className="btn small danger" onClick={() => setList(list.filter((y) => y.id !== x.id))}>Hapus</button>
          </div>
        ))}
        {!list.length && <div className="muted small">Belum ada filter.</div>}
        <div className="section-title">Tambah filter</div>
        <Seg value={f.kind} onChange={(kind) => setF({ ...f, kind })} options={[{ value: 'kata', label: 'Kata kunci' }, { value: 'terlaris', label: 'Terlaris' }]} />
        <div className="cols">
          <Field label="Nama tombol"><input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={f.kind === 'kata' ? 'Thumbelina' : `Terlaris ${f.days} hari`} data-testid="filter-label" /></Field>
          {f.kind === 'kata'
            ? <Field label="Kata kunci" hint={n !== null ? `${n} SKU cocok` : 'Kosong = sama dengan nama tombol'}><input value={f.query} onChange={(e) => setF({ ...f, query: e.target.value })} placeholder="thumbelina jute" data-testid="filter-kata" /></Field>
            : <Field label="Periode (hari)"><input type="number" min={1} value={f.days} onChange={(e) => setF({ ...f, days: Math.max(1, Number(e.target.value) || 30) })} /></Field>}
        </div>
        {f.kind === 'terlaris' && <Field label="Jumlah SKU ditampilkan"><input type="number" min={1} max={48} value={f.limit} onChange={(e) => setF({ ...f, limit: Math.max(1, Math.min(48, Number(e.target.value) || 12)) })} /></Field>}
        <button className="btn" onClick={addOne} disabled={f.kind === 'kata' && !(f.label.trim() || f.query.trim())} data-testid="filter-tambah">+ Tambah ke daftar</button>
      </div>
    </Modal>
  );
}

/**
 * v1.11: indikator stasiun cetak produksi pada perangkat yang mengirim tiket ke stasiun. v1.24.4: tiket tertunda membuka daftar
 * dengan tombol tindakan; juga tampil di perangkat yang tersambung ke printer perangkai agar bisa dijadikan stasiun.
 */
function StationChip() {
  const [dev, setDev] = useState<DeviceConfig | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const load = () => { getDeviceConfig().then(setDev); };
    load();
    window.addEventListener('device-config', load);
    return () => window.removeEventListener('device-config', load);
  }, []);
  const since = useMemo(() => new Date(Date.now() - 24 * 3600e3).toISOString(), []);
  const jobs = useLiveQuery(() => db.print_jobs.where('created_at').above(since).toArray(), [since]) || [];
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  const orders = useLiveQuery(async () => new Map((await db.orders.bulkGet(jobs.map((j) => j.order_id))).filter((o): o is Order => !!o).map((o) => [o.id, o])), [jobs.map((j) => j.order_id).join()]) || new Map<string, Order>();
  if (!dev) return null;
  const tickets = openTickets(jobs, orders);
  const h = stationHealth([...tickets, ...jobs.filter((j) => j.status === 'done')]);
  if (dev.printers.produksi.mode !== 'relay' && !(canBeStation(dev) && h.state === 'warn')) return null;
  const text = h.state === 'warn'
    ? `Stasiun cetak: ${h.stale + h.errors} tiket tertunda. Ketuk untuk mencetak atau menghapus`
    : h.state === 'wait' ? `Stasiun cetak: ${h.waiting} tiket dikirim` : h.lastPrinted ? `Stasiun cetak aktif · terakhir ${fmtTime(h.lastPrinted)}` : 'Stasiun cetak: belum ada tiket hari ini';
  return <><button type="button" className={`station-chip ${h.state}`} aria-label={text} title={text}
    data-testid="station-chip" onClick={() => (tickets.length ? setOpen(true) : toast(text, 'info'))}>
    <Icon name="print" />{h.state === 'warn' ? <>{h.stale + h.errors} tertunda</> : h.state === 'wait' ? h.waiting : null}
  </button>
    {open && createPortal(<StationPanel tickets={tickets} orders={orders} dev={dev} lastPrinted={h.lastPrinted} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function ItemEditor({ item, isNew, locked, onSave, onClose, onRemove }: { item: OrderItem; isNew?: boolean; locked?: boolean; onSave: (i: OrderItem) => void; onClose: () => void; onRemove?: () => void }) {
  const [it, setIt] = useState(item);
  const owner = useSession().user?.role === 'owner'; // v1.20: potongan item & HPP hanya untuk owner
  return (
    <Modal title={isNew ? 'Item custom' : 'Ubah item'} onClose={onClose}
      footer={<>
        {onRemove && <button className="btn danger" onClick={onRemove}>Hapus</button>}
        <button className="btn primary grow" disabled={!it.name || it.qty < 1} onClick={() => onSave(it)}>Simpan</button>
      </>}>
      <div className="stack">
        {!locked && <Field label="Nama"><input value={it.name} onChange={(e) => setIt({ ...it, name: e.target.value })} /></Field>}
        <div className="cols">
          <Field label="Jumlah"><input type="number" min={1} value={it.qty} onChange={(e) => setIt({ ...it, qty: Math.max(1, Number(e.target.value) || 1) })} /></Field>
          {!locked && <Field label="Harga satuan"><MoneyInput value={it.price} onChange={(price) => setIt({ ...it, price })} /></Field>}
        </div>
        {owner && <div className="cols">
          <Field label="Potongan item"><MoneyInput value={it.discount} onChange={(discount) => setIt({ ...it, discount: Math.min(discount, it.qty * it.price) })} /></Field>
          {isNew && <Field label="Modal per unit (HPP)"><MoneyInput value={it.cost} onChange={(cost) => setIt({ ...it, cost })} /></Field>}
        </div>}
        <Field label="Catatan item"><input value={it.note || ''} onChange={(e) => setIt({ ...it, note: e.target.value })} placeholder="mis. mawar merah 20 kuntum, wrapping hitam" /></Field>
      </div>
    </Modal>
  );
}

/**
 * Pop-up sesekali: tawarkan diskon ulasan Google Maps dan 1–2 pertanyaan survei yang diacak dari bank pertanyaan.
 * Kolom diskon, belanja minimal, dan budget per bulan diatur owner (Pengaturan › Promo, poin & ongkir).
 */
function EngageModal({ base, onClose }: { base: number; onClose: (r: EngageResult) => void }) {
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const cfg = storeCfg(settings).engage;
  const [sel, setSel] = useState<{ id: string; label: string; amount: number } | null>(null);
  const [ans, setAns] = useState<Record<string, string>>({});
  // diacak sekali saat pengaturan selesai dimuat, agar pertanyaan tidak berganti ketika kasir memilih jawaban
  const [qs, setQs] = useState<ReturnType<typeof pickSurvey> | null>(null);
  useEffect(() => { if (settings && !qs) setQs(pickSurvey(cfg.survey, Math.max(1, Math.min(2, cfg.per_popup || 2)))); }, [settings]); // eslint-disable-line
  // pemakaian budget bulan berjalan dari seluruh perangkat yang sudah tersinkron
  const monthOrders = useLiveQuery(() => db.orders.where('created_at').aboveOrEqual(monthStartIso()).toArray(), []) || [];
  const now = new Date();
  const usage = reviewUsage(monthOrders, monthKey(now));
  const budget = cfg.review_budget || 0;
  const left = budgetLeft(budget, usage.used);
  const tiers = reviewTiers(cfg).filter((t) => t.active !== false);
  const monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const qrSvg = useMemo(() => {
    if (!cfg.review_url) return '';
    const qr = qrcode(0, 'M');
    qr.addData(cfg.review_url);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [cfg.review_url]);
  const clean = () => Object.fromEntries(Object.entries(ans).filter(([, v]) => v));
  const finish = () => onClose({ reviewDiscount: sel?.amount || 0, reviewTier: sel?.label, survey: clean() });
  return (
    <Modal title="Sebelum bayar" onClose={() => onClose({ reviewDiscount: 0, survey: clean() })} wide
      footer={<>
        <button className="btn" onClick={() => onClose({ reviewDiscount: 0, survey: clean() })}>Lewati</button>
        <button className="btn primary grow" onClick={finish} data-testid="engage-next">Lanjut ke pembayaran</button>
      </>}>
      <div className="engage" data-testid="engage">
        <div className="stack">
          {qrSvg ? <div className="qr" dangerouslySetInnerHTML={{ __html: qrSvg }} /> : <div className="note warn">Link ulasan Google Maps belum diisi owner.</div>}
          <span className="muted small">Minta pelanggan memindai kode ini dan memberi ulasan di Google Maps.</span>
        </div>
        <div className="stack">
          <div>
            <h3>Ulasan Google Maps</h3>
            <p className="muted">Pilih diskon sesuai ulasan yang sudah dikirim dan ditunjukkan pelanggan.</p>
            {budget > 0 && (
              <div className="rbudget" data-testid="review-budget">
                <div className="row"><span>Sisa budget {monthName}</span><b>{rp(left)} <span className="muted">dari {rp(budget)}</span></b></div>
                <div className="meter"><i style={{ width: `${Math.min(100, (usage.used / budget) * 100)}%` }} /></div>
                <div className="muted small">Terpakai {rp(usage.used)} untuk {num(usage.count)} transaksi</div>
              </div>
            )}
            {base < (cfg.review_min_spend || 0) && <div className="note" data-testid="review-min">Belanja {rp(base)} di bawah minimal {rp(cfg.review_min_spend)}: diskon ulasan tidak berlaku.</div>}
            {budget > 0 && left <= 0 && <div className="note warn" data-testid="review-habis">Budget diskon ulasan {monthName} sudah habis.</div>}
            <div className="tiers">
              <button className={!sel ? 'on' : ''} onClick={() => setSel(null)}>Tidak ulasan</button>
              {tiers.map((t) => {
                const o = tierOffer(t, base, left, cfg.review_min_spend || 0);
                return (
                  <button key={t.id} className={sel?.id === t.id ? 'on' : ''} disabled={!!o.block} data-testid={`tier-${t.id}`}
                    onClick={() => setSel({ id: t.id, label: t.label, amount: o.amount })} title={o.block === 'budget' ? 'Melebihi sisa budget bulan ini' : undefined}>
                    <span>{t.label}</span><b>−{rp(o.amount)}</b>
                    {o.block && <i>{o.block === 'budget' ? 'melebihi sisa budget' : o.block === 'belanja' ? 'di bawah belanja minimal' : 'tidak aktif'}</i>}
                  </button>
                );
              })}
            </div>
            {!tiers.length && <div className="muted small">Owner belum mengatur kolom diskon ulasan.</div>}
          </div>
          {(qs || []).map((s) => (
            <div key={s.id} data-testid="survey-q">
              <h3>{s.q}</h3>
              <div className="chips small">
                {s.options.map((o) => <button key={o} className={ans[s.id] === o ? 'on' : ''} onClick={() => setAns({ ...ans, [s.id]: ans[s.id] === o ? '' : o })}>{o}</button>)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function Checkout({ items, engage, onClose, onDone, onSaving }: { onSaving: (busy: boolean) => void; items: OrderItem[]; engage: EngageResult; onClose: () => void; onDone: (o: Order, r: PrintResult[]) => void }) {
  const submitted = useRef(false);
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const cfg = storeCfg(settings);
  const florists = useFlorists();
  const customers = useLiveQuery(() => db.customers.toArray(), []) || [];
  const orders = useLiveQuery(() => db.orders.where('due_at').above(addDays(new Date(), -1).toISOString()).toArray(), []) || [];
  const [dev, setDev] = useState<DeviceConfig | null>(null);
  useEffect(() => { getDeviceConfig().then(setDev); }, []);
  const me = useSession().user;
  const isOwner = me?.role === 'owner';
  // v1.11: titik awal ongkir = cabang akun yang login (Putri → Cabang 1, Tiara → Toko Utama); owner boleh memilih
  const [originId, setOriginId] = useState<string | null>(null);
  const outletId = originId || (dev ? activeOutletId(dev, me) : '');
  const outlets = useLiveQuery(() => db.outlets.toArray(), []) || [];
  const outlet = outlets.find((o) => o.id === outletId);
  const [f, setF] = useState({
    name: '', phone: '', customerId: '' as string, fulfillment: 'sekarang' as Fulfillment, due: toLocalInput(new Date(Date.now() + 3 * 3600e3)),
    recipient: '', recipientPhone: '', address: '', mapsInput: '', fee: 0, card: '', notes: '', papan: null as Partial<Papan> | null, disc: 0, florist: '', floristId: '',
    method: 'Tunai', payType: 'lunas' as 'lunas' | 'dp' | 'nanti', dp: 0, received: 0, usePoints: false, register: false,
    idType: '', idName: '',
  });
  const prices = cfg.addons;
  const [pick, setPick] = useState<AddonPick>(() => ({ ...EMPTY_PICK, plastik: defaultPlastikQty(items) }));
  const touched = useRef({ plastik: false, kartu: false });
  const itemsKey = items.map((i) => `${i.product_id}:${i.qty}:${i.base_price ?? i.price}`).join('|');
  useEffect(() => { if (!touched.current.plastik) setPick((x) => ({ ...x, plastik: defaultPlastikQty(items) })); }, [itemsKey]); // eslint-disable-line
  const setP = (patch: Partial<AddonPick>) => setPick((x) => ({ ...x, ...patch }));
  const kartuSatuan = items.some((i) => i.product_id === 'addon-kartu'); // kartu ucapan sudah dibeli satuan: jangan ditagih lagi otomatis
  const high = addonHigh(items);
  const lain = useLiveQuery(() => db.products.filter((p) => isAddon(p) && isSellable(p)).toArray(), []);
  const lainUrut = useMemo(() => [...(lain || [])].sort((a, b) => a.name.localeCompare(b.name)), [lain]);
  const extras = useMemo(() => addonLines(pick, prices, high, lainUrut), [pick, prices, high, lainUrut]);
  const allItems = useMemo(() => [...items, ...extras], [items, extras]);
  // v1.12: sewa papan akrilik (jaminan identitas, batas kembali, ongkir pulang-pergi / tujuan tetap sudah di harga item)
  const kampus = rentalKampus(items);
  const hasRental = items.some((i) => i.choice?.sewa);
  const papanItem = items.find((i) => isPapan(i.name)); // v1.28: ucapan papan diisi saat pembayaran, dicetak dari Print Ucapan
  const ready = f.fulfillment === 'sekarang';
  const [geo, setGeo] = useState<GeoState | null>(null);
  // v1.17: hasil yang tertahan pengaman (di luar radius / rute janggal); ongkir tidak diisi sampai kasir memutuskan
  const [geoCheck, setGeoCheck] = useState<(GeoMeta & { point: LatLng; reasons: string[]; km?: number; source?: 'ors' | 'osrm'; minutes?: number }) | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [manualKm, setManualKm] = useState<string | null>(null); // terisi bila rute jalan gagal / kasir memilih isi km sendiri
  const [busy, setBusy] = useState(false);

  // pelanggan & poin
  const mn = memberNo(f.phone);
  const cust = customers.find((c) => c.id === f.customerId) || (mn ? customers.find((c) => !c.deleted && memberNo(c.phone) === mn) : undefined);
  const custMn = memberNo(cust?.phone) || mn;
  const isMember = !!cust?.member || (f.register && !!custMn);
  // nomor HP diisi lebih dulu: bila cocok dengan pelanggan tersimpan, data lainnya terisi otomatis
  const [filledFor, setFilledFor] = useState('');
  useEffect(() => {
    if (!cust || cust.id === filledFor) return;
    setFilledFor(cust.id);
    setF((x) => ({ ...x, customerId: cust.id, name: cust.name, address: x.address || cust.address || '', recipient: x.recipient, register: false }));
  }, [cust?.id]); // eslint-disable-line
  const custOrders = useLiveQuery(() => (cust ? db.orders.where('customer_id').equals(cust.id).toArray() : Promise.resolve([] as Order[])), [cust?.id]) || [];
  const balance = custOrders.filter((o) => !o.void).reduce((s, o) => s + (o.points_earned || 0) - (o.points_redeemed || 0), 0);

  const base = cartTotals(allItems);
  const goods = Math.max(0, base.subtotal - base.item_discount - f.disc - engage.reviewDiscount);
  const L = cfg.loyalty;
  const maxRedeem = L.enabled && cust && isMember && balance >= L.min_redeem ? Math.min(balance, Math.floor(goods / L.point_value)) : 0;
  const redeem = f.usePoints ? maxRedeem : 0;
  const pointsDisc = redeem * L.point_value;
  const fee = f.fulfillment === 'antar' && !(hasRental && kampus) ? f.fee : 0;
  const t = cartTotals(allItems, f.disc + engage.reviewDiscount + pointsDisc, fee);
  const earn = isMember ? pointsEarned(t.total, fee, L) : 0; // poin hanya untuk member
  const payAmount = f.payType === 'lunas' ? t.total : f.payType === 'dp' ? Math.min(f.dp, t.total) : 0;
  // v1.31: DP minimal menurut Pengaturan › Toko & cabang (owner boleh mengecualikan), tidak melebihi total setelah diskon
  const dpHit = minDownPayment(items, cfg.dpRule), dpRule = { ...dpHit, min: Math.min(dpHit.min, t.total) };
  const dpSyarat = `buket dengan harga dasar ≥ ${rp(cfg.dpRule.threshold)}`;
  const dpShort = dpRule.min > 0 && payAmount < dpRule.min;
  const dpBlock = dpShort && !isOwner;
  const change = f.method === 'Tunai' ? Math.max(0, f.received - payAmount) : 0;
  const cashError = cashIssue(f.method, payAmount, f.received);
  const dueIso = f.fulfillment === 'sekarang' ? null : fromLocalInput(f.due);
  const cap = settings?.daily_capacity || 0;
  const scheduled = dueIso ? scheduledQtyOn(orders, dayKey(dueIso), dayKey) : 0;
  const newQty = items.filter((i) => (i.type || 'buket') === 'buket').reduce((s, i) => s + i.qty, 0);
  const sugg = cashOptions(payAmount);
  const matches = f.name.trim().length >= 2 && !cust
    ? customers.filter((c) => !c.deleted && c.name.toLowerCase().includes(f.name.trim().toLowerCase())).slice(0, 4)
    : [];
  const needCustomer = f.payType !== 'lunas' || f.fulfillment !== 'sekarang';
  const rentalInfo = hasRental ? rentalDueBack(dueIso || new Date().toISOString(), items) : null;
  const rentalInvalid = hasRental && (!f.idType || !(f.idName.trim() || f.name.trim()));
  const issue = rentalInvalid ? 'Lengkapi jaminan sewa'
    : needCustomer && !f.name.trim() ? 'Isi nama pelanggan'
    : !ready && !dueIso ? 'Pilih jadwal pesanan'
    : f.fulfillment === 'antar' && geoBusy ? 'Menghitung ongkir…'
    : f.payType === 'dp' && (f.dp <= 0 || f.dp >= t.total) ? 'Periksa jumlah DP'
    : dpBlock ? 'Naikkan DP atau bayar lunas'
    : f.payType !== 'nanti' && !cfg.methods.includes(f.method) ? 'Pilih metode pembayaran'
    : cashError;
  const invalid = !!issue;

  const maxKm = cfg.delivery.max_km ?? 60;
  const applyKm = (km: number, source: 'ors' | 'osrm' | 'manual', point: LatLng | null, minutes?: number, meta: GeoMeta = {}) => {
    setGeoCheck(null);
    setGeo({ point, km, source, minutes, ...meta });
    const one = deliveryFee(km, cfg.delivery).fee;
    setF((x) => ({ ...x, fee: hasRental ? rentalFee(one, kampus) : one }));
  };
  const feeCalc = geo ? (() => {
    const r = deliveryFee(geo.km, cfg.delivery);
    const base = `${r.kmBilled.toLocaleString('id-ID')} km × ${rp(cfg.delivery.rate)} = ${rp(r.raw)}${r.usedMin ? ` → minimum ${rp(cfg.delivery.min)}` : r.fee !== r.raw ? ` → dibulatkan ${rp(r.fee)}` : ''}`;
    return hasRental ? `${base}; sewa: × 2 (antar + jemput) = ${rp(rentalFee(r.fee, null))}` : base;
  })() : '';
  const SRC: Record<string, string> = { ors: 'Rute jalan kendaraan (OpenRouteService)', osrm: 'Rute jalan kendaraan (OSRM, cadangan)', manual: 'Jarak diisi manual' };

  // Ongkir hasil rute hanya berlaku untuk titik dan cabang yang dipakai saat menghitung.
  function resetRoute() {
    setGeo(null);
    setGeoCheck(null);
    setManualKm(null);
    if (geo || geoCheck || manualKm !== null) setF(x => ({ ...x, fee: 0 }));
  }

  async function hitungOngkir() {
    const input = f.mapsInput.trim();
    if (!input) return;
    setGeoBusy(true);
    let point: LatLng | null = null;
    const meta: GeoMeta = { pointSource: 'pin' };
    setGeoCheck(null);
    try {
      const ref = outlet?.location || null;
      if (!ref) throw new Error('Lokasi toko belum diatur. Owner: Pengaturan › Toko & cabang › Lokasi toko.');
      point = parseLocalInput(input, ref);
      if (!point && (isShortMapsLink(input) || /^https?:\/\//i.test(input))) {
        // v1.17 (APK): link dibuka di WebView tersembunyi; JavaScript Google menulis pin tepat ke URL
        if (isNative()) {
          try { const n = await ThermalPrinter.resolveMapsUrl({ url: input, timeoutMs: 15000 }); if (Number.isFinite(n?.lat) && Number.isFinite(n?.lng)) point = { lat: n.lat, lng: n.lng }; }
          catch { /* lanjut ke server (geocoding alamat) */ }
        }
        if (!point) {
          const x = await api<LatLng & { exact: boolean; matched?: string }>('/api/geo/expand', { body: { url: input, ref, maxKm }, timeout: 30000 });
          point = { lat: x.lat, lng: x.lng };
          if (!x.exact) { meta.pointSource = 'alamat'; meta.label = x.matched || ''; }
        }
      }
      if (!point) throw new Error('Titik tidak terbaca. Tempel link Google Maps, Plus Code (mis. VP3+PR Stabat), atau koordinat.');
      // pengaman 1: titik di luar radius layanan → rute tidak dihitung
      const pre = routeCheck(ref, point, null, maxKm);
      if (!pre.ok) {
        setGeo(null); setManualKm(''); setF((x) => ({ ...x, fee: 0 }));
        setGeoCheck({ ...meta, point, reasons: pre.reasons });
        return;
      }
      // hanya rute jalan kendaraan; tidak ada perkiraan garis lurus
      const r = await api<{ km: number; source: 'ors' | 'osrm'; minutes?: number; orsError?: string }>('/api/geo/route', { body: { from: ref, to: point }, timeout: 20000 });
      meta.orsError = r.orsError || '';
      setManualKm(null);
      // pengaman 2: rute > 1,5 × radius atau > 3 × garis lurus → konfirmasi kasir
      const chk = routeCheck(ref, point, r.km, maxKm);
      if (!chk.ok) {
        setGeo(null); setF((x) => ({ ...x, fee: 0 }));
        setGeoCheck({ ...meta, point, reasons: chk.reasons, km: r.km, source: r.source, minutes: r.minutes });
        return;
      }
      applyKm(r.km, r.source, point, r.minutes, meta);
    } catch (e) {
      setGeo(null);
      setManualKm('');
      setF((x) => ({ ...x, fee: 0 }));
      toast((e as Error).message, 'err');
    } finally {
      setGeoBusy(false);
    }
  }

  async function submit() {
    if (submitted.current || invalid) return;
    submitted.current = true;
    setBusy(true);
    onSaving(true);
    try {
      const input: CheckoutInput = {
        items: allItems, outletId: outletId || undefined, orderDiscount: f.disc + engage.reviewDiscount + pointsDisc, extraFee: fee,
        customer: { id: cust?.id || null, name: f.name, phone: f.phone || cust?.phone || '', registerMember: f.register && !cust?.member }, fulfillment: f.fulfillment, dueAt: dueIso,
        recipientName: f.recipient, recipientPhone: f.recipientPhone, deliveryAddress: f.address,
        cardMessage: f.card, papan: papanItem && f.papan ? f.papan : undefined, notes: ready ? '' : f.notes, payMethod: f.method, payAmount, cashReceived: f.method === 'Tunai' && payAmount > 0 ? f.received : payAmount,
        // Ready = buket jadi, langsung diserahkan: tanpa perangkai
        florist: ready ? '' : f.florist, floristId: ready ? '' : f.floristId, manualDiscount: f.disc, reviewDiscount: engage.reviewDiscount, reviewTier: engage.reviewTier, survey: engage.survey,
        pointsRedeemed: redeem, pointsDiscount: pointsDisc, pointsEarned: earn,
        rental: rentalInfo ? { start: dueIso || new Date().toISOString(), due_back: rentalInfo.due, days: rentalInfo.days, kampus, id_type: f.idType, id_name: f.idName.trim() || f.name.trim(), returned_at: null } : null,
        delivery: f.fulfillment === 'antar' && geo ? { input: f.mapsInput, lat: geo.point?.lat ?? 0, lng: geo.point?.lng ?? 0, km: geo.km, km_source: geo.source, rate: cfg.delivery.rate, min: cfg.delivery.min, ...(geo.pointSource ? { point_source: geo.pointSource } : {}) } : null,
      };
      const order = await checkout(input);
      // Transaksi sudah tersimpan. Gangguan printer hanya perlu cetak ulang.
      const targets: PrintResult['target'][] = ready ? ['kasir'] : ['kasir', 'produksi'];
      const results = await printOrder(order, targets, { skipRelay: true }).catch((e) =>
        targets.map(target => ({ target, ok: false, mode: 'error', error: String(e) })));
      onDone(order, results);
    } catch (e) {
      submitted.current = false;
      toast('Gagal menyimpan: ' + (e as Error).message, 'err');
    } finally {
      onSaving(false);
      setBusy(false);
    }
  }

  /** Gambar rincian lengkap (item, diskon, ongkir, DP, pengambilan) untuk konfirmasi ulang ke pelanggan. */
  async function bagikan() {
    const head = await storeHeader(outletId || undefined);
    const fulLabel = f.fulfillment === 'sekarang' ? 'Ready (diambil sekarang)' : `${f.fulfillment === 'antar' ? 'Diantar' : 'Diambil'} ${dueIso ? new Date(dueIso).toLocaleString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : ''}`;
    const km = geo?.km ? `${(Math.ceil(geo.km * 10) / 10).toLocaleString('id-ID')} km` : '';
    const pay = f.payType === 'lunas' ? [] : f.payType === 'dp'
      ? [{ label: 'DP', value: rpS(payAmount) }, { label: 'Sisa saat ambil', value: rpS(t.total - payAmount) }]
      : [{ label: 'Dibayar saat ambil', value: rpS(t.total) }];
    const outcome = await shareDoc({
      ...head, title: 'RINCIAN PESANAN', status: 'BELUM DIBAYAR', at: new Date().toISOString(), customer: f.name.trim() || undefined,
      rows: rowsFromItems(allItems),
      summary: [
        { label: 'Subtotal', value: rpS(t.subtotal - t.item_discount) },
        ...(t.order_discount ? [{ label: 'Diskon', value: `−${rpS(t.order_discount)}` }] : []),
        ...(fee ? [{ label: `Ongkir${km ? ` (${km})` : ''}`, value: rpS(fee) }] : []),
        { label: 'Total', value: rpS(t.total), strong: true },
        ...pay,
      ],
      info: [
        { label: 'Pengambilan', value: fulLabel },
        ...(f.fulfillment === 'antar' && (f.recipient || f.address) ? [{ label: 'Penerima', value: [f.recipient, f.recipientPhone, f.address].filter(Boolean).join(' · ') }] : []),
        ...(f.card.trim() ? [{ label: 'Kartu ucapan', value: `"${f.card.trim()}"` }] : []),
        ...(dpRule.min > 0 ? [{ label: 'Ketentuan DP', value: `Minimal ${rpS(dpRule.min)}${cfg.dpRule.cara === 'persen' ? ` (${cfg.dpRule.percent}% dari buket ≥ ${rpS(cfg.dpRule.threshold)})` : ''}` }] : []),
      ],
      footer: SHARE_FOOTER,
    });
    notify(outcome);
  }

  return (
    <>
    <div className="cs-body" inert={busy}>
      <details className="pay-overview" data-testid="pay-overview">
        <summary><Icon name="bag" size={18} /> Ringkasan pesanan <b>{rp(cartTotals(items).total)}</b><Icon name="right" size={16} /></summary>
        {items.map((it,i) => <div key={i} className="row"><span>{it.qty} × {it.name}</span><b>{rp(it.qty * it.price - it.discount)}</b></div>)}
        <button className="btn small" onClick={onClose}>Ubah keranjang</button>
      </details>
      <div className="cs-pay" data-testid="checkout">
        <div className="stack">
          <div className="section-title">Pelanggan</div>
          <Field label="Nomor HP" hint={!cust && mn ? 'Nomor baru. Daftarkan member jika pelanggan setuju.' : undefined}>
            <div className={`lookup ${cust ? 'found' : ''}`}>
              <input inputMode="tel" value={f.phone} placeholder="08…" data-testid="cust-phone" aria-label="Nomor HP"
                onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, phone: v, customerId: memberNo(v) && memberNo(v) === memberNo(cust?.phone) ? x.customerId : '' })); }} />
              {cust && <span className="lookup-ok" aria-hidden="true"><Icon name="check" size={18} /></span>}
            </div>
          </Field>
          {cust && (
            <div className="found-card" data-testid="cust-found">
              <span className="avatar">{cust.name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
              <div className="grow"><b>{cust.name}</b>{cust.member ? <Badge tone="rose">member</Badge> : <Badge>bukan member</Badge>}
                <div className="muted">{[cust.address, cust.instagram && `IG ${cust.instagram}`, `${custOrders.filter((o) => !o.void).length} transaksi`].filter(Boolean).join(' · ')}</div></div>
            </div>
          )}
          <Field label={`Nama${needCustomer ? ' (wajib)' : ''}`}><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="cust-name" /></Field>
          {!cust && matches.length > 0 && (
            <div className="chips small"><span className="muted small">Pelanggan lama?</span>{matches.map((c) => <button key={c.id} onClick={() => setF({ ...f, customerId: c.id, phone: c.phone || f.phone })}>{c.name} {c.phone}</button>)}</div>
          )}
          {L.enabled && cust?.member && (
            <div className="loyal" data-testid="member">
              <Icon name="star" />
              <div className="grow"><b>Member {cust.phone} · {num(balance)} poin</b><div className="muted">{maxRedeem ? `Bisa ditukar ${num(maxRedeem)} poin = ${rp(maxRedeem * L.point_value)}` : `Minimal tukar ${num(L.min_redeem)} poin`}</div></div>
              {maxRedeem > 0 && <label className="check"><input type="checkbox" checked={f.usePoints} onChange={(e) => setF({ ...f, usePoints: e.target.checked })} />Tukar</label>}
            </div>
          )}
          {L.enabled && !cust?.member && (f.name.trim() || f.phone.trim() || cust) && (
            <div className="loyal off" data-testid="non-member">
              <Icon name="star" />
              <div className="grow">
                <label className="check"><input type="checkbox" checked={f.register} disabled={!custMn} onChange={(e) => setF({ ...f, register: e.target.checked })} data-testid="daftar-member" />
                  <span><b>Daftarkan member</b>{custMn ? ` · nomor member ${custMn}` : ''}</span></label>
                <div className="muted">{!custMn ? 'Isi nomor HP yang valid (08…) untuk mendaftar member.' : f.register ? `Transaksi ini mendapat poin${balance > 0 ? `; saldo lama ${num(balance)} poin ikut aktif` : ''}.` : 'Bukan member: transaksi ini tidak mendapat poin.'}</div>
              </div>
            </div>
          )}

          <div className="section-title">Pengambilan</div>
          <Seg value={f.fulfillment} onChange={(fulfillment) => setF({ ...f, fulfillment })}
            options={[{ value: 'sekarang', label: 'Ready' }, { value: 'ambil', label: 'Ambil nanti' }, { value: 'antar', label: 'Diantar' }]} />
          {f.fulfillment !== 'sekarang' && (
            <Field label="Tanggal dan jam" hint={cap ? <span className={scheduled + newQty > cap ? 'red' : ''}>Kapasitas {fmtDate(dueIso)}: {scheduled} + {newQty} dari {cap} buket</span> : undefined}>
              <input type="datetime-local" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} data-testid="due" />
            </Field>
          )}
          {f.fulfillment === 'antar' && (
            <>
              <div className="origin" data-testid="ongkir-asal">
                <Icon name="pin" size={16} />
                <span>Titik awal ongkir: <b>{outlet?.name || 'cabang belum diatur'}</b>{!outlet?.location && <span className="red"> · lokasi cabang belum diisi (Pengaturan › Toko &amp; cabang)</span>}</span>
                {isOwner && outlets.length > 1 && (
                  <select value={outletId} disabled={geoBusy} onChange={(e) => { resetRoute(); setOriginId(e.target.value); setF(x => ({ ...x, fee: 0 })); }} aria-label="Cabang asal pengiriman" data-testid="ongkir-asal-pilih">
                    {outlets.filter((o) => o.active !== false && !o.deleted).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                )}
              </div>
              <Field label="Titik antar" hint="Link Google Maps, Plus Code, atau koordinat">
                <div style={{ display: 'flex', gap: 8 }}>
                  <input value={f.mapsInput} readOnly={geoBusy} onChange={e => {
                    const mapsInput = e.target.value;
                    resetRoute();
                    setF(x => ({ ...x, mapsInput }));
                  }} placeholder="https://maps.app.goo.gl/… atau VP3+PR Stabat" data-testid="maps-input" />
                  <button className="btn" onClick={hitungOngkir} disabled={geoBusy || !f.mapsInput.trim()} data-testid="btn-ongkir"><Icon name="pin" size={18} />{geoBusy ? 'Menghitung…' : 'Hitung'}</button>
                </div>
              </Field>
              {geo && geo.km > 0 && <div className="calc" data-testid="ongkir-calc">{feeCalc}<br />{SRC[geo.source]}{geo.minutes ? ` · ± ${geo.minutes} menit berkendara` : ''}
                {geo.source === 'osrm' && geo.orsError ? <><br /><span className="muted" data-testid="ongkir-ors-error">OpenRouteService gagal: {geo.orsError}</span></> : null}
                {geo.point && <><br /><span data-testid="ongkir-titik">{geo.pointSource === 'alamat' ? <b className="red">Titik PERKIRAAN dari alamat{geo.label ? ` «${geo.label}»` : ''} (±1–2 km), periksa di peta.</b> : 'Titik: pin dari link/koordinat.'}</span>{' '}
                  <a href={mapsLink(geo.point)} target="_blank" rel="noreferrer" data-testid="ongkir-peta">Lihat di peta</a></>}
              </div>}
              {geoCheck && (
                <div className="note warn" data-testid="ongkir-warn">
                  <b>Ongkir belum diisi.</b> {geoCheck.reasons.join('; ')}.{geoCheck.pointSource === 'alamat' ? ` Titik diperkirakan dari alamat${geoCheck.label ? ` «${geoCheck.label}»` : ''}.` : ''}{' '}
                  <a href={mapsLink(geoCheck.point)} target="_blank" rel="noreferrer">Lihat titik di peta</a>. Minta pin dari pelanggan atau isi jarak km manual.
                  {geoCheck.km != null && geoCheck.source && (
                    <div style={{ marginTop: 8 }}><button type="button" className="btn small" data-testid="ongkir-pakai"
                      onClick={() => { const g = geoCheck; applyKm(g.km!, g.source!, g.point, g.minutes, { pointSource: g.pointSource, label: g.label, orsError: g.orsError }); }}>
                      Saya sudah cek, pakai {g2(geoCheck.km)} km</button></div>
                  )}
                </div>
              )}
              {manualKm !== null ? (
                <Field label="Jarak rute (km)" hint="Lihat jarak rute motor/mobil di Google Maps, lalu isi di sini">
                  <input inputMode="decimal" readOnly={geoBusy} value={manualKm} data-testid="km-manual" placeholder="mis. 6,8"
                    onChange={(e) => { setManualKm(e.target.value); const km = Number(e.target.value.replace(',', '.')); if (km > 0) applyKm(km, 'manual', geo?.point ?? null); else { setGeo(null); setF(x => ({ ...x, fee: 0 })); } }} />
                </Field>
              ) : <button type="button" className="linkish small" disabled={geoBusy} onClick={() => setManualKm('')}>Isi jarak km manual</button>}
              <div className="cols">
                <Field label="Nama penerima"><input value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} /></Field>
                <Field label="HP penerima"><input inputMode="tel" value={f.recipientPhone} onChange={(e) => setF({ ...f, recipientPhone: e.target.value })} /></Field>
              </div>
              <Field label="Alamat lengkap"><textarea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
              <Field label="Ongkir" hint="Terisi otomatis dari jarak; bisa diubah"><MoneyInput value={f.fee} onChange={(fee) => setF({ ...f, fee })} ariaLabel="Ongkir" /></Field>
            </>
          )}

          {ready ? (
            <p className="muted small" data-testid="ready-info">Langsung dibawa, tanpa tiket produksi.</p>
          ) : (
            <>
              <FloristPicker list={florists} name={f.florist} id={f.floristId}
                onPick={x => setF({ ...f, florist: x?.name || '', floristId: x?.id || '' })} />
              {!f.florist && <p className="field-hint warn pick-hint" data-testid="florist-warn"><Icon name="warning" />Pilih perangkai sebelum produksi.</p>}
            </>
          )}
          {hasRental && (
            <div className="stack rental-box" data-testid="sewa-box">
              <div className="section-title">Sewa papan akrilik</div>
              {kampus
                ? <p className="note small">Tujuan {kampus}: antar + jemput sudah termasuk di harga item, ongkir Rp 0.</p>
                : <p className="muted small">Ambil sendiri, atau diantar dengan ongkir pulang-pergi (2 × ongkir sekali jalan).</p>}
              {rentalInfo && <p className="small" data-testid="sewa-kembali">Batas kembali: <b>{fmtDate(rentalInfo.due)} {new Date(rentalInfo.due).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</b> ({rentalInfo.days} × 24 jam dari {f.fulfillment === 'sekarang' ? 'sekarang' : 'jadwal'})</p>}
              <Field group label="Jaminan kartu identitas asli (wajib)">
                <div className="chips small" data-testid="sewa-identitas">
                  {['KTP', 'SIM', 'KTM', 'Kartu pelajar', 'Lainnya'].map((x) => <button key={x} className={f.idType === x ? 'on' : ''} onClick={() => setF({ ...f, idType: x })}>{x}</button>)}
                </div>
              </Field>
              <Field label="Atas nama"><input value={f.idName} placeholder={f.name || 'Nama di kartu identitas'} onChange={(e) => setF({ ...f, idName: e.target.value })} data-testid="sewa-atas-nama" /></Field>
            </div>
          )}
          <CheckoutAddons pick={pick} prices={prices} high={high} extras={lainUrut} subtotal={cartTotals(extras).subtotal}
            edelweissEnabled={settings?.addons?.edelweiss != null}
            plasticQty={defaultPlastikQty(items)} onChange={patch => {
              if ('plastik' in patch) touched.current.plastik = true;
              if ('kartu' in patch) touched.current.kartu = true;
              setP(patch);
            }} />
          {papanItem && <details className="cash-choice" open data-testid="greeting-papan">
            <summary>Ucapan papan{isiPapan(f.papan) && <Icon name="check" />}</summary>
            <PapanIsian value={f.papan || {}} onChange={(x) => setF((y) => ({ ...y, papan: { ...UTUH_AWAL, papan: papanDari(papanItem.name), ...(y.papan || {}), ...x } }))} />
          </details>}
          <details className="cash-choice" data-testid="greeting">
            <summary>Kartu ucapan{!ready && ' & catatan'}{(f.card || (!ready && f.notes)) && <Icon name="check" />}</summary>
            <Field label="Kartu ucapan"><textarea rows={2} value={f.card} onChange={(e) => { const v = e.target.value; setF({ ...f, card: v }); if (!touched.current.kartu && !kartuSatuan) setP({ kartu: !!v.trim() }); }} placeholder="Happy graduation, Rina!" data-testid="card" /></Field>
            {!ready && <Field label="Catatan untuk perangkai"><textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="warna dominan pink" data-testid="notes" /></Field>}
          </details>
        </div>

        <div className="stack">
          <details className="cash-choice">
            <summary>Rincian & diskon{f.disc > 0 && <b>−{rp(f.disc)}</b>}</summary>
            <div className="sum">
            <div className="row"><span>Subtotal</span><span>{rp(t.subtotal - t.item_discount)}</span></div>
            <div className="row"><span>Diskon</span><MoneyInput value={f.disc} onChange={(disc) => setF({ ...f, disc })} ariaLabel="Diskon transaksi" /></div>
            {engage.reviewDiscount > 0 && <div className="row"><span>Diskon ulasan{engage.reviewTier ? ` (${engage.reviewTier})` : ' Google Maps'}</span><span>−{rp(engage.reviewDiscount)}</span></div>}
            {pointsDisc > 0 && <div className="row"><span>Tukar {num(redeem)} poin</span><span>−{rp(pointsDisc)}</span></div>}
            {fee > 0 && <div className="row"><span>Ongkir</span><span>{rp(fee)}</span></div>}
            {earn > 0 && <div className="row muted"><span>Poin didapat</span><span>+{num(earn)}</span></div>}
            </div>
          </details>
          <div className="section-title">Pembayaran</div>
          <Seg value={f.payType} onChange={(payType) => setF({ ...f, payType, received: 0, dp: payType === 'dp' && !f.dp ? dpAwal(t.total, dpRule.min, cfg.dpRule) : f.dp })}
            options={[{ value: 'lunas', label: 'Lunas' }, { value: 'dp', label: 'DP' }, ...(dpRule.min > 0 && !isOwner ? [] : [{ value: 'nanti' as const, label: 'Bayar nanti' }])]} />
          {dpRule.min > 0 && (f.payType !== 'lunas' || dpShort) && (
            <div className={`note ${dpShort ? 'warn' : ''} small`} data-testid="dp-wajib">
              <details className="dp-info"><summary>DP min. <b>{rp(dpRule.min)}</b></summary>
                {cfg.dpRule.cara === 'nominal' ? `Per transaksi, karena ada ${dpRule.lines} baris ${dpSyarat}. Pelanggan boleh membayar lebih.` : `${cfg.dpRule.percent}% × ${rp(dpRule.base)} untuk ${dpRule.lines} baris ${dpSyarat}.`}
              </details>
              {dpShort && (isOwner ? ' Owner boleh melanjutkan sebagai pengecualian.' : ' Naikkan jumlah DP atau bayar lunas.')}
            </div>
          )}
          {f.payType === 'dp' && <>
            <Field label="Jumlah DP" hint={`Sisa ditagih saat ambil: ${rp(t.total - payAmount)}`}><MoneyInput value={f.dp} onChange={(dp) => setF({ ...f, dp })} ariaLabel="Jumlah DP" /></Field>
            {dpPilihan(t.total, dpRule.min, cfg.dpRule).length > 1 && <div className="chips small" data-testid="dp-pilihan">{dpPilihan(t.total, dpRule.min, cfg.dpRule).map((x, i) => <button key={x} className={f.dp === x ? 'on' : ''} onClick={() => setF({ ...f, dp: x })}>{i ? `${cfg.dpRule.percent}%` : 'Minimal'} · {num(x)}</button>)}</div>}
          </>}
          {f.payType !== 'nanti' && (
            <>
              <PaymentMethods methods={cfg.methods} value={f.method} onChange={method => setF({ ...f, method, received: method === f.method ? f.received : 0 })} />
              {f.method === 'Tunai' && (
                <>
                  <Field label="Uang diterima"><MoneyInput value={f.received} onChange={(received) => setF({ ...f, received })} ariaLabel="Uang diterima" /></Field>
                  <div className="chips small">{sugg.map((x) => <button key={x} onClick={() => setF({ ...f, received: x })}>{x === payAmount ? 'Uang pas' : num(x)}</button>)}</div>
                  {f.received > 0 && <div className={cashError ? 'change red' : 'change'}>{cashError ? 'Kurang ' + rp(payAmount - f.received) : 'Kembalian ' + rp(change)}</div>}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
    <div className="cs-foot pay-actions">
      <div className="row total"><span>Total{fee ? ' + ongkir' : ''}</span><b data-testid="total">{rp(t.total)}</b></div>
      {issue && <div role="status" className="pay-issue">{issue}</div>}
      <div className="btns">
        <button className="icon-btn" disabled={busy} aria-label="Kembali ke keranjang" onClick={onClose} data-testid="kembali-keranjang"><Icon name="arrow" /></button>
        <button className="icon-btn" disabled={busy} aria-label="Bagikan rincian" onClick={bagikan} data-testid="bagikan-checkout"><Icon name="upload" /></button>
      </div>
      <button className="btn primary big" disabled={busy || invalid} onClick={submit} data-testid="btn-simpan">
        {busy ? 'Menyimpan…' : f.payType === 'lunas' ? <><Icon name="print" /> Simpan & cetak</>
          : f.payType === 'dp' ? 'Simpan DP · ' + rp(payAmount) : 'Simpan tanpa pembayaran'}
      </button>
    </div>
    </>
  );
}

export function Success({ order, results, onClose }: { order: Order; results: PrintResult[]; onClose: () => void }) {
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const payments = useLiveQuery(() => db.payments.where('order_id').equals(order.id).toArray(), [order.id]) || [];
  const [res, setRes] = useState(results);
  const [show, setShow] = useState<'struk' | 'tiket'>('struk');
  const label = (r: PrintResult) => r.mode === 'relay' ? 'dikirim ke perangkat ruang perangkai' : r.mode === 'none' ? 'printer belum diatur' : r.mode === 'system' ? 'dialog cetak dibuka' : r.ok ? `tercetak${(r.copies || 1) > 1 ? ` ${r.copies} salinan` : ''}` : `gagal: ${r.error}`;
  async function reprint(target: 'kasir' | 'produksi') {
    const r = await printOrder(order, [target], { copyLabel: target === 'kasir' ? 'CETAK ULANG' : undefined });
    setRes((x) => [...x.filter((y) => y.target !== target), ...r]);
    toast(r[0].ok ? 'Dikirim ke printer' : `Gagal: ${r[0].error}`, r[0].ok ? 'ok' : 'err');
  }
  const mine = useLiveQuery(() => (order.customer_id ? db.orders.where('customer_id').equals(order.customer_id).toArray() : Promise.resolve([] as Order[])), [order.customer_id]) || [];
  const bal = mine.filter((o) => !o.void).reduce((s, o) => s + (o.points_earned || 0) - (o.points_redeemed || 0), 0);
  const custRec = useLiveQuery(async () => (order.customer_id ? await db.customers.get(order.customer_id) : undefined), [order.customer_id]);
  const doc = show === 'struk' ? buildStruk(order, payments, settings, custRec?.member ? { pointsBalance: bal, memberNo: custRec.phone } : {}) : buildTiket(order, settings);
  return (
    <Modal title="Transaksi tersimpan" onClose={onClose} wide footer={<button className="btn primary big grow" onClick={onClose} autoFocus data-testid="btn-baru">Transaksi baru</button>}>
      <div className="success">
        <div className="stack">
          <div className="big-no" data-testid="order-no">{order.no}</div>
          <div className="muted">{rp(order.total)} · {order.fulfillment === 'sekarang' ? 'ready' : `${order.fulfillment === 'antar' ? 'antar' : 'ambil'} ${fmtDate(order.due_at)}`}{order.florist ? ` · perangkai ${order.florist}` : ''}</div>
          {(['kasir', 'produksi'] as const).map((tg) => {
            const r = res.find((x) => x.target === tg);
            return (
              <div key={tg} className={`print-row ${r && !r.ok ? 'bad' : ''}`} data-testid={`print-${tg}`}>
                <div><b>{tg === 'kasir' ? 'Struk pelanggan' : 'Tiket produksi'}</b><div className="muted">{r ? label(r) : tg === 'produksi' && order.fulfillment === 'sekarang' ? 'tidak dicetak (Ready, tanpa produksi)' : '-'}</div></div>
                <button className="btn" onClick={() => reprint(tg)}><Icon name="print" size={18} />Cetak ulang</button>
              </div>
            );
          })}
        </div>
        <div>
          <Seg value={show} onChange={setShow} options={[{ value: 'struk', label: 'Struk' }, { value: 'tiket', label: 'Tiket' }]} />
          <ReceiptPreview doc={doc} width={58} testId="preview" />
        </div>
      </div>
    </Modal>
  );
}
