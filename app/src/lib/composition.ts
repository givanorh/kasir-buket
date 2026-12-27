export interface Ingredient { name: string; qty: number; unit: string }

// Isi per buket dicetak sebagai petunjuk produksi. Harga jual sudah mencakup bahan ini.
export function compositionSpec(rows: Ingredient[] = []) {
  return rows.map(row => row.qty + ' ' + (row.unit === 'tangkai' ? 'kuntum' : row.unit) + ' ' + row.name.trim());
}
