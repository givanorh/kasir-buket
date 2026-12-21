import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ADDON_FREE, ADDON_LABEL, ADDON_UNIT, DECOR_KEYS, addonUnitPrice, type AddonPick, type AddonPrices, type DecorKey } from '../lib/addons';
import { rp } from '../lib/format';
import { Field, Modal } from './ui';
import { Icon } from './icons';

const groups = {
  Bunga: ['bungaBiasa', 'bungaPremium', 'edelweiss', 'bunga'],
  Dekorasi: ['glitter', 'mahkotaK', 'mahkotaB', 'kupu', 'kupuB'],
  Bungkus: ['pita', 'hologram', 'tile', 'celloKilat', 'celloBening'],
  Boneka: ['bonekaPolos', 'bonekaTentara', 'bonekaPerawat', 'bonekaWisuda'],
} satisfies Record<string, DecorKey[]>;

function Quantity({ name, count, set, min = 0 }: {
  name: DecorKey | 'plastik'; count: number; set: (count: number) => void; min?: number;
}) {
  const label = ADDON_LABEL[name];
  return <span className="qty extra-qty">
    <button aria-label={'Kurangi ' + label} disabled={count <= min} onClick={() => set(count - 1)}><Icon name="minus" size={16} /></button>
    <b data-testid={name === 'plastik' ? 'addon-plastik-qty' : 'dekor-qty-' + name}>{count}</b>
    <button aria-label={'Tambah ' + label} onClick={() => set(count + 1)}><Icon name="plus" size={16} /></button>
  </span>;
}

export function CheckoutAddons({pick, prices, high, plasticQty, subtotal, edelweissEnabled, onChange}: {
  pick: AddonPick; prices: AddonPrices; high: boolean; plasticQty: number; subtotal: number;
  edelweissEnabled: boolean; onChange: (patch: Partial<AddonPick>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('Semua');
  const selected = DECOR_KEYS.filter(k => pick[k] > 0);
  const options: DecorKey[] = group === 'Semua' ? DECOR_KEYS : groups[group as keyof typeof groups];
  const matches = options.filter(k => {
    if (k === 'edelweiss' && !edelweissEnabled) return false;
    const terms = ADDON_LABEL[k].toLowerCase();
    return query.toLowerCase().trim().split(/\s+/).every(word => terms.includes(word));
  });
  const close = () => { setOpen(false); setGroup('Semua'); setQuery(''); };
  const setCount = (key: DecorKey, qty: number) => onChange(key === 'pita' && !qty ? {pita: 0, pitaWarna: ''} : {[key]: qty});
  const money = (n: number) => n ? rp(n) : 'Gratis';
  return <section className="extra-panel" data-testid="addon-box" aria-label="Add-on">
    <div className="row">
      <div><b>Add-on</b> <span className="small" data-testid="addon-total">{rp(subtotal)}</span></div>
      <button className="btn small" onClick={() => setOpen(true)} data-testid="addon-open"><Icon name="plus" size={16}/>Tambah</button>
    </div>
    <div className="row">
      <label className="check"><input type="checkbox" checked={pick.plastik > 0} onChange={e => onChange({ plastik: e.target.checked ? Math.max(1, plasticQty) : 0 })} data-testid="addon-plastik" />
        Plastik <small>{money(prices.plastik * Math.max(1, pick.plastik))}</small></label>
      {pick.plastik > 0 && <Quantity name="plastik" min={1} count={pick.plastik} set={plastik => onChange({plastik})} />}
    </div>
    <label className="check"><input type="checkbox" checked={pick.kartu} onChange={e => onChange({ kartu: e.target.checked })} data-testid="addon-kartu" />
      Kartu ucapan <small>{money(prices.kartu)}</small></label>
    {selected.map(k => <div className="row extra-line" key={k} data-testid={'dekor-row-' + k}>
      <span>{ADDON_LABEL[k]}<small>{money(addonUnitPrice(k, prices, high) * Math.max(0, pick[k] - (ADDON_FREE[k] || 0)))}</small></span>
      <Quantity name={k} count={pick[k]} set={qty => setCount(k, qty)} />
    </div>)}
    {pick.pita > 0 && <Field label="Warna pita"><input value={pick.pitaWarna} onChange={e => onChange({pitaWarna: e.target.value})} placeholder="Mis. satin putih" data-testid="pita-warna" /></Field>}
    {open && createPortal(<Modal title="Pilih add-on" onClose={close} wide
      footer={<><b>{rp(subtotal)}</b><button className="btn primary grow" onClick={close}>Selesai</button></>}>
      <div className="extra-tools">
        <input type="search" value={query} onChange={e => {setQuery(e.target.value); setGroup('Semua');}} aria-label="Cari add-on" placeholder="Cari add-on" />
        <div className="chips scroll">
          {['Semua', ...Object.keys(groups)].map(g => <button key={g} aria-pressed={g === group} className={g === group ? 'on' : ''} onClick={() => {setQuery(''); setGroup(g);}}>{g}</button>)}
        </div>
      </div>
      <div className="extra-grid" data-testid="addon-dekor">
        {matches.map(k => <button key={k} aria-pressed={pick[k] > 0} data-testid={'dekor-' + k}
          onClick={() => setCount(k, pick[k] ? 0 : 1)}>
          <span>{ADDON_LABEL[k]}<small>{money(addonUnitPrice(k, prices, high))}{ADDON_UNIT[k] && ' / ' + ADDON_UNIT[k]}{ADDON_FREE[k] && ' · 2 pertama gratis'}</small></span>
          <Icon name={pick[k] ? 'check' : 'plus'} size={18}/>
        </button>)}
        {!matches.length && <p>Tambahan tidak ditemukan.</p>}
      </div>
    </Modal>, document.body)}
  </section>;
}
