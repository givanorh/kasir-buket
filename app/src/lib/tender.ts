// Nilai kosong pada input uang disimpan sebagai 0. Hanya pembayaran tanpa tagihan
// yang boleh selesai tanpa konfirmasi jumlah uang tunai.
export function cashIssue(method: string, due: number, received: number): string {
  if (method !== 'Tunai' || due <= 0) return '';
  if (!Number.isFinite(received) || received <= 0) return 'Isi uang diterima atau pilih Uang pas';
  if (received < due) return 'Uang tunai kurang';
  return '';
}

export function cashOptions(due: number) {
  if (due <= 0) return [];
  return [...new Set([due, Math.ceil(due / 50000) * 50000, Math.ceil(due / 100000) * 100000, due + 50000])]
    .sort((a, b) => a - b).slice(0, 3);
}
