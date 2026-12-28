import { useState } from 'react';
import { ADDON_GROUPS, satuanLines, type AddonOption } from '../lib/addons';
import { cartTotals } from '../lib/calc';
import { rp } from '../lib/format';
import { Quantity } from './CheckoutAddons';
import { Icon } from './icons';
import { Modal } from './ui';
import type { OrderItem } from '../lib/types';

/** v1.27: isi kartu "Add-on" di Kasir: beli add-on satuan, beberapa sekaligus, tanpa harus ada buket. */
export function AddonPicker({ options, initialQuery = '', onAdd, onCancel }: { options: AddonOption[]; initialQuery?: string; onAdd: (lines: OrderItem[]) => void; onCancel: () => void }) {
  const [query, setQuery] = useState(initialQuery);
  const [group, setGroup] = useState('Semua');
  const [qty, setQty] = useState<Record<string, number>>({});
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => (group === 'Semua' || o.group === group) && words.every((w) => o.name.toLowerCase().includes(w)));
  const lines = satuanLines(options, qty);
  const { total } = cartTotals(lines);
  const set = (id: string, n: number) => setQty((x) => ({ ...x, [id]: Math.max(0, n) }));
  return (
    <Modal title="Add-on satuan" onClose={onCancel} wide
      footer={<><button className="btn ghost" onClick={onCancel}>Batal</button>
        <button className="btn primary grow" disabled={!lines.length} onClick={() => onAdd(lines)} data-testid="satuan-tambah">Tambah{total ? ` · ${rp(total)}` : ''}</button></>}>
      <div className="extra-tools">
        <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setGroup('Semua'); }} aria-label="Cari add-on" placeholder="Cari add-on" />
        <div className="chips scroll">
          {['Semua', ...Object.keys(ADDON_GROUPS), 'Lainnya'].filter((g) => g === 'Semua' || options.some((o) => o.group === g)).map((g) => <button key={g} aria-pressed={g === group} className={g === group ? 'on' : ''} onClick={() => { setQuery(''); setGroup(g); }}>{g}</button>)}
        </div>
      </div>
      <div className="extra-grid satuan-grid" data-testid="satuan-pilihan">
        {shown.map((o) => {
          const n = qty[o.id] || 0;
          return (
            <div key={o.id} className={`satuan ${n ? 'on' : ''}`} data-testid="satuan-opsi">
              <button type="button" aria-pressed={n > 0} onClick={() => set(o.id, n ? 0 : 1)}>
                <span>{o.name}<small>{rp(o.price)}{o.unit && ' / ' + o.unit}</small></span>
                {!n && <Icon name="plus" size={18} />}
              </button>
              {n > 0 && <Quantity name={o.id} label={o.name} count={n} set={(k) => set(o.id, k)} />}
            </div>
          );
        })}
        {!shown.length && <p>Add-on tidak ditemukan.</p>}
      </div>
    </Modal>
  );
}
