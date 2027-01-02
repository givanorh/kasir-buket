// Model data Kasir Buket. Semua koleksi disinkronkan; nilai uang dalam Rupiah (bilangan bulat).
export type Role = 'owner' | 'kasir' | 'perangkai';

export interface Base {
  id: string;
  created_at?: string;
  updated_at?: string;
  created_by?: string | null;
  deleted?: boolean;
}

export interface Outlet extends Base { name: string; address?: string; phone?: string; code?: string; active?: boolean; location?: { lat: number; lng: number } | null; maps_input?: string; /** v1.11: nomor WhatsApp cabang (08…) untuk gambar rincian & halaman pelanggan */ wa?: string }
/** Cermin akun dari server. `role` = peran utama; `roles` (v1.10) = semua peran (pegawai boleh Admin + Perangkai). */
export interface Staff extends Base { name: string; username: string; role: Role; roles?: Role[]; active: boolean; outlet_id?: string | null }
export interface Device extends Base { code: string; name?: string; user_id?: string; outlet_id?: string; last_seen?: string; /** ringkasan browser + sistem, diisi server saat login */ ua?: string }

export interface ExpenseCategory { name: string; biaya: boolean }
export interface Settings extends Base {
  addons_katalog?: Partial<Record<import('./addons').AddonKey, boolean>>; // v1.35: sakelar katalog add-on bawaan; kosong = tampil
  addons?: Partial<import('./addons').AddonPrices>; // v1.19: harga add-on toko (plastik, kartu ucapan, pita, kupu-kupu, tile, bunga kecil)
  store_name: string;
  address?: string;
  phone?: string;
  instagram?: string;
  receipt_footer?: string;
  payment_methods: string[];
  expense_categories: ExpenseCategory[];
  daily_capacity?: number; // kapasitas buket per hari (0 = tidak dibatasi)
  dp_cara?: 'nominal' | 'persen' | 'bebas'; // v1.31: cara menghitung DP minimal (kosong = persen)
  dp_nominal?: number; // v1.31: DP minimal per transaksi pada cara nominal (bawaan 100.000)
  dp_min_percent?: number; // persen DP minimal, dan isian awal saat kasir memilih DP
  dp_threshold?: number; // v1.11: harga dasar minimal buket yang wajib DP (bawaan 300.000; 0 = semua buket)
  florists?: string[]; // daftar perangkai yang bisa ditunjuk saat checkout
  delivery?: Partial<DeliveryCfg>;
  loyalty?: Partial<LoyaltyCfg>;
  engagement?: Partial<EngageCfg>;
  hpp_method?: HppMethod; // dasar HPP di laba rugi
  /** v1.9: modal kembalian di laci kasir saat buka shift (bawaan 1.000.000) */
  drawer_float?: number;
  /** v1.9: kas kecil di laci meja kamar. target = jumlah tetap (bawaan 500.000); anchors[outlet] = saldo hasil hitung owner */
  petty?: { target?: number; anchors?: Record<string, PettyAnchor> };
  /** v1.13: thumbnail kartu grup di Kasir: nama grup → ID SKU yang fotonya dipakai */
  group_thumbs?: Record<string, string>;
  /** v1.13: filter cepat di Kasir buatan owner (mis. Thumbelina, Terlaris 30 hari) */
  kasir_filters?: import('./catalog').KasirFilter[];
  /** v1.24.3: false = pilihan "Uang dari toko" pada buket uang disembunyikan di Kasir dan /pesan (kosong = tampil) */
  uang_toko?: boolean;
}

/** Titik awal saldo kas kecil: saldo = opening + Σ masuk − Σ keluar (laci meja kamar) sejak `at`. */
export interface PettyAnchor { opening: number; at: string; by?: string }

/** produk = Σ qty × modal; belanja = Σ belanja bahan periode (metode periodik); gabungan = keduanya dijumlah. */
export type HppMethod = 'produk' | 'belanja' | 'gabungan';

/** pin = koordinat tepat; alamat = perkiraan dari geocoding alamat di link */
export type PointSource = 'pin' | 'alamat';
export interface DeliveryCfg { rate: number; min: number; round: number; /** v1.17: radius layanan, km garis lurus dari cabang */ max_km?: number; /** v1.28: tujuan sewa papan dengan antar-jemput tetap */ tujuan?: import('./catalog').TujuanSewa[] }
export interface LoyaltyCfg {
  enabled: boolean;
  earn_per: number; // tiap Rp ini (setelah diskon, tanpa ongkir) = earn_points poin
  earn_points: number;
  point_value: number; // nilai tukar 1 poin (Rp)
  min_redeem: number; // minimal poin sekali tukar
  tier_silver: number; // belanja 12 bulan (Rp) untuk Silver
  tier_gold: number;
}
/** Pertanyaan survei. `id` menjadi kunci jawaban di `order.survey`, sehingga teks boleh diubah tanpa memecah hasil. */
export interface SurveyQuestion { id: string; q: string; options: string[]; active?: boolean }
/** Satu kolom diskon ulasan: nominal tetap (Rp) atau persen dari belanja dengan batas maksimal. */
export interface ReviewTier { id: string; label: string; type: 'rp' | 'persen'; value: number; max?: number; active?: boolean }
export interface EngageCfg {
  enabled: boolean;
  every_n: number; // munculkan pop-up tiap N transaksi per perangkat
  review_url: string; // link ulasan Google Maps
  review_discount_min: number; // v1.2–1.4: dipakai hanya bila review_tiers belum diatur
  review_discount_max: number;
  /** Kolom diskon ulasan yang ditawarkan di pop-up (v1.5). Kosong = diturunkan dari min/maks. */
  review_tiers?: ReviewTier[];
  review_budget: number; // budget diskon ulasan per bulan kalender (Rp); 0 = tanpa batas
  review_min_spend: number; // belanja minimal (subtotal setelah potongan item) agar boleh diskon ulasan
  survey: SurveyQuestion[]; // bank pertanyaan; pop-up memilih `per_popup` pertanyaan aktif secara acak
  per_popup: number;
}

export interface Category extends Base { name: string; sort?: number }

export type ProductType = 'buket' | 'addon' | 'jasa' | 'bahan';
export interface Product extends Base {
  composition?: import('./composition').Ingredient[];
  name: string;
  sku?: string;
  category_id?: string;
  type: ProductType;
  price: number; // harga jual
  cost: number; // HPP (harga pokok) per unit
  track_stock?: boolean;
  min_stock?: number;
  photo?: string; // data URL JPEG kecil
  description?: string;
  active?: boolean;
  catalog?: import('./catalog').CatalogInfo; // v1.12: produk dari daftar harga varian
  public?: boolean; // v1.12: tampil di halaman pemesanan pelanggan
  tampil?: 'checkout' | 'katalog' | 'keduanya'; // v1.23; sejak v1.35 tidak dibaca lagi, tetap ditulis 'checkout' untuk perangkat yang belum diperbarui
  katalog?: boolean | null; // v1.35: false = tidak tampil di katalog (layar Kasir dan halaman pelanggan); kosong = tampil
  unit?: string; // v1.23: satuan add-on, mis. lembar
  valid_from?: string | null; // v1.12: daftar harga berlaku mulai (ISO)
  valid_until?: string | null; // v1.12: diarsipkan mulai (ISO); histori transaksi tetap
}

/** Member = pelanggan terdaftar; nomor member = nomor HP ternormalisasi (08…). Hanya member yang mendapat & menukar poin. */
export interface Customer extends Base { name: string; phone?: string; address?: string; note?: string; birthday?: string; instagram?: string; member?: boolean; member_since?: string }

export interface OrderItem {
  product_id?: string;
  name: string;
  sku?: string;
  qty: number;
  price: number;
  cost: number;
  discount: number; // potongan per baris (Rp)
  note?: string;
  type?: ProductType;
  base_price?: number; // v1.12: harga dasar varian (tanpa add-on/plastik); dipakai aturan DP & plastik
  parts?: ItemPart[]; // v1.12: rincian add-on/plastik/uang/sewa yang sudah termasuk di `price`
  spec?: string[]; // v1.12: spesifikasi untuk tiket produksi (tanpa harga), mis. "+ Edelweiss + Tile"
  choice?: import('./catalog').Choice; // v1.12: pilihan varian (untuk mengubah baris di keranjang)
}

/** Rincian harga satu baris: `price` = harga dasar + Σ amount (per unit). `show: false` = tidak dicetak terpisah. */
export interface ItemPart { label: string; amount: number; kind: 'wajib' | 'opsional' | 'plastik' | 'uang' | 'sewa' | 'kurang'; show?: boolean } // kurang = pengurang harga (amount ≤ 0)

export type Fulfillment = 'sekarang' | 'ambil' | 'antar';
export type ProductionStatus = 'antri' | 'dirangkai' | 'siap' | 'selesai' | 'batal';

export interface Order extends Base {
  history_hidden?: boolean; // Hanya visibilitas Riwayat, tidak membatalkan penjualan
  no: string;
  outlet_id: string;
  device_id?: string;
  cashier_id?: string;
  cashier_name?: string;
  shift_id?: string | null;
  customer_id?: string | null;
  customer_name?: string;
  customer_phone?: string;
  items: OrderItem[];
  subtotal: number; // Σ qty × harga
  item_discount: number; // Σ potongan baris
  order_discount: number; // potongan transaksi
  extra_fee: number; // ongkir/biaya tambahan
  total: number; // subtotal − item_discount − order_discount + extra_fee
  cost_total: number; // Σ qty × HPP
  cash_received?: number;
  change?: number;
  fulfillment: Fulfillment;
  due_at?: string | null; // jadwal ambil/antar (ISO)
  recipient_name?: string;
  recipient_phone?: string;
  delivery_address?: string;
  card_message?: string; // kartu ucapan
  papan?: Partial<import('./papan').Papan>; // v1.28: ucapan papan akrilik + pilihan cetaknya (dicetak dari Print Ucapan)
  notes?: string; // catatan rangkaian
  production_status: ProductionStatus;
  production_note?: string;
  assigned_to?: string | null;
  production_at?: string;
  ready_at?: string;
  done_at?: string;
  void?: boolean;
  void_reason?: string;
  void_at?: string;
  source?: 'app' | 'kasirpintar';
  florist?: string; // nama perangkai yang ditunjuk (tampil di tiket & notifikasi)
  florist_id?: string | null; // v1.10: akun perangkai yang ditunjuk; hanya akun ini yang boleh mengubah antri/dirangkai
  delivery?: { input: string; lat: number; lng: number; km: number; km_source: 'ors' | 'osrm' | 'estimasi' | 'manual'; rate: number; min: number; /** v1.17: asal titik */ point_source?: PointSource } | null;
  manual_discount?: number;
  points_earned?: number;
  points_redeemed?: number;
  points_discount?: number;
  review_discount?: number;
  review_tier?: string; // nama kolom diskon ulasan yang dipilih
  survey?: Record<string, string>; // id pertanyaan -> jawaban (data v1.2: teks pertanyaan -> jawaban)
  cancel_request?: CancelRequest | null; // pengajuan pembatalan pesanan lunas oleh Admin, diputus owner
  text_edited_at?: string; // v1.11: kartu ucapan/catatan terakhir diubah (dicap server)
  text_edited_by?: string;
  text_edited_name?: string;
  rental?: Rental | null; // v1.12: sewa papan akrilik
  ref_order_id?: string; // v1.12: tagihan denda sewa merujuk pesanan sewa asal
}

/** v1.12: sewa papan akrilik per 24 jam dengan jaminan kartu identitas asli. */
export interface Rental {
  start: string; // mulai sewa (ISO)
  due_back: string; // batas kembali (ISO)
  days: number;
  kampus?: string | null; // nama tujuan tetap (Almaksum, Stabat Kota, …): antar-jemput sudah di harga item
  id_type: string; // jenis identitas yang ditinggal (KTP/SIM/KTM/Kartu pelajar)
  id_name: string; // atas nama
  returned_at?: string | null;
  id_returned?: boolean;
  fine_total?: number;
  fine_order_id?: string | null;
  fine_note?: string;
}

export interface CancelRequest {
  status: 'pending' | 'approved' | 'rejected';
  reason: string;
  by: string;
  by_name: string;
  at: string;
  decided_by?: string;
  decided_by_name?: string;
  decided_at?: string;
  decision_note?: string;
}

/** Belanja bahan baku (owner). total = qty × harga satuan (dibulatkan ke rupiah). */
export interface Purchase extends Base {
  date: string; // YYYY-MM-DD
  item: string;
  category?: string;
  qty: number;
  unit?: string;
  price: number;
  total: number;
  supplier?: string;
  note?: string;
  outlet_id?: string;
  source?: 'manual' | 'impor';
}

export type EventKind = 'libur' | 'momen' | 'musim' | 'lokal' | 'data' | 'toko';
/** Event kalender owner: satu hari (date) atau rentang (date..end). */
/** `recurring`: berulang setiap tahun pada tanggal (bulan-hari) yang sama. */
export interface CalEvent extends Base { date: string; end?: string; name: string; kind: EventKind; note?: string; recurring?: boolean }

export interface Payment extends Base {
  order_id: string;
  outlet_id: string;
  method: string;
  amount: number;
  kind: 'lunas' | 'dp' | 'pelunasan';
  shift_id?: string | null;
  user_id?: string;
  void?: boolean;
}

export interface StockMove extends Base {
  product_id: string;
  outlet_id: string;
  qty: number; // + masuk, − keluar
  reason: 'penjualan' | 'batal' | 'stok_masuk' | 'opname' | 'rusak' | 'impor';
  ref_id?: string;
  note?: string;
}

export interface Shift extends Base {
  outlet_id: string;
  device_id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  opening_cash: number;
  closed_at?: string | null;
  expected_cash?: number;
  actual_cash?: number;
  note?: string;
}

export interface CashMove extends Base {
  outlet_id: string;
  shift_id?: string | null;
  type: 'masuk' | 'keluar';
  category: string;
  biaya: boolean; // dihitung sebagai beban di laba rugi
  method: string; // Tunai = memengaruhi laci kas
  /** v1.9: laci asal/tujuan. 'kamar' = laci meja kamar (kas kecil). Kosong = data lama: laci kasir pada shift-nya. */
  drawer?: 'kasir' | 'kamar';
  amount: number;
  note?: string;
  user_id?: string;
  user_name?: string;
}

export type PrintTarget = 'kasir' | 'produksi';
export interface PrintJob extends Base {
  target: PrintTarget;
  order_id: string;
  kind: 'struk' | 'tiket';
  status: 'pending' | 'printing' | 'done' | 'error';
  from_device?: string;
  printed_by?: string;
  printed_at?: string;
  error?: string;
  copy_label?: string; // v1.11: label salinan (mis. REVISI) ikut dicetak stasiun
  manual?: boolean; // v1.24.4: dicetak di perangkat lain atau dihapus dari antrean oleh pengguna, bukan oleh stasiun
}

/** Frekuensi biaya: per bulan, tiap N bulan, per tahun, sekali (pada `date`), atau persen dari penjualan bersih periode. */
export type CostFreq = 'bulan' | 'n_bulan' | 'tahun' | 'sekali' | 'persen';
export type CostGroup = 'tunjangan' | 'utilitas' | 'perawatan' | 'operasional' | 'kas';
export type StaffRole = 'perangkai' | 'admin' | 'lain';
/**
 * Gaji & biaya (koleksi `costs`, khusus owner: tulis dan baca).
 * - `pegawai`: gaji per bulan, bonus tahunan, mulai/berhenti kerja (untuk THR proporsional dan alokasi gaji).
 * - `thr`: aturan THR (pengali × gaji; masa kerja < 12 bulan proporsional).
 * - `biaya`: biaya operasional dengan frekuensi; `pl: false` = tidak mengurangi laba (mis. uang standby laci).
 */
export interface CostItem extends Base {
  kind: 'pegawai' | 'thr' | 'bonus' | 'biaya';
  name: string;
  role?: StaffRole;
  salary?: number;
  bonus_year?: number; // budget bonus setahun pegawai ini (0/kosong = budget bawaan aturan bonus)
  bonus_fix?: number | null; // v1.20: nilai bonus ditetapkan owner, menggantikan hitungan masa kerja (null = otomatis)
  train?: number; // aturan bonus: masa training (bulan), belum mendapat bonus
  full?: number; // aturan bonus: masa kerja (bulan) untuk bonus penuh
  start?: string; // tanggal mulai bekerja: dasar masa kerja untuk THR & bonus
  user_id?: string; // v1.19.4: akun staff pemilik baris gaji ini (tanpa isi: dicocokkan nama depan)
  end?: string;
  mult?: number;
  group?: CostGroup;
  amount?: number;
  freq?: CostFreq;
  every?: number;
  date?: string;
  pct?: number;
  pl?: boolean;
  active?: boolean;
  note?: string;
  sort?: number;
}

export type Collection =
  | 'outlets' | 'staff' | 'devices' | 'settings' | 'categories' | 'products' | 'customers'
  | 'orders' | 'payments' | 'stock_moves' | 'shifts' | 'cash_moves' | 'print_jobs' | 'purchases' | 'events' | 'costs';

export const COLLECTIONS: Collection[] = [
  'outlets', 'staff', 'devices', 'settings', 'categories', 'products', 'customers',
  'orders', 'payments', 'stock_moves', 'shifts', 'cash_moves', 'print_jobs', 'purchases', 'events', 'costs',
];
