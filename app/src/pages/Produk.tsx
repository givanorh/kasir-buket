import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { num, rp } from '../lib/format';
import { getDeviceConfig, newId, save, saveMany, stockLevels } from '../lib/store';
import { Empty, Field, Modal, MoneyInput, Seg, toast } from '../components/ui';
import { Icon } from '../components/icons';
import { fmtDate } from '../lib/format';
import { buildCatalogProduct, carryOver, draftOf, isSellable, skuKey, type CatalogDraft, parsePriceList, photoHolder, photoOf, PLASTIK_FREE_MAX, isPembeda, productsFromRows, skuPrice, TEMPLATE_GUIDE, templateGrid, type CatalogProduct, type PriceRow } from '../lib/catalog';
import { parseXlsxGrid, parseCsv, writeXlsx } from '../lib/sheet';
import { resizePhoto, setGroupThumb, setSkuPhoto } from '../lib/photo';
import { CompositionEditor } from '../components/CompositionEditor';
import { CatalogEditor } from '../components/CatalogEditor';
import { saveFile } from '../lib/share';
import { useSession } from '../lib/session';
import { ADDON_FREE, ADDON_KEYS, ADDON_LABEL, ADDON_UNIT, addonPrices, type AddonPrices } from '../lib/addons';
import type { Category, Product, ProductType, StockMove } from '../lib/types';

const TYPE_LABEL: Record<ProductType, string> = { buket: 'Buket', addon: 'Add-on', jasa: 'Jasa', bahan: 'Bahan baku' };

export default function Produk() {
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) || [];
  const stock = useLiveQuery(() => stockLevels(), []) || new Map<string, number>();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Product | null>(null);
  const [adj, setAdj] = useState<Product | null>(null);
  const [cats, setCats] = useState(false);
  const [imp, setImp] = useState(false);
  const [view, setView] = useState<'aktif' | 'arsip' | 'semua'>('aktif');
  const [addonEdit, setAddonEdit] = useState(false);
  const catName = (id?: string) => categories.find((c) => c.id === id)?.name || '-';
  const list = useMemo(() => {
    const s = q.toLowerCase();
    const now = new Date().toISOString();
    const words = s.split(/\s+/).filter(Boolean);
    return products
      .filter((p) => !p.deleted && words.every((w) => p.name.toLowerCase().includes(w) || (p.sku || '').toLowerCase().includes(w)))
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

  return (
    <div className="page">
      <div className="toolbar">
        <input className="grow" placeholder="Cari produk" value={q} onChange={(e) => setQ(e.target.value)} />
        <Seg value={view} onChange={setView} options={[{ value: 'aktif', label: 'Aktif' }, { value: 'arsip', label: 'Arsip' }, { value: 'semua', label: 'Semua' }]} />
        <button className="btn" onClick={() => setCats(true)}>Kategori</button>
        <button className="btn" onClick={() => setImp(true)} data-testid="btn-impor-harga"><Icon name="upload" size={18} />Impor daftar harga</button>
        <button className="btn" onClick={() => setAddonEdit(true)} data-testid="btn-harga-addon">Harga add-on</button>
        <button className="btn ghost" onClick={() => downloadTemplate(products)} data-testid="btn-template-harga" title="Format ideal: satu baris = satu SKU. Berisi daftar harga yang sedang berlaku; ubah lalu impor kembali.">Contoh template</button>
        <button className="btn primary" onClick={() => setEdit({ id: '', name: '', type: 'buket', price: 0, cost: 0, active: true, category_id: categories[0]?.id })} data-testid="btn-produk-baru">＋ Produk</button>
      </div>
      {addonEdit && <AddonPriceModal onClose={() => setAddonEdit(false)} />}
      {fixes.length > 0 && (
        <div className="note warn" data-testid="fix-hpp">
          <b>{fixes.length} produk hasil impor punya HPP lebih besar dari harga jual.</b> Penyebab: impor lama membaca nilai modal total (HPP × stok) dari Kasir Pintar. Contoh: {fixes[0].p.name}: {rp(fixes[0].p.cost)} ÷ stok {num(fixes[0].stok)} = {rp(fixes[0].unit)} per unit.
          <div style={{ marginTop: 8 }}><button className="btn small primary" onClick={applyFixes}>Perbaiki HPP {fixes.length} produk</button></div>
        </div>
      )}
      <div className="table" style={{ ['--cols' as string]: 'minmax(0,1fr) 150px 120px 170px 80px 90px', ['--cols-sm' as string]: 'minmax(0,1fr) auto 64px' }}>
        <div className="thead"><div>Nama</div><div className="hide-sm">Kategori</div><div className="right">Harga</div><div className="right hide-sm">HPP</div><div className="right hide-sm">Margin</div><div className="right">Stok</div></div>
        {list.map((p) => {
          const bad = p.cost > p.price && p.price > 0;
          const margin = p.price ? ((p.price - p.cost) / p.price) * 100 : 0;
          const st = stock.get(p.id) || 0;
          return (
            <div key={p.id} className={`trow ${p.active === false ? 'void' : ''}`}>
              <button className="linkish" onClick={() => setEdit(p)}><b>{p.name}</b><div className="muted">{TYPE_LABEL[p.type]}{p.sku ? ` · ${p.sku}` : ''}{p.catalog ? ` · daftar harga ${p.catalog.list}` : ''}{statusOf(p) ? ` · ${statusOf(p)}` : ''}</div>
                {p.catalog && (p.catalog.wajib.length > 0 || p.catalog.opsional.length > 0 || p.catalog.plastik > 0) && <div className="muted small">{[...p.catalog.wajib.map((a) => `wajib ${a.name} ${a.price ? num(a.price) : 'gratis'}`), ...p.catalog.opsional.map((a) => `opsional ${a.name} ${num(a.price)}`), p.catalog.plastik ? `plastik ${num(p.catalog.plastik)}${p.price <= PLASTIK_FREE_MAX ? ' (gratis)' : ''}${p.catalog.plastik_opsional ? ' opsional' : ''}` : ''].filter(Boolean).join(' · ')}</div>}
              </button>
              <div className="hide-sm muted">{catName(p.category_id)}</div>
              <div className="right">{rp(p.price)}</div>
              <div className={`right hide-sm ${bad ? 'red' : p.cost ? '' : 'muted'}`}>{p.cost ? rp(p.cost) : 'belum diisi'}</div>
              <div className={`right hide-sm ${bad || margin < 30 ? 'red' : ''}`}>{bad ? 'cek HPP' : p.cost ? `${margin.toFixed(0)}%` : '—'}</div>
              <div className="right">{p.track_stock ? <button className={`btn small ${st <= (p.min_stock || 0) ? 'danger' : ''}`} onClick={() => setAdj(p)}>{num(st)}</button> : <span className="muted">—</span>}</div>
            </div>
          );
        })}
        {!list.length && <Empty>Belum ada produk.</Empty>}
      </div>
      <p className="muted small">Margin = (harga − HPP) ÷ harga. Merah bila di bawah 30% atau HPP lebih besar dari harga jual.</p>
      {edit && <ProductForm p={edit} products={products} categories={categories} onClose={() => setEdit(null)} />}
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

function ProductForm({ p, products, categories, onClose }: { p: Product; products: Product[]; categories: Category[]; onClose: () => void }) {
  const [f, setF] = useState(p);
  const owner = useSession().user?.role === 'owner';
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const [kind, setKind] = useState<'varian' | 'biasa' | 'addon'>(p.catalog ? 'varian' : p.type === 'addon' ? 'addon' : 'biasa');
  const bouquet = kind === 'varian' || (kind === 'biasa' && f.type === 'buket');
  const composition = bouquet ? (f.composition || []).map(row => ({ ...row, name: row.name.trim() })) : [];
  const incomplete = composition.some(row => !row.name || !Number.isFinite(row.qty) || row.qty <= 0);
  const [draft, setDraft] = useState<CatalogDraft>(() => draftOf(p.catalog ? (p as CatalogProduct) : undefined));
  // nama ikut otomatis selama sama dengan nama bentukan (impor / isian); nama yang pernah diubah manual dipertahankan
  const [nameTouched, setNameTouched] = useState(() => !!p.id && !!p.catalog && p.name !== buildCatalogProduct(draftOf(p as CatalogProduct), products as CatalogProduct[], p as CatalogProduct).product.name);
  const built = kind === 'varian' ? buildCatalogProduct(draft, products as (CatalogProduct & { category_id?: string })[], p.id && p.catalog ? (p as CatalogProduct) : undefined) : null;
  const shownName = built && !nameTouched ? built.product.name : f.name;
  // v1.13: foto per SKU; buket uang berbagi 1 foto per grup+varian
  const cat = built?.product.catalog || p.catalog;
  const group = cat ? (products.filter((x) => x.catalog?.group === cat.group && x.catalog.list === cat.list && !x.deleted && x.id !== p.id) as (Product & CatalogProduct)[]) : [];
  const self = { ...f, id: built?.id || f.id, catalog: cat } as Product & CatalogProduct;
  const groupWithSelf = cat ? [...group, self] : [];
  const shown = cat ? (f.photo !== p.photo ? f.photo : photoOf(self, groupWithSelf)) : f.photo;
  const holder = cat && p.id ? photoHolder(self, groupWithSelf) : null;
  const chosen = cat ? settings?.group_thumbs?.[cat.group] : undefined;
  const isThumb = !!holder && !!chosen && !!shown && skuKey(chosen) === skuKey(holder.id);
  async function submit() {
    if (built) {
      if (built.errors.length) { toast(built.errors[0], 'err'); return; }
      const now = new Date().toISOString();
      const { photo } = f;
      const photoChanged = photo !== p.photo;
      const writes: { c: 'products' | 'categories'; id: string; patch: Record<string, unknown> }[] = [];
      if (!categories.some((c) => c.id === built.category.id && !c.deleted)) writes.push({ c: 'categories', id: built.category.id, patch: { name: built.category.name, sort: 100 + categories.length } });
      writes.push({ c: 'products', id: built.id, patch: {
        ...built.product, composition, name: shownName.trim() || built.product.name, sku: f.sku || undefined, cost: f.cost || 0, active: f.active !== false, category_id: built.category.id,
        track_stock: !!f.track_stock, min_stock: f.min_stock || 0,
        ...(built.isNew ? { valid_from: null, valid_until: null, created_at: now } : {}),
        ...(!cat?.uang && photoChanged && photo ? { photo } : {}),
      } });
      await saveMany(writes);
      if (cat?.uang && photoChanged && photo) await setSkuPhoto(self, groupWithSelf, photo);
      toast(built.isNew ? `SKU ${shownName} ditambahkan ke daftar harga ${built.product.catalog.list}` : 'Produk disimpan');
      onClose();
      return;
    }
    const id = f.id || newId('pr');
    const { id: _, created_at, updated_at, photo, ...rest } = f;
    const photoChanged = photo !== p.photo;
    await save<Product>('products', id, { ...rest, composition, ...(photoChanged || !p.id ? { photo } : {}) });
    toast('Produk disimpan');
    onClose();
  }
  return (
    <Modal title={p.id ? 'Ubah produk' : 'Produk baru'} onClose={onClose} wide={kind === 'varian'}
      footer={<>
        {p.id && <button className="btn danger" onClick={async () => { if (confirm('Hapus produk ini?')) { await save<Product>('products', p.id, { deleted: true, active: false }); onClose(); } }}>Hapus</button>}
        <button className="btn primary grow" disabled={incomplete || (built ? built.errors.length > 0 : !f.name.trim())} onClick={submit} data-testid="btn-simpan-produk">{built?.isNew ? 'Tambah ke daftar harga' : 'Simpan'}</button>
      </>}>
      <div className="stack">
        {!p.id && <Seg value={kind} onChange={next => {
          setKind(next);
          setF({ ...f, type: next === 'addon' ? 'addon' : 'buket' });
        }} options={[{ value: 'biasa', label: 'Produk satuan' }, { value: 'varian', label: 'Dengan varian' }, { value: 'addon', label: 'Add-on' }]} />}
        {kind === 'addon' && <span className="muted small">Dijual terpisah di katalog. Untuk tambahan saat pembayaran, buka Harga add-on.</span>}
        <div className="photo-row">
          <div className="stack" style={{ gap: 6 }}>
            <label className="photo ig" style={{ backgroundImage: shown ? `url(${shown})` : undefined }} data-testid="produk-foto">
              {!shown && 'Foto 4:5'}
              <input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) setF({ ...f, photo: await resizePhoto(file) }); e.target.value = ''; }} />
            </label>
            {owner && cat && shown && p.id && (isThumb
              ? <span className="muted small" data-testid="thumb-aktif">Thumbnail grup</span>
              : <button type="button" className="btn small ghost" onClick={async () => { await setGroupThumb(cat.group, holder!.id); toast(`Foto ini menjadi thumbnail ${cat.group}`); }} data-testid="jadikan-thumb">Jadikan foto thumbnail</button>)}
          </div>
          <div className="grow stack">
            <Field label="Nama produk" hint={built && !nameTouched ? 'Otomatis dari jenis, bahan, varian, jumlah' : undefined}>
              <input value={shownName} onChange={(e) => { setNameTouched(true); setF({ ...f, name: e.target.value }); }} data-testid="produk-nama" />
            </Field>
            <Field label="Kode/SKU"><input value={f.sku || ''} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
            {built?.product.catalog.group && <span className="muted small" data-testid="pf-grup">Grup kasir · {built.product.catalog.group}</span>}
          </div>
        </div>
        {built ? (
          <CatalogEditor draft={draft} setDraft={setDraft} products={products as CatalogProduct[]} catalog={built.product.catalog} />
        ) : (
          <>
            {(kind !== 'addon' || p.id) && <Seg value={f.type} onChange={type => {
              setF({ ...f, type });
              setKind(type === 'addon' ? 'addon' : 'biasa');
            }} options={(Object.keys(TYPE_LABEL) as ProductType[]).filter(t => p.id || t !== 'addon').map(value => ({value, label: TYPE_LABEL[value]}))} />}
            <Field label="Kategori">
              <select value={f.category_id || ''} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
                {categories.filter((c) => !c.deleted).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label={bouquet ? "Harga jual per buket" : "Harga jual"}><MoneyInput value={f.price} onChange={(price) => setF({ ...f, price })} ariaLabel="Harga jual" /></Field>
          </>
        )}
        {bouquet && <CompositionEditor rows={f.composition || []} onChange={composition => setF({ ...f, composition })} />}
        {incomplete && <div className="field-hint warn">Isi nama bahan dan jumlah lebih dari nol.</div>}
        {built?.errors.map((e) => <div key={e} className="note warn small" data-testid="pf-galat">{e}</div>)}
        <Field label="HPP/modal per unit" hint={(built ? draft.harga : f.price) ? `Laba per unit ${rp((built ? draft.harga : f.price) - f.cost)} dari harga dasar` : undefined}><MoneyInput value={f.cost} onChange={(cost) => setF({ ...f, cost })} ariaLabel="HPP" /></Field>
        <label className="check"><input type="checkbox" checked={!!f.track_stock} onChange={(e) => setF({ ...f, track_stock: e.target.checked })} /> Lacak stok (untuk buket siap jual, add-on, bahan)</label>
        {f.track_stock && <Field label="Stok minimum (peringatan)"><input type="number" value={f.min_stock || 0} onChange={(e) => setF({ ...f, min_stock: Number(e.target.value) })} /></Field>}
        <label className="check"><input type="checkbox" checked={f.active !== false} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Aktif (tampil di kasir)</label>
        {cat?.uang && <p className="muted small">Buket uang: satu foto dipakai semua SKU {cat.varian} di {cat.group}.</p>}
        <Field label="Deskripsi" hint={cat ? 'Tampil di panel Kasir saat varian ini dipilih' : undefined}>
          <textarea rows={2} value={built ? draft.deskripsi || '' : f.description || ''} placeholder={cat?.deskripsi || ''} data-testid="produk-deskripsi"
            onChange={(e) => (built ? setDraft({ ...draft, deskripsi: e.target.value }) : setF({ ...f, description: e.target.value }))} />
        </Field>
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
        ...plan.categories.map((c) => ({ c: 'categories' as const, id: c.id, patch: { name: c.name, sort: c.sort } })),
        ...carryOver(plan.products as (typeof plan.products[number] & { photo?: string; description?: string })[], products as CatalogProduct[]).map(({ id, ...p }) => ({ c: 'products' as const, id, patch: { ...p, valid_from: fromIso > now ? fromIso : null, valid_until: null } })),
        ...(archive ? toArchive.map((p) => ({ c: 'products' as const, id: p.id, patch: { valid_until: fromIso } })) : []),
      ];
      await saveMany(writes);
      toast(`${plan.products.length} produk daftar harga ${list} diterbitkan${archive ? `; ${toArchive.length} produk lama diarsipkan mulai ${fmtDate(fromIso)}` : ''}`);
      onClose();
    } finally { setBusy(false); }
  }
  return (
    <Modal title="Impor daftar harga varian" onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary grow" disabled={!plan?.products.length || busy} onClick={publish} data-testid="terbitkan-harga">Terbitkan {plan?.products.length || 0} produk</button></>}>
      <div className="stack" data-testid="impor-harga">
        <p className="muted small">Format ideal: tombol <b>Contoh template</b> (satu baris = satu SKU: Jenis, Bahan, Varian, Jumlah, Satuan, Harga Dasar, Add-On Wajib, Add-On Opsional, Plastik, Plastik Opsional, Sewa 24 Jam, Publik, Deskripsi). Format lama juga terbaca: Jenis, Bahan, Varian, Tangkai, Harga, Add-On Wajib, Harga, Add-On Opsional, Harga, Plastik (tabel papan: Nama Produk, Ukuran, Jenis Sticker, Varian, Tangkai Bunga, Harga, Deskripsi). Sel kosong mengikuti baris di atasnya. Plastik gratis untuk harga dasar ≤ {num(PLASTIK_FREE_MAX)}. Foto & deskripsi SKU ikut ke versi baru.</p>
        <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => downloadTemplate(products)}>Unduh contoh template (.xlsx)</button>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} data-testid="file-harga" aria-label="Berkas daftar harga" />
        {warn.map((w, i) => <div key={i} className="note warn small">{w}</div>)}
        {plan && (
          <>
            <div className="cols">
              <Field label="Berlaku mulai" hint={`Versi daftar harga ${list}`}><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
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

/** v1.19: harga add-on toko yang dipakai di checkout Kasir (plastik, kartu ucapan, pita, kupu-kupu kertas, kain tile, bunga kecil). */
function AddonPriceModal({ onClose }: { onClose: () => void }) {
  const settings = useLiveQuery(() => db.settings.get('toko'));
  const isOwner = useSession().user?.role === 'owner';
  const [v, setV] = useState<AddonPrices | null>(null);
  const cur = v || addonPrices(settings?.addons);
  const [offer, setEnabled] = useState<boolean>();
  const enabled = offer ?? (settings?.addons?.edelweiss != null);
  async function simpan() {
    const { edelweiss, ...others } = cur;
    await save<import('../lib/types').Settings>('settings', 'toko', { addons: enabled ? cur : others });
    toast('Harga add-on disimpan');
    onClose();
  }
  return (
    <Modal title="Harga add-on" onClose={onClose}
      footer={<>{isOwner ? <button className="btn primary grow" onClick={simpan} data-testid="addon-simpan">Simpan</button> : <span className="muted small">Hanya owner yang dapat mengubah harga.</span>}</>}>
      <div className="stack">
        <p className="muted small">Berlaku untuk semua pesanan. Harga kedua kain tile berlaku untuk buket di atas Rp300.000. Isi 0 untuk gratis.</p>
        <label className="check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Tawarkan edelweiss per ikat</label>
        <div className="cols">
          {ADDON_KEYS.filter(k => enabled || k !== 'edelweiss').map((k) => (
            <Field key={k} label={`${ADDON_LABEL[k]}${ADDON_UNIT[k] ? ` / ${ADDON_UNIT[k]}` : ''}${ADDON_FREE[k] ? ` (${ADDON_FREE[k]} pcs gratis)` : ''}`}><MoneyInput value={cur[k]} onChange={(n) => setV({ ...cur, [k]: Math.max(0, n) })} ariaLabel={`Harga ${ADDON_LABEL[k]}`} /></Field>
          ))}
        </div>
      </div>
    </Modal>
  );
}
