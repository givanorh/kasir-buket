import { useMemo, useState } from 'react';
import { useLiveQuery } from '../lib/live';
import { db } from '../lib/db';
import { num, rp } from '../lib/format';
import { getDeviceConfig, newId, save, saveMany, stockLevels } from '../lib/store';
import { Empty, Field, Modal, MoneyInput, Sakelar, Seg, toast } from '../components/ui';
import { Icon } from '../components/icons';
import { fmtDate } from '../lib/format';
import { buildCatalogProduct, searchText, adaSakelar, carryOver, diKatalog, draftOf, isSellable, skuKey, type CatalogDraft, type CatalogInfo, parsePriceList, photoFrom, groupThumb, unitLabel, PLASTIK_FREE_MAX, isPembeda, productsFromRows, skuPrice, TEMPLATE_GUIDE, templateGrid, type CatalogProduct, type PriceRow } from '../lib/catalog';
import { parseXlsxGrid, parseCsv, writeXlsx } from '../lib/sheet';
import { setGroupThumb } from '../lib/photo';
import { PhotoSource } from '../components/PhotoSource';
import { CompositionEditor } from '../components/CompositionEditor';
import { CatalogEditor } from '../components/CatalogEditor';
import { PohonProduk } from '../components/PohonProduk';
import { saveFile } from '../lib/share';
import { useSession } from '../lib/session';
import { ADDON_FREE, ADDON_GROUPS, ADDON_KEYS, ADDON_LABEL, ADDON_UNIT, addonPrices, isAddon, type AddonKey, type AddonPrices } from '../lib/addons';
import type { Category, Product, ProductType, StockMove } from '../lib/types';

const TYPE_LABEL: Record<ProductType, string> = { buket: 'Buket', addon: 'Add-on', jasa: 'Jasa', bahan: 'Bahan baku' };

function listLabel(code: string) {
  if (!/^\d{2}(0[1-9]|1[0-2])$/.test(code)) return 'sebelumnya';
  return new Date(2000+Number(code.slice(0,2)), Number(code.slice(2))-1, 1).toLocaleDateString('id-ID', {month:'long',year:'numeric'});
}

function groupProducts(products: Product[]) {
  const groups = new Map<string,Product[]>();
  for (const p of products) {
    const key = p.catalog ? JSON.stringify([p.catalog.group,p.catalog.list]) : p.id;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(p);
  }
  return groups;
}

/** Ubah sakelar katalog. Satu produk cukup terlihat dari sakelarnya; beberapa sekaligus diberi notifikasi yang bisa diurungkan. */
async function aturKatalog(ps: Product[], on: boolean, nama: string) {
  const ubah = ps.filter((p) => diKatalog(p) !== on);
  if (!ubah.length) return;
  await saveMany(ubah.map((p) => ({ c: 'products' as const, id: p.id, patch: { katalog: on } })));
  if (ps.length > 1) toast(`${nama} ${on ? 'tampil di katalog' : 'disembunyikan dari katalog'}`, 'ok', { label: 'Urungkan', fn: () => void saveMany(ubah.map((p) => ({ c: 'products' as const, id: p.id, patch: { katalog: !on } }))) });
}

const KUNCI_TAMPILAN = 'kb_produk_tampilan';
const tampilanAwal = () => { try { return localStorage.getItem(KUNCI_TAMPILAN) === 'hierarki' ? 'hierarki' as const : 'simple' as const; } catch { return 'simple' as const; } };

export default function Produk() {
  const loaded = useLiveQuery(() => db.products.toArray(), []);
  const products = loaded || [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) || [];
  const stock = useLiveQuery(() => stockLevels(), []) || new Map<string, number>();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Product | null>(null);
  const [adj, setAdj] = useState<Product | null>(null);
  const [cats, setCats] = useState(false);
  const [imp, setImp] = useState(false);
  const [view, setView] = useState<'aktif' | 'arsip' | 'semua'>('aktif');
  const [addonEdit, setAddonEdit] = useState(false);
  const [tampilan, setTampilan] = useState<'simple' | 'hierarki'>(tampilanAwal); // v1.30, diingat per perangkat
  const catName = (id?: string) => categories.find((c) => c.id === id)?.name || '-';
  const list = useMemo(() => {
    const s = searchText(q);
    const now = new Date().toISOString();
    const words = s.split(/\s+/).filter(Boolean);
    return products
      .filter((p) => !p.deleted && words.every((w) => searchText([p.name,p.catalog?.group,p.catalog?.varian,p.catalog && unitLabel(p.catalog)].join(' ')).includes(w) || (p.sku || '').toLowerCase().includes(w)))
      .filter((p) => view === 'semua' || (view === 'aktif') === (isSellable(p, now) || (!!p.valid_from && p.valid_from > now)))
      .sort((a, b) => (a.catalog?.row ?? 1e6) - (b.catalog?.row ?? 1e6) || a.name.localeCompare(b.name));
  }, [products, q, view]);
  const statusOf = (p: Product) => {
    const now = new Date().toISOString();
    if (p.valid_from && p.valid_from > now) return `mulai ${fmtDate(p.valid_from)}`;
    if (p.valid_until && p.valid_until <= now) return 'arsip';
    if (p.valid_until) return `arsip mulai ${fmtDate(p.valid_until)}`;
    return p.active === false ? 'nonaktif' : '';
  };
  // Impor v1.0–1.2 membaca "harga_modal" Kasir Pintar yang ternyata = HPP satuan × stok. HPP asli = nilai itu ÷ stok awal impor.
  const importMoves = useLiveQuery(() => db.stock_moves.filter((m) => m.reason === 'impor').toArray(), []) || [];
  const fixes = useMemo(() => products.flatMap((p) => {
    if (!p.id.startsWith('kp-') || !(p.cost > p.price) || p.price <= 0) return [];
    const m = importMoves.find((x) => x.product_id === p.id);
    if (!m || m.qty <= 1 || p.cost % m.qty !== 0) return [];
    const unit = p.cost / m.qty;
    return unit <= p.price ? [{ p, stok: m.qty, unit }] : [];
  }), [products, importMoves]);
  async function applyFixes() {
    await saveMany(fixes.map((f) => ({ c: 'products' as const, id: f.p.id, patch: { cost: f.unit } })));
    toast(`HPP ${fixes.length} produk diperbaiki`);
  }
  const [manage,setManage] = useState(false);
  const [opened,setOpened] = useState<string|null>(null);
  const [chosen,setChosen] = useState<Record<string,string>>({});
  const [seed,setSeed] = useState<Product|null>(null);
  const [variantOf,setVariantOf] = useState<Product|null>(null); // v1.23: tambah varian pada jenis yang sudah ada
  const toko = useLiveQuery(() => db.settings.get('toko'), []);
  const thumbs = toko?.group_thumbs;
  const blank = (): Product => ({ id:'', name:'', type:'buket', price:0, cost:0, active:true });
  // v1.35: add-on terkumpul di satu baris "Add-on" (daftarnya sama dengan pembayaran dan kartu Add-on Kasir); saat mencari atau di Arsip muncul satu per satu
  const addonSatuBaris = !q.trim() && view !== 'arsip';
  const families = useMemo(() => groupProducts(addonSatuBaris ? list.filter((p) => !isAddon(p)) : list), [list, addonSatuBaris]);
  const addonList = useMemo(() => products.filter((p) => !p.deleted && isAddon(p)).sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const addonBawaan = ADDON_KEYS.filter((k) => k !== 'tileAtas' && (k !== 'edelweiss' || toko?.addons?.edelweiss != null));
  const kataCari = searchText(q).split(/\s+/).filter(Boolean);
  const barisAddon = loaded && view !== 'arsip' && (!kataCari.length || addonBawaan.some((k) => kataCari.every((w) => searchText(ADDON_LABEL[k]).includes(w))));
  const catalogGroups = useMemo(()=>groupProducts(products.filter(p=>!p.deleted && !!p.catalog)),[products]);

  function productLine(p: Product,title: string,category: string,price=p.price) {
    const level = stock.get(p.id) || 0;
    const meta = [category === '-' ? TYPE_LABEL[p.type] : category,statusOf(p),adaSakelar(p) && !diKatalog(p) ? 'tidak di katalog' : ''].filter(Boolean).join(' · ');
    return <>
      <button className="product-edit" aria-label={'Ubah '+p.name} onClick={()=>setEdit(p)}>
        <span><b>{title}</b>{meta && <span className="muted small">{meta}</span>}</span>
        <span className="family-price">{rp(price)}</span>
        <Icon name="right" size={16}/>
      </button>
      {p.track_stock && <button className={`btn small ${level <= (p.min_stock || 0) ? 'danger' : ''}`} onClick={()=>setAdj(p)}>Stok {num(level)}</button>}
      {adaSakelar(p) && <Sakelar on={diKatalog(p)} label={`Tampil di katalog: ${p.name}`} onChange={(on) => aturKatalog([p], on, p.name)} testid="sakelar-katalog" />}
    </>;
  }


  return (
    <div className="page">
      <div className="toolbar product-tools">
        <div className="search grow"><Icon name="search" /><input placeholder="Cari produk" aria-label="Cari produk" value={q} onChange={e=>{setQ(e.target.value);setOpened(null);setChosen({})}} /></div>
        <Seg value={tampilan} onChange={(v) => { setTampilan(v); try { localStorage.setItem(KUNCI_TAMPILAN, v); } catch { /* tetap berganti, hanya tidak diingat */ } }} options={[{ value: 'simple', label: 'Simple' }, { value: 'hierarki', label: 'Hierarki' }]} />
        <Seg value={view} onChange={setView} options={[{ value: 'aktif', label: 'Aktif' }, { value: 'arsip', label: 'Arsip' }, { value: 'semua', label: 'Semua' }]} />
        <button className="btn" data-testid="product-manage" onClick={() => setManage(true)}><Icon name="more" size={18}/>Kelola</button>
        <button className="btn primary" onClick={() => setEdit(blank())} data-testid="btn-produk-baru"><Icon name="plus" size={18}/>Produk</button>
      </div>
      {manage && <Modal title="Kelola produk" onClose={() => setManage(false)}>
        <div className="stack">
          <button className="btn" onClick={() => {setManage(false); setAddonEdit(true)}} data-testid="btn-harga-addon">Add-on</button>
          <button className="btn" onClick={() => {setManage(false); setCats(true)}}>Kategori</button>
          <button className="btn" onClick={() => {setManage(false); setImp(true)}} data-testid="btn-impor-harga"><Icon name="upload" size={18} />Impor daftar harga</button>
          <button className="btn" onClick={() => {setManage(false); downloadTemplate(products)}} data-testid="btn-template-harga"><Icon name="download" size={18}/>Unduh contoh Excel</button>
        </div>
      </Modal>}
      {addonEdit && <AddonListModal extras={addonList} onEdit={setEdit} onAdd={() => setEdit({...blank(), type:'addon'})} onClose={() => setAddonEdit(false)} />}
      {fixes.length > 0 && (
        <div className="note warn" data-testid="fix-hpp">
          <b>{fixes.length} produk hasil impor punya HPP lebih besar dari harga jual.</b> Penyebab: impor lama membaca nilai modal total (HPP × stok) dari Kasir Pintar. Contoh: {fixes[0].p.name}: {rp(fixes[0].p.cost)} ÷ stok {num(fixes[0].stok)} = {rp(fixes[0].unit)} per unit.
          <div style={{ marginTop: 8 }}><button className="btn small primary" onClick={applyFixes}>Perbaiki HPP {fixes.length} produk</button></div>
        </div>
      )}
      {tampilan === 'hierarki' ? (loaded ? <PohonProduk products={products} categories={categories} thumbs={thumbs} list={list} cari={q} onRinci={setEdit} onStok={setAdj} onBaru={(category_id) => setEdit({ ...blank(), category_id })} /> : <Empty>Memuat produk…</Empty>) :
      <div className="product-list" data-testid="product-list">
        {view !== 'arsip' && list.length > 0 && <div className="katalog-kepala muted small"><span>Sakelar mati: tidak tampil di layar Kasir dan halaman pelanggan.</span><b>Katalog</b></div>}
        {Array.from(families, ([key, group]) => {
          const first = group[0], c = first.catalog;
          if (!c) return <div className="trow product-single" key={key}>{productLine(first, first.name, catName(first.category_id))}</div>;
          const kinds = new Map<string, Product[]>();
          for (const p of group) {
            const k = p.catalog!.varian || 'Standar';
            if (!kinds.has(k)) kinds.set(k, []);
            kinds.get(k)!.push(p);
          }
          const all = catalogGroups.get(key) || group;
          const picture = groupThumb(group as CatalogProduct[], thumbs?.[c.group]).photo;
          const prices = group.map(p => skuPrice(p as CatalogProduct, all as CatalogProduct[]));
          const min = Math.min(...prices), max = Math.max(...prices);
          const expanded = opened === key || (opened === null && !!q.trim() && families.size <= 3);
          const selected = kinds.has(chosen[key]) ? chosen[key] : Array.from(kinds.keys())[0];
          const rows = kinds.get(selected)!.slice().sort((a,b) => (a.catalog!.jumlah||0)-(b.catalog!.jumlah||0));
          const sample = rows.find(p=>isSellable(p) && p.catalog?.jumlah);
          const bisa = group.filter(adaSakelar), nyala = bisa.filter(diKatalog).length;
          return <section key={key} className={'family' + (expanded ? ' expanded' : '')}>
            <div className="family-top">
            <button className="family-head" data-testid="family" aria-expanded={expanded} onClick={() => setOpened(expanded ? '' : key)}>
              <span className="family-photo" style={picture ? {backgroundImage: `url(${picture})`} : undefined}>{!picture && <Icon name="flower" size={26}/>}</span>
              <span className="family-name"><b>{c.group}</b><span className="muted">{group.length} pilihan{view !== 'aktif' || statusOf(first) ? ' · '+listLabel(c.list) : ''}{statusOf(first) ? ' · '+statusOf(first) : ''}{nyala < bisa.length ? ` · ${nyala || 'tidak'} di katalog` : ''}</span></span>
              <span className="family-price">{min === max ? rp(min) : 'Mulai '+rp(min)}</span>
              <Icon name="right" size={18}/>
            </button>
            {bisa.length > 0 && <Sakelar on={nyala > 0} label={`Tampil di katalog: ${c.group}, ${bisa.length} pilihan`} onChange={(on) => aturKatalog(bisa, on, `${c.group} (${bisa.length} pilihan)`)} testid="sakelar-keluarga" />}
            </div>
            {expanded && <div className="family-body">
              <div className="chips" role="group" aria-label="Varian">
                {Array.from(kinds.keys(), name => <button key={name} aria-pressed={name === selected} className={name === selected ? 'on' : ''} onClick={()=>setChosen(prev=>({...prev,[key]:name}))}>{name}</button>)}
              </div>
              {rows.map(p=>{
                const info = p.catalog!;
                const extra = isPembeda(info,all as CatalogProduct[]) ? info.wajib.map(a=>a.name).join(' + ') : '';
                const title = [unitLabel(info) || p.name, extra].filter(Boolean).join(' · ');
                return <div className="family-item" key={p.id}>{productLine(p,title,'',skuPrice(p as CatalogProduct,all as CatalogProduct[]))}</div>;
              })}
              <div className="row-btns size-add">
              {sample && <button className="btn small" data-testid="add-size" onClick={() => {
                setSeed(sample); setEdit({...blank(), category_id:sample.category_id, catalog:sample.catalog, public:sample.public});
              }}><Icon name="plus" size={17}/>Tambah ukuran</button>}
              {isSellable(rows[0]) && <button className="btn small" data-testid="add-variant" onClick={() => {
                setVariantOf(rows[0]); setEdit({...blank(), category_id:rows[0].category_id, catalog:rows[0].catalog, public:rows[0].public});
              }}><Icon name="plus" size={17}/>Tambah varian</button>}
              </div>
            </div>}
          </section>;
        })}
        {barisAddon && <section className="family" key="addon">
          <button className="family-head" data-testid="baris-addon" onClick={() => setAddonEdit(true)}>
            <span className="family-photo"><Icon name="plus" size={26}/></span>
            <span className="family-name"><b>Add-on</b><span className="muted">{addonList.length} buatan sendiri, {addonBawaan.length} bawaan</span></span>
            <Icon name="right" size={18}/>
          </button>
        </section>}
        {!families.size && !barisAddon && <Empty>{!loaded ? 'Memuat produk…' : q ? 'Tidak ada produk yang cocok.' : 'Belum ada produk.'}</Empty>}
      </div>}
      {edit && <ProductForm p={edit} seed={seed} variantOf={variantOf} products={products} categories={categories} onClose={saved => {
        setEdit(null); setSeed(null); setVariantOf(null);
        // varian baru langsung terbuka agar ukuran berikutnya bisa ditambah dari situ
        if (saved) { const key = JSON.stringify([saved.group,saved.list]); setOpened(key); setChosen(prev=>({...prev,[key]:saved.varian || 'Standar'})); }
      }} />}
      {adj && <StockAdjust p={adj} current={stock.get(adj.id) || 0} onClose={() => setAdj(null)} />}
      {cats && <CategoryManager categories={categories} onClose={() => setCats(false)} />}
      {imp && <PriceListImport products={products} onClose={() => setImp(false)} />}
    </div>
  );
}

/** v1.13: template daftar harga ideal (.xlsx): lembar "Daftar Harga" berisi SKU yang sedang dijual + lembar "Petunjuk". */
async function downloadTemplate(products: Product[]) {
  const now = new Date().toISOString();
  const items = products.filter((p) => p.catalog && isSellable(p, now)) as (Product & CatalogProduct)[];
  const x = writeXlsx([
    { name: 'Daftar Harga', rows: templateGrid(items), widths: [16, 18, 38, 8, 9, 12, 28, 28, 9, 10, 10, 8, 34] },
    { name: 'Petunjuk', rows: TEMPLATE_GUIDE, widths: [18, 96, 40] },
  ]);
  await saveFile(new Blob([x as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `template-daftar-harga${items.length ? '-' + items[0].catalog!.list : ''}.xlsx`);
  toast(items.length ? `Template berisi ${items.length} SKU daftar harga yang berlaku` : 'Template contoh diunduh');
}

function ProductForm({ p, seed, variantOf, products, categories, onClose }: { p: Product; seed: Product|null; variantOf: Product|null; products: Product[]; categories: Category[]; onClose: (saved?: CatalogInfo) => void }) {
  const [f, setF] = useState(p);
  const [saving, setSaving] = useState(false);
  const owner = useSession().user?.role === 'owner';
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const [kind, setKind] = useState<'varian' | 'biasa' | 'addon'>(p.catalog ? 'varian' : p.type === 'addon' ? 'addon' : 'biasa');
  const bouquet = kind === 'varian' || (kind === 'biasa' && f.type === 'buket');
  const composition = bouquet ? (f.composition || []).map(row => ({ ...row, name: row.name.trim() })) : [];
  const incomplete = composition.some(row => !row.name || !Number.isFinite(row.qty) || row.qty <= 0);
  const [draft, setDraft] = useState<CatalogDraft>(() => {
    const d = draftOf(p.catalog ? (p as CatalogProduct) : undefined);
    if (variantOf) {
      // jenis & bahan tetap; tingkat pertama (mis. bentuk Biasa/Kriwil, ukuran papan) ikut bila varian bertingkat
      const first = variantOf.catalog!.varian.split(' · ');
      return { ...draftOf(), jenis: d.jenis, bahan: d.bahan, levels: [first.length > 1 ? first[0] : '', '', ''], plastik: d.plastik, publik: d.publik };
    }
    if (!seed) return d;
    // Jangan mewariskan harga, HPP, potongan tanpa bunga, atau add-on opsional yang spesifik untuk ukuran lama.
    return { ...d, jumlah: 0, harga: 0, opsional: [], tanpa_bunga: undefined, deskripsi: undefined };
  });
  // nama ikut otomatis selama sama dengan nama bentukan (impor / isian); nama yang pernah diubah manual dipertahankan
  const [nameTouched, setNameTouched] = useState(() => !!p.id && !!p.catalog && p.name !== buildCatalogProduct(draftOf(p as CatalogProduct), products as CatalogProduct[], p as CatalogProduct).product.name);
  const built = kind === 'varian' ? buildCatalogProduct(draft, products as (CatalogProduct & { category_id?: string })[], p.id && p.catalog ? (p as CatalogProduct) : undefined) : null;
  const shownName = built && !nameTouched ? built.product.name : f.name;
  // foto per SKU; buket uang yang belum berfoto menampilkan pinjaman dari ukuran lain (tidak ikut disimpan)
  const cat = built?.product.catalog || p.catalog;
  const group = cat ? (products.filter((x) => x.catalog?.group === cat.group && x.catalog.list === cat.list && !x.deleted && x.id !== p.id) as (Product & CatalogProduct)[]) : [];
  const self = { ...f, id: built?.id || f.id, catalog: cat } as Product & CatalogProduct;
  const groupWithSelf = cat ? [...group, self] : [];
  const pinjam = cat ? photoFrom(self, groupWithSelf) : {};
  const shown = f.photo || pinjam.photo;
  const chosen = cat ? settings?.group_thumbs?.[cat.group] : undefined;
  const isThumb = !!p.id && !!chosen && !!p.photo && skuKey(chosen) === skuKey(p.id);
  const nameMissing = !!variantOf && !draft.levels[variantOf.catalog!.varian.includes(' · ') ? 1 : 0].trim();
  const sizeMissing = !!seed && (!Number.isSafeInteger(draft.jumlah) || draft.jumlah < 1);
  const duplicate = seed && built && draft.jumlah ? products.find(x => !x.deleted && x.catalog && x.catalog.group === built.product.catalog.group &&
      x.catalog.varian === built.product.catalog.varian && x.catalog.jumlah === draft.jumlah && isSellable(x) &&
      x.catalog.wajib.map(w=>w.name).join('+') === draft.wajib.map(w=>w.name).join('+')) : null;
  async function submit() {
    if (saving || sizeMissing || nameMissing || duplicate) return;
    setSaving(true);
    try { await persist(); } catch { toast('Produk gagal disimpan', 'err'); }
    finally { setSaving(false); }
  }
  async function persist() {
    if (built) {
      if (built.errors.length) { toast(built.errors[0], 'err'); return; }
      const now = new Date().toISOString();
      const { photo } = f;
      const photoChanged = photo !== p.photo;
      const writes: { c: 'products' | 'categories'; id: string; patch: Record<string, unknown> }[] = [];
      if (!categories.some((c) => c.id === built.category.id && !c.deleted)) writes.push({ c: 'categories', id: built.category.id, patch: { name: built.category.name, sort: 100 + categories.length, deleted: false } });
      writes.push({ c: 'products', id: built.id, patch: {
        ...built.product, composition, name: shownName.trim() || built.product.name, sku: f.sku || undefined, cost: f.cost || 0, active: f.active !== false, category_id: built.category.id,
        track_stock: !!f.track_stock, min_stock: f.min_stock || 0,
        // ID varian dibentuk dari isinya: menambah lagi varian yang pernah dihapus harus mencabut tanda hapus lama
        ...(built.isNew ? { deleted: false, valid_from: null, valid_until: null, katalog: null, created_at: now } : {}),
        ...(photoChanged && photo ? { photo } : {}),
      } });
      await saveMany(writes);
      toast(built.isNew ? `${shownName} ditambahkan` : 'Produk disimpan');
      onClose(built.isNew ? built.product.catalog : undefined);
      return;
    }
    const id = f.id || newId('pr');
    const { id: _, created_at, updated_at, photo, ...rest } = f;
    const photoChanged = photo !== p.photo;
    await save<Product>('products', id, { ...rest, composition, ...(f.type === 'addon' ? { tampil: 'checkout' as const } : {}), ...(photoChanged || !p.id ? { photo } : {}) });
    toast('Produk disimpan');
    onClose();
  }
  return (
    <Modal title={seed ? 'Tambah ukuran' : variantOf ? 'Tambah varian' : p.type === 'addon' && !p.id ? 'Tambah add-on' : p.id ? 'Ubah produk' : 'Produk baru'} onClose={() => !saving && onClose()} wide={kind === 'varian' && !seed && !variantOf}
      footer={<>
        {p.id && <button className="btn danger" onClick={async () => { if (confirm('Hapus produk ini?')) { await save<Product>('products', p.id, { deleted: true, active: false }); onClose(); } }}>Hapus</button>}
        <button className="btn primary grow" disabled={saving || incomplete || !!duplicate || sizeMissing || nameMissing || (built ? built.errors.length > 0 : !f.name.trim() || (!p.id && bouquet && !(f.price>0)))} onClick={submit} data-testid="btn-simpan-produk">{saving ? 'Menyimpan…' : seed ? 'Simpan ukuran' : variantOf ? 'Simpan varian' : 'Simpan'}</button>
      </>}>
      <div className="stack">
        {!p.id && !seed && !variantOf && p.type !== 'addon' && <Seg value={kind} onChange={next => {
          setKind(next);
          setF({ ...f, type: next === 'addon' ? 'addon' : 'buket' });
        }} options={[{ value: 'biasa', label: 'Produk satuan' }, { value: 'varian', label: 'Dengan varian' }, { value: 'addon', label: 'Add-on' }]} />}
        {kind === 'addon' && !p.id && <p className="muted small">Ditawarkan saat pembayaran dan dijual satuan di kartu Add-on Kasir. Sakelarnya di daftar Add-on bisa menyembunyikannya dari katalog.</p>}
        {!seed && !variantOf && <div className="photo-row product-photo">
          <div className="stack" style={{ gap: 6 }}>
            <label htmlFor="produk-foto-file" className="photo ig" style={{ backgroundImage: shown ? `url(${shown})` : undefined }} data-testid="produk-foto">
              {!shown && 'Foto 4:5'}
            </label>
            <PhotoSource inputId="produk-foto-file" has={!!f.photo} onPhoto={photo => setF(prev => ({ ...prev, photo }))} />
            {owner && cat && p.photo && p.id && (isThumb
              ? <span className="muted small" data-testid="thumb-aktif">Thumbnail grup</span>
              : <button type="button" className="btn small ghost" onClick={async () => { await setGroupThumb(cat.group, p.id); toast(`Foto ini menjadi thumbnail ${cat.group}`); }} data-testid="jadikan-thumb">Jadikan foto thumbnail</button>)}
          </div>
          <div className="grow stack">
            <Field label={kind === 'addon' ? 'Nama add-on' : 'Nama produk'} hint={built && !nameTouched ? 'Otomatis dari jenis, bahan, varian, jumlah' : undefined}>
              <input value={shownName} onChange={(e) => { setNameTouched(true); setF({ ...f, name: e.target.value }); }} data-testid="produk-nama" />
            </Field>
            {!built && <Field label={bouquet ? "Harga jual per buket" : "Harga jual"}><MoneyInput value={f.price} onChange={(price) => setF({ ...f, price })} ariaLabel="Harga jual" /></Field>}
            {kind === 'addon' && <Field label="Satuan (opsional)"><input value={f.unit || ''} onChange={e => setF({ ...f, unit: e.target.value })} placeholder="Mis. lembar, pcs" data-testid="addon-satuan" /></Field>}
            {built?.product.catalog.group && <span className="muted small" data-testid="pf-grup">Grup kasir · {built.product.catalog.group}</span>}
          </div>
        </div>}
        {variantOf && <div className="size-context"><b>{variantOf.catalog?.group}</b><div>Varian baru</div></div>}
        {seed && <div className="size-context"><b>{seed.catalog?.group}</b><div>{seed.catalog?.varian || 'Standar'}</div></div>}
        {built ? (
          <CatalogEditor sizeOnly={!!seed} variantOnly={!!variantOf} draft={draft} setDraft={setDraft} products={products as CatalogProduct[]} catalog={built.product.catalog} />
        ) : null}
        {duplicate ? <div className="note warn">Ukuran ini sudah ada. Ubah harga pada ukuran yang tersedia.</div> :
          built?.errors.filter(e => !e.includes('wajib diisi')).map(e=><div key={e} className="note warn small" data-testid="pf-galat">{e}</div>)}
        {bouquet && <details className="cash-choice" data-testid="composition-options" open={!!p.composition?.length}>
          <summary>Isi buket{f.composition?.length ? ' · '+f.composition.length+' bahan' : ' (opsional)'}</summary>
          <CompositionEditor rows={f.composition || []} onChange={composition => setF({ ...f, composition })} />
        </details>}
        {incomplete && <div className="field-hint warn">Isi nama bahan dan jumlah lebih dari nol.</div>}
        <details className="cash-choice product-extra" data-testid="product-extra">
          <summary>{built ? 'Modal, stok & detail lainnya' : 'Kategori, modal & detail lainnya'}</summary>
          <div className="stack">
          {!built && <>
            {kind !== 'addon' && <Field label="Jenis produk" group><Seg value={f.type} onChange={type => {
              setF({ ...f, type }); setKind(type === 'addon' ? 'addon' : 'biasa');
            }} options={(Object.keys(TYPE_LABEL) as ProductType[]).filter(t => p.id || t !== 'addon').map(value => ({value, label: TYPE_LABEL[value]}))} /></Field>}
            <Field label="Kategori">
              <select value={f.category_id || ''} onChange={e => setF({ ...f, category_id: e.target.value })}>
                <option value="">Tanpa kategori</option>
                {categories.filter(c => !c.deleted).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </>}
          <Field label="Kode produk (opsional)"><input value={f.sku || ''} onChange={e=>setF({...f,sku:e.target.value})} /></Field>
          {cat && <span className="muted small">Daftar harga {listLabel(cat.list)}</span>}
        <Field label="HPP/modal per unit" hint={(built ? draft.harga : f.price) ? `Laba per unit ${rp((built ? draft.harga : f.price) - f.cost)} dari harga dasar` : undefined}><MoneyInput value={f.cost} onChange={(cost) => setF({ ...f, cost })} ariaLabel="HPP" /></Field>
        {f.cost > 0 && (built ? draft.harga : f.price)>0 && <span className="muted small">Margin {Math.round((1-f.cost/(built ? draft.harga : f.price))*100)}%</span>}
        <label className="check"><input type="checkbox" checked={!!f.track_stock} onChange={(e) => setF({ ...f, track_stock: e.target.checked })} /> Lacak stok (untuk buket siap jual, add-on, bahan)</label>
        {f.track_stock && <Field label="Stok minimum (peringatan)"><input type="number" value={f.min_stock || 0} onChange={(e) => setF({ ...f, min_stock: Number(e.target.value) })} /></Field>}
        <label className="check"><input type="checkbox" checked={f.active !== false} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Aktif (bisa dijual)</label>
        {pinjam.from && <p className="muted small" data-testid="foto-pinjam">Belum ada foto sendiri, menampilkan foto {unitLabel(pinjam.from.catalog!)}. Unggah foto untuk ukuran ini; ukuran lain tidak ikut berubah.</p>}
        <Field label="Deskripsi" hint={cat ? 'Tampil di panel Kasir saat varian ini dipilih' : undefined}>
          <textarea rows={2} value={built ? draft.deskripsi || '' : f.description || ''} placeholder={cat?.deskripsi || ''} data-testid="produk-deskripsi"
            onChange={(e) => (built ? setDraft({ ...draft, deskripsi: e.target.value }) : setF({ ...f, description: e.target.value }))} />
        </Field>
        </div></details>
      </div>
    </Modal>
  );
}

function StockAdjust({ p, current, onClose }: { p: Product; current: number; onClose: () => void }) {
  const [mode, setMode] = useState<'stok_masuk' | 'opname' | 'rusak'>('stok_masuk');
  const [qty, setQty] = useState(0);
  const [note, setNote] = useState('');
  const delta = mode === 'stok_masuk' ? qty : mode === 'rusak' ? -qty : qty - current;
  async function submit() {
    if (!delta) return onClose();
    const cfg = await getDeviceConfig();
    await save<StockMove>('stock_moves', newId('m'), { product_id: p.id, outlet_id: cfg.outletId, qty: delta, reason: mode, note });
    toast(`Stok ${p.name}: ${current} → ${current + delta}`);
    onClose();
  }
  return (
    <Modal title={`Stok · ${p.name}`} onClose={onClose} footer={<button className="btn primary grow" onClick={submit}>Simpan ({delta >= 0 ? '+' : ''}{delta})</button>}>
      <div className="stack">
        <div className="muted">Stok sekarang: <b>{current}</b></div>
        <Seg value={mode} onChange={setMode} options={[{ value: 'stok_masuk', label: 'Stok masuk' }, { value: 'opname', label: 'Opname (hitung fisik)' }, { value: 'rusak', label: 'Rusak/layu' }]} />
        <Field label={mode === 'opname' ? 'Jumlah fisik' : 'Jumlah'}><input type="number" min={0} value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value)))} /></Field>
        <Field label="Catatan"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function CategoryManager({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const list = categories.filter((c) => !c.deleted).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return (
    <Modal title="Kategori" onClose={onClose}>
      <div className="stack">
        {list.map((c) => (
          <div key={c.id} className="row">
            <input defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && save<Category>('categories', c.id, { name: e.target.value })} />
            <button className="btn small danger" onClick={() => save<Category>('categories', c.id, { deleted: true })}>Hapus</button>
          </div>
        ))}
        <div className="row">
          <input placeholder="Kategori baru" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={!name} onClick={async () => { await save<Category>('categories', newId('cat'), { name, sort: list.length + 1 }); setName(''); }}>Tambah</button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * v1.12: impor daftar harga varian dari Excel. Produk baru diberi ID deterministik per versi daftar harga; produk lama
 * diarsipkan (valid_until = tanggal berlaku), sehingga histori transaksi tidak berubah dan harga lama tidak tertimpa.
 */
function PriceListImport({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const [rows, setRows] = useState<PriceRow[] | null>(null);
  const [warn, setWarn] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const today = new Date();
  const [from, setFrom] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  const [archive, setArchive] = useState(true);
  const [busy, setBusy] = useState(false);
  const list = from.slice(2, 4) + from.slice(5, 7); // versi = YYMM tanggal berlaku, mis. 2612
  const plan = rows ? productsFromRows(rows, list) : null;
  const newIds = new Set(plan?.products.map((p) => p.id) || []);
  const fromIso = new Date(`${from}T00:00:00`).toISOString();
  const toArchive = products.filter((p) => !p.deleted && p.type !== 'bahan' && p.type !== 'addon' && !newIds.has(p.id) && p.active !== false && !(p.valid_until && p.valid_until <= fromIso));
  async function read(file: File) {
    try {
      setFileName(file.name);
      const grid = file.name.toLowerCase().endsWith('.xlsx') ? await parseXlsxGrid(await file.arrayBuffer()) : parseCsv(await file.text());
      const r = parsePriceList(grid);
      setRows(r.rows);
      setWarn(r.warnings);
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function publish() {
    if (!plan) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const writes = [
        ...plan.categories.map((c) => ({ c: 'categories' as const, id: c.id, patch: { name: c.name, sort: c.sort, deleted: false } })),
        ...carryOver(plan.products as (typeof plan.products[number] & { photo?: string; description?: string })[], products as CatalogProduct[]).map(({ id, ...p }) => ({ c: 'products' as const, id, patch: { ...p, deleted: false, valid_from: fromIso > now ? fromIso : null, valid_until: null } })),
        ...(archive ? toArchive.map((p) => ({ c: 'products' as const, id: p.id, patch: { valid_until: fromIso } })) : []),
      ];
      await saveMany(writes);
      toast(`${plan.products.length} produk daftar harga ${listLabel(list)} diterbitkan${archive ? ` dan ${toArchive.length} produk lama diarsipkan mulai ${fmtDate(fromIso)}` : ''}`);
      onClose();
    } finally { setBusy(false); }
  }
  return (
    <Modal title="Impor daftar harga varian" onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary grow" disabled={!plan?.products.length || busy} onClick={publish} data-testid="terbitkan-harga">Terbitkan {plan?.products.length || 0} produk</button></>}>
      <div className="stack" data-testid="impor-harga">
        <p className="muted small">Gunakan <b>Unduh contoh Excel</b> di menu Kelola. Isi satu baris untuk setiap ukuran atau varian. Petunjuk ada di lembar kedua.</p>
        <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => downloadTemplate(products)}>Unduh contoh template (.xlsx)</button>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} data-testid="file-harga" aria-label="Berkas daftar harga" />
        {warn.map((w, i) => <div key={i} className="note warn small">{w}</div>)}
        {plan && (
          <>
            <div className="cols">
              <Field label="Berlaku mulai" hint={`Daftar harga ${listLabel(list)}`}><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <label className="check"><input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} /> Arsipkan {toArchive.length} produk lama mulai tanggal itu (histori transaksi tetap)</label>
            </div>
            <div className="note small" data-testid="ringkasan-impor">{fileName}: {plan.products.length} SKU dalam {new Set(plan.products.map((p) => p.catalog.group)).size} grup, {plan.categories.length} kategori.</div>
            <div className="table" style={{ ['--cols' as string]: 'minmax(0,1fr) 110px 110px', ['--cols-sm' as string]: 'minmax(0,1fr) auto' }}>
              <div className="thead"><div>Produk</div><div className="right">Dasar</div><div className="right hide-sm">Harga kasir</div></div>
              {plan.products.map((p) => (
                <div key={p.id} className="trow" data-testid="impor-baris">
                  <div><b>{p.name}</b><div className="muted small">baris {p.catalog.row}{p.catalog.wajib.map((a) => ` · wajib ${a.name} ${a.price ? `${num(a.price)}${isPembeda(p.catalog, plan.products) ? '' : ' (tidak ditagih)'}` : 'gratis'}`).join('')}{p.catalog.opsional.map((a) => ` · opsional ${a.name} ${num(a.price)}`).join('')}{p.catalog.plastik ? ` · plastik ${p.price <= PLASTIK_FREE_MAX ? 'gratis' : num(p.catalog.plastik)}${p.catalog.plastik_opsional ? ' (opsional)' : ''}` : ''}{p.catalog.uang ? ' · uang pelanggan/toko' : ''}{p.catalog.sewa ? ' · sewa per 24 jam' : ''}</div></div>
                  <div className="right">{num(p.price)}</div>
                  <div className="right hide-sm">{num(skuPrice(p, plan.products))}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * v1.35: satu daftar untuk semua add-on, buatan sendiri dan bawaan (v1.19). Semuanya ditawarkan saat pembayaran; sakelar Katalog
 * menentukan apakah juga dijual satuan di kartu Add-on Kasir. Sakelar langsung tersimpan, harga bawaan tersimpan lewat tombol Simpan.
 */
function AddonListModal({ extras, onAdd, onEdit, onClose }: { extras: Product[]; onAdd: () => void; onEdit: (p: Product) => void; onClose: () => void }) {
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const isOwner = useSession().user?.role === 'owner';
  const [v, setV] = useState<AddonPrices | null>(null);
  const cur = v || addonPrices(settings?.addons);
  const [offer, setEnabled] = useState<boolean>();
  const enabled = offer ?? (settings?.addons?.edelweiss != null);
  const katalog = settings?.addons_katalog || {};
  async function simpan() {
    const { edelweiss, ...others } = cur;
    await save<import('../lib/types').Settings>('settings', 'toko', { addons: enabled ? cur : others });
    toast('Harga add-on disimpan');
    onClose();
  }
  async function aturBawaan(k: AddonKey, on: boolean) {
    await save<import('../lib/types').Settings>('settings', 'toko', { addons_katalog: { ...katalog, [k]: on } });
  }
  const gratis = 'Harga Rp0 tidak dijual satuan';
  const kelompok: [string, AddonKey[]][] = [['Bunga', ADDON_GROUPS.Bunga], ['Dekorasi', ADDON_GROUPS.Dekorasi], ['Bungkus', ['pita', 'hologram', 'tile', 'tileAtas', 'plastik', 'kartu']], ['Boneka', ADDON_GROUPS.Boneka]];
  return (
    <Modal title="Add-on" onClose={onClose}
      footer={<>{isOwner ? <button className="btn primary grow" onClick={simpan} data-testid="addon-simpan">Simpan harga bawaan</button> : <span className="muted small">Hanya owner yang dapat mengubah harga.</span>}</>}>
      <div className="stack">
        <p className="muted small">Semua add-on di daftar ini ditawarkan saat pembayaran. Sakelar Katalog menentukan apakah add-on juga dijual satuan di kartu Add-on Kasir.</p>
        <div className="addon-daftar" data-testid="addon-daftar">
          <div className="addon-item kepala"><span>Add-on</span><span>Harga</span><span>Katalog</span></div>
          <div className="addon-judul"><b>Buatan sendiri</b><button className="btn small" onClick={onAdd} data-testid="addon-baru"><Icon name="plus" size={16}/>Tambah add-on</button></div>
          {extras.map(x => <div className="addon-item" key={x.id} data-testid="addon-baris">
            <button className="addon-own" onClick={() => onEdit(x)} aria-label={`Ubah ${x.name}`} data-testid="addon-own">
              <span>{x.name}{x.active === false && <small className="muted"> · nonaktif</small>}</span><span>{rp(x.price)}{x.unit ? ' / ' + x.unit : ''}</span>
            </button>
            <Sakelar on={adaSakelar(x) && x.price > 0 && diKatalog(x)} disabled={!adaSakelar(x) || !(x.price > 0)} title={x.price > 0 ? undefined : gratis} label={`Tampil di katalog: ${x.name}`} onChange={(on) => aturKatalog([x], on, x.name)} testid="sakelar-addon" />
          </div>)}
          {!extras.length && <p className="muted small">Belum ada. Ketuk Tambah add-on, isi nama dan harga.</p>}
          {kelompok.map(([judul, keys]) => <div key={judul} role="group" aria-label={judul}>
            <div className="addon-judul"><b>{judul}</b></div>
            {keys.filter((k) => enabled || k !== 'edelweiss').map((k) => <div className="addon-item" key={k} data-testid={`addon-bawaan-${k}`}>
              <span>{ADDON_LABEL[k]}{(ADDON_UNIT[k] || ADDON_FREE[k]) && <small className="muted">{[ADDON_UNIT[k] && `per ${ADDON_UNIT[k]}`, ADDON_FREE[k] && `${ADDON_FREE[k]} pertama gratis`].filter(Boolean).join(', ')}</small>}</span>
              <MoneyInput value={cur[k]} onChange={(n) => setV({ ...cur, [k]: Math.max(0, n) })} ariaLabel={`Harga ${ADDON_LABEL[k]}`} />
              {k === 'tileAtas' ? <span /> : <Sakelar on={cur[k] > 0 && katalog[k] !== false} disabled={!isOwner || !(cur[k] > 0)} title={cur[k] > 0 ? undefined : gratis} label={`Tampil di katalog: ${ADDON_LABEL[k]}`} onChange={(on) => aturBawaan(k, on)} testid="sakelar-addon" />}
            </div>)}
          </div>)}
        </div>
        <label className="check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Tawarkan edelweiss per ikat</label>
        <p className="muted small">Harga kedua kain tile hanya untuk buket di atas Rp300.000. Isi 0 untuk gratis saat pembayaran.</p>
      </div>
    </Modal>
  );
}
