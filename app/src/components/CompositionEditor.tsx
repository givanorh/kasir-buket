import type { Ingredient } from '../lib/composition';
import { Icon } from './icons';

export function CompositionEditor({ rows, onChange }: {
  rows: Ingredient[]; onChange: (rows: Ingredient[]) => void;
}) {
  function update(index: number, patch: Partial<Ingredient>) {
    onChange(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  return <section className="composition">
    <div className="row">
      <b>Isi per buket</b>
      <button className="btn small" onClick={() => onChange([...rows, { name: '', qty: 1, unit: 'kuntum' }])}>
        <Icon name="plus" size={16} /> Bahan
      </button>
    </div>
    <span className="muted small">Sudah termasuk harga jual. Misalnya 10 mawar dan 1 lily.</span>
    {rows.map((row, i) => <div key={i} className="ingredient-row">
      <input aria-label={'Bahan ' + (i + 1)} placeholder="Nama bahan" value={row.name}
        onChange={e => update(i, { name: e.target.value })} />
      <input aria-label={'Jumlah bahan ' + (i + 1)} type="number" inputMode="decimal" min="0.01" step="any"
        value={row.qty || ''} onChange={e => update(i, { qty: Number(e.target.value) })} />
      <select aria-label={'Satuan bahan ' + (i + 1)} value={row.unit === 'tangkai' ? 'kuntum' : row.unit} onChange={e => update(i, { unit: e.target.value })}>
        {['kuntum', 'ikat', 'lembar', 'pcs', 'set', 'meter'].map(unit => <option key={unit}>{unit}</option>)}
      </select>
      <button className="icon-btn" aria-label={'Hapus bahan ' + (i + 1)} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
        <Icon name="close" size={16} />
      </button>
    </div>)}
  </section>;
}
