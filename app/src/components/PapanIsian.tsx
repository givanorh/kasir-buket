import { PRESET, SARAN, type Papan } from '../lib/papan';
import { Field } from './ui';

/** v1.28: isian ucapan papan (preset + 5 bagian), dipakai di pembayaran dan di Print Ucapan. */
export function PapanIsian({ value: p, onChange }: { value: Partial<Papan>; onChange: (patch: Partial<Papan>) => void }) {
  return (
    <div className="stack papan-isian" data-testid="papan-isian">
      <div className="chips small" role="group" aria-label="Preset ucapan">
        {PRESET.map((x) => <button type="button" key={x.id} className={p.ucapan === x.ucapan && (p.acara || '') === x.acara ? 'on' : ''} onClick={() => onChange({ ucapan: x.ucapan, acara: x.acara, huruf: x.huruf })} data-testid={`preset-${x.id}`}>{x.label}</button>)}
      </div>
      <div className="cols">
        <Field label="Ucapan"><input list="saran-ucapan" maxLength={160} value={p.ucapan || ''} onChange={(e) => onChange({ ucapan: e.target.value })} placeholder="Selamat dan Sukses" data-testid="papan-ucapan" /></Field>
        <Field label="Jenis acara"><input list="saran-acara" maxLength={160} value={p.acara || ''} onChange={(e) => onChange({ acara: e.target.value })} placeholder="Atas Grand Opening" data-testid="papan-acara" /></Field>
      </div>
      <Field label="Nama yang punya acara"><textarea rows={2} maxLength={160} value={p.nama || ''} onChange={(e) => onChange({ nama: e.target.value })} placeholder="Toko Sepatu Akira" data-testid="papan-nama" /></Field>
      <Field label="Komentar (boleh kosong)"><textarea rows={2} maxLength={160} value={p.komentar || ''} onChange={(e) => onChange({ komentar: e.target.value })} placeholder="Semoga makmur sejahtera" data-testid="papan-komentar" /></Field>
      <Field label="From (pemesan)"><textarea rows={2} maxLength={160} value={p.dari || ''} onChange={(e) => onChange({ dari: e.target.value })} placeholder="Toko Zayyan Listrik" data-testid="papan-dari" /></Field>
      <datalist id="saran-ucapan">{SARAN.ucapan.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="saran-acara">{SARAN.acara.map((x) => <option key={x} value={x} />)}</datalist>
    </div>
  );
}
