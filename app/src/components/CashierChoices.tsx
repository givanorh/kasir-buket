import { useRef, useState } from 'react';
import type { Florist } from '../lib/rules';
import { Icon } from './icons';

export function FloristPicker({ list, name, id, onPick }: {
  list: Florist[]; name: string; id: string; onPick: (x: Florist | null) => void;
}) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDetailsElement>(null);
  const results = list.filter(x => x.name.toLowerCase().includes(query.trim().toLowerCase()));
  function choose(x: Florist | null) {
    onPick(x);
    setQuery('');
    if (box.current) {
      box.current.open = false;
      box.current.querySelector('summary')?.focus({ preventScroll: true });
    }
  }
  return (
    <details className="cash-choice" ref={box} data-testid="florists">
      <summary><span>Perangkai</span><b>{name || 'Belum ditunjuk'}</b></summary>
      <div className="choice-list">
        <input type="search" value={query} placeholder="Cari perangkai" aria-label="Cari perangkai" onChange={e => setQuery(e.target.value)} />
        {!query && <button onClick={() => choose(null)} aria-pressed={!name}>Belum ditunjuk</button>}
        {results.map(x => <button key={x.id || x.name} aria-pressed={id ? x.id === id : x.name === name} onClick={() => choose(x)}>{x.name}</button>)}
        {!results.length && query && <span className="muted small">Nama tidak ditemukan</span>}
      </div>
    </details>
  );
}

export function PaymentMethods({ methods, value, onChange }: {
  methods: string[]; value: string; onChange: (value: string) => void;
}) {
  const [more, setMore] = useState(false);
  const first = methods.slice(0, 3);
  if (methods.includes(value) && !first.includes(value)) first[2] = value;
  const rest = methods.filter(m => !first.includes(m));
  const button = (m: string) => <button key={m} className={value === m ? 'on' : ''}
    aria-pressed={value === m} onClick={() => { onChange(m); setMore(false); }}>{m}</button>;
  return (
    <div className="chips methods" role="group" aria-label="Metode pembayaran">
      {first.map(button)}
      {!!rest.length && <button aria-label="Metode lainnya" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /></button>}
      {more && rest.map(button)}
    </div>
  );
}
