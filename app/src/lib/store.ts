// Operasi data tingkat-domain. Semua tulis lewat save() → tabel lokal + outbox → sinkron otomatis.
import { bersihPapan, isiPapan } from './papan';
import { cashIssue } from './tender';
import { db, getMeta, setMeta } from './db';
import { getSession, isNative } from './session';
import { sync } from './sync';
import { cartTotals, paidOf } from './calc';
import { memberNo } from './format';
import { selesaiSaatLunas } from './rules';
import { isDenda } from './produksi';
import { untukAndroid } from './print/bt';
import type {
  CashMove, Collection, Customer, Fulfillment, Order, OrderItem, Payment, PrintJob, PrintTarget, ProductionStatus, Shift, StockMove,
} from './types';

export function newId(prefix = '') {
  const t = Date.now().toString(36);
  const r = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('');
  return `${prefix}${t}${r}`;
}

const nowIso = () => new Date().toISOString();

/** Tulis lokal + antre ke server. `patch` digabung ke rekaman yang ada (per kolom). */
export async function save<T extends object>(c: Collection, id: string, patch: Partial<T>): Promise<void> {
  const table = db.table(c);
  await db.transaction('rw', table, db.outbox, async () => {
    const cur = await table.get(id);
    const ts = nowIso();
    const p: Record<string, unknown> = { ...patch };
    if (!cur && !p.created_at) p.created_at = ts;
    await table.put({ ...(cur || {}), ...p, id, updated_at: ts });
    await db.outbox.add({ c, id, patch: p, ts: Date.now() });
  });
  sync.schedulePush();
}

export async function saveMany(items: { c: Collection; id: string; patch: Record<string, unknown> }[]) {
  const tables = [...new Set(items.map((i) => i.c))].map((c) => db.table(c));
  await db.transaction('rw', [...tables, db.outbox], async () => {
    const ts = nowIso();
    for (const it of items) {
      const table = db.table(it.c);
      const cur = await table.get(it.id);
      const p = { ...it.patch };
      if (!cur && !p.created_at) p.created_at = ts;
      await table.put({ ...(cur || {}), ...p, id: it.id, updated_at: ts });
      await db.outbox.add({ c: it.c, id: it.id, patch: p, ts: Date.now() });
    }
  });
  sync.schedulePush();
}

// ---------------- konfigurasi perangkat (lokal, tidak disinkronkan) ----------------
export type PrinterMode = 'none' | 'bluetooth' | 'lan' | 'system' | 'relay';
export interface PrinterConfig { mode: PrinterMode; address?: string; name?: string; host?: string; port?: number; width: 58 | 80; copies: number }
export interface DeviceConfig {
  outletId: string;
  printers: Record<PrinterTarget, PrinterConfig>;
  stationTargets: PrinterTarget[]; // target relay yang dicetak otomatis oleh perangkat ini
  autoPrint: boolean;
}
type PrinterTarget = PrintTarget;

export const DEFAULT_DEVICE_CONFIG: DeviceConfig = {
  outletId: 'outlet-utama',
  printers: {
    kasir: { mode: 'system', width: 58, copies: 1, port: 9100 },
    produksi: { mode: 'relay', width: 80, copies: 1, port: 9100 },
  },
  stationTargets: [],
  autoPrint: true,
};

/** Dokumen checkout yang dikirim ke stasiun cetak. v1.24.4: Ready tidak punya tiket produksi, sama seperti cetak langsung (murni, diuji). */
export const relayTargets = (cfg: DeviceConfig, fulfillment: Fulfillment): PrintTarget[] =>
  (['kasir', 'produksi'] as PrintTarget[]).filter((t) => cfg.autoPrint && cfg.printers[t].mode === 'relay' && !(t === 'produksi' && fulfillment === 'sekarang'));

let deviceConfigCache: DeviceConfig | null = null;
export async function getDeviceConfig(): Promise<DeviceConfig> {
  if (!deviceConfigCache) {
    const c = await getMeta<DeviceConfig | null>('device_config', null);
    deviceConfigCache = c ? { ...DEFAULT_DEVICE_CONFIG, ...c, printers: { ...DEFAULT_DEVICE_CONFIG.printers, ...c.printers } } : DEFAULT_DEVICE_CONFIG;
    if (isNative()) deviceConfigCache = untukAndroid(deviceConfigCache); // v1.32.2
  }
  return deviceConfigCache;
}
export async function setDeviceConfig(c: DeviceConfig) {
  deviceConfigCache = c;
  await setMeta('device_config', c);
  window.dispatchEvent(new Event('device-config'));
}

// ---------------- nomor transaksi ----------------
/** Format: YYMMDD-<kode perangkat><urut 3 digit>, unik walau offline karena kode perangkat unik. */
export async function nextOrderNo(date = new Date()): Promise<string> {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${String(date.getFullYear()).slice(2)}${p(date.getMonth() + 1)}${p(date.getDate())}`;
  const code = getSession().device?.code || 'X';
  const key = `orderseq:${day}:${code}`;
  let seq = (await getMeta<number>(key, 0)) + 1;
  const prefix = `${day}-${code}`;
  const existing = await db.orders.where('no').startsWith(prefix).toArray();
  for (const o of existing) {
    // hanya nomor milik perangkat ini: "261115-KK2001" (perangkat KK2) juga berawalan "261115-KK"
    if (o.device_id && o.device_id !== getSession().deviceId) continue;
    const m = o.no.slice(prefix.length).match(/^\d{3,}$/);
    if (m) seq = Math.max(seq, Number(m[0]) + 1);
  }
  await setMeta(key, seq);
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// ---------------- shift ----------------
export async function activeShift(): Promise<Shift | undefined> {
  const s = getSession();
  const list = await db.shifts.where('device_id').equals(s.deviceId).toArray();
  return list.filter((x) => !x.closed_at && !x.deleted).sort((a, b) => b.opened_at.localeCompare(a.opened_at))[0];
}

// ---------------- checkout ----------------
export interface CheckoutInput {
  items: OrderItem[];
  outletId?: string; // v1.11: cabang transaksi (bawaan: activeOutletId)
  orderDiscount: number;
  extraFee: number;
  customer: { id?: string | null; name: string; phone: string; registerMember?: boolean };
  fulfillment: Fulfillment;
  dueAt: string | null;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  cardMessage: string;
  papan?: Order['papan'];
  notes: string;
  payMethod: string;
  payAmount: number; // nominal yang dicatat sebagai pembayaran (≤ total)
  cashReceived: number; // uang diterima (tunai), untuk kembalian
  florist?: string;
  floristId?: string;
  delivery?: Order['delivery'];
  manualDiscount?: number;
  pointsRedeemed?: number;
  pointsDiscount?: number;
  reviewDiscount?: number;
  reviewTier?: string;
  survey?: Record<string, string>;
  pointsEarned?: number;
  rental?: Order['rental']; // v1.12: sewa papan akrilik
  refOrderId?: string; // v1.12: tagihan denda sewa
  pemutihan?: { alasan: string; langsung?: boolean }; // v1.32: denda yang diajukan untuk diputihkan (kasir) atau langsung diputihkan (owner)
}

/**
 * v1.11: cabang aktif = cabang akun yang login (kasir/perangkai; mis. Putri → Cabang 1), owner = cabang pilihan
 * perangkat. Dipakai untuk titik awal ongkir dan `outlet_id` transaksi.
 */
export function activeOutletId(cfg: Pick<DeviceConfig, 'outletId'>, user = getSession().user): string {
  if (user && user.role !== 'owner' && user.outlet_id) return user.outlet_id;
  return cfg.outletId;
}

export async function checkout(inp: CheckoutInput): Promise<Order> {
  const s = getSession();
  const cfg = await getDeviceConfig();
  const outletId = inp.outletId || activeOutletId(cfg);
  const shift = await activeShift();
  const t = cartTotals(inp.items, inp.orderDiscount, inp.extraFee);
  const ts = nowIso();
  const writes: { c: Collection; id: string; patch: Record<string, unknown> }[] = [];

  // pelanggan: pakai yang ada (berdasar nomor HP ternormalisasi) atau buat baru bila nama/HP diisi
  let customerId = inp.customer.id || null;
  const mn = memberNo(inp.customer.phone);
  const phone = mn || inp.customer.phone.replace(/[^\d+]/g, '');
  let existing = customerId ? await db.customers.get(customerId) : undefined;
  if (!existing && mn) existing = (await db.customers.where('phone').equals(mn).first()) || (await db.customers.filter((c) => !c.deleted && memberNo(c.phone) === mn).first());
  if (existing) customerId = existing.id;
  if (!customerId && (inp.customer.name.trim() || phone)) {
    customerId = newId('c');
    writes.push({ c: 'customers', id: customerId, patch: { name: inp.customer.name.trim() || phone, phone } satisfies Partial<Customer> });
  }
  // member: nomor member = nomor HP. Hanya member yang mendapat/menukar poin.
  const registering = !!(inp.customer.registerMember && mn && customerId && !existing?.member);
  if (registering) writes.push({ c: 'customers', id: customerId!, patch: { member: true, member_since: ts, phone: mn } satisfies Partial<Customer> });
  const isMember = !!(existing?.member || registering);

  const payAmount = Math.max(0, Math.min(inp.payAmount, t.total));
  const issue = cashIssue(inp.payMethod, payAmount, inp.cashReceived);
  if (issue) throw new Error(issue);
  const orderId = newId('o');
  const order: Order = {
    id: orderId,
    no: await nextOrderNo(),
    outlet_id: outletId,
    device_id: s.deviceId,
    cashier_id: s.user?.id,
    cashier_name: s.user?.name,
    shift_id: shift?.id || null,
    customer_id: customerId,
    customer_name: inp.customer.name.trim(),
    customer_phone: phone,
    items: inp.items,
    ...t,
    cash_received: inp.payMethod === 'Tunai' ? inp.cashReceived : payAmount,
    change: inp.payMethod === 'Tunai' ? Math.max(0, inp.cashReceived - payAmount) : 0,
    fulfillment: inp.fulfillment,
    due_at: inp.fulfillment === 'sekarang' ? ts : inp.dueAt,
    recipient_name: inp.recipientName,
    recipient_phone: inp.recipientPhone,
    delivery_address: inp.deliveryAddress,
    card_message: inp.cardMessage,
    ...(isiPapan(inp.papan) ? { papan: bersihPapan(inp.papan!) } : {}),
    notes: inp.notes,
    // Ready (buket jadi, langsung dibawa): tidak masuk antrean rangkai. Lunas = selesai; belum lunas = siap (tagih pelunasan).
    production_status: inp.fulfillment === 'sekarang' ? (payAmount >= t.total ? 'selesai' : 'siap') : 'antri',
    ...(inp.fulfillment === 'sekarang' ? { ready_at: ts, ...(payAmount >= t.total ? { done_at: ts } : {}) } : {}),
    source: 'app',
    created_at: ts,
    florist: inp.fulfillment === 'sekarang' ? '' : inp.florist || '',
    florist_id: inp.fulfillment === 'sekarang' ? null : inp.floristId || null,
    delivery: inp.fulfillment === 'antar' ? inp.delivery || null : null,
    manual_discount: inp.manualDiscount || 0,
    points_redeemed: isMember ? inp.pointsRedeemed || 0 : 0,
    points_discount: isMember ? inp.pointsDiscount || 0 : 0,
    review_discount: inp.reviewDiscount || 0,
    review_tier: inp.reviewDiscount ? inp.reviewTier || undefined : undefined,
    survey: inp.survey && Object.keys(inp.survey).length ? inp.survey : undefined,
    points_earned: isMember ? inp.pointsEarned || 0 : 0,
    ...(inp.rental ? { rental: inp.rental } : {}),
    ...(inp.refOrderId ? { ref_order_id: inp.refOrderId } : {}),
  };
  delete (order as any).qty;
  if (inp.pemutihan) {
    const cr = { status: 'pending' as const, reason: inp.pemutihan.alasan.trim(), by: s.user?.id || '', by_name: s.user?.name || '', at: ts };
    Object.assign(order, { cancel_request: cr });
    // tetap tercatat di Riwayat sebagai transaksi batal beserta alasan dan nama owner
    if (inp.pemutihan.langsung) Object.assign(order, { ...batalPatch(alasanPutih(cr.reason, cr.by_name), ts), cancel_request: { ...cr, status: 'approved', decided_by: cr.by, decided_by_name: cr.by_name, decided_at: ts } });
  }
  writes.push({ c: 'orders', id: orderId, patch: order as any });

  if (payAmount > 0) {
    const pay: Omit<Payment, 'id'> = {
      order_id: orderId, outlet_id: outletId, method: inp.payMethod, amount: payAmount,
      kind: payAmount >= t.total ? 'lunas' : 'dp', shift_id: shift?.id || null, user_id: s.user?.id, created_at: ts,
    };
    writes.push({ c: 'payments', id: newId('p'), patch: pay as any });
  }

  // stok: kurangi untuk produk yang dilacak
  const products = await db.products.bulkGet(inp.items.map((i) => i.product_id || ''));
  inp.items.forEach((it, i) => {
    if (products[i]?.track_stock) {
      const mv: Omit<StockMove, 'id'> = { product_id: it.product_id!, outlet_id: outletId, qty: -it.qty, reason: 'penjualan', ref_id: orderId, created_at: ts };
      writes.push({ c: 'stock_moves', id: newId('m'), patch: mv as any });
    }
  });

  // tiket ke printer yang dikelola perangkat lain (mode relay)
  for (const target of inp.pemutihan ? [] : relayTargets(cfg, inp.fulfillment)) {
    const job: Omit<PrintJob, 'id'> = { target, order_id: orderId, kind: target === 'kasir' ? 'struk' : 'tiket', status: 'pending', from_device: s.deviceId, created_at: ts };
    writes.push({ c: 'print_jobs', id: newId('j'), patch: job as any });
  }

  await saveMany(writes);
  return order;
}

export async function addPayment(order: Order, method: string, amount: number) {
  const s = getSession();
  const cfg = await getDeviceConfig();
  const shift = await activeShift();
  const paid = paidOf(order.id, await db.payments.where('order_id').equals(order.id).toArray());
  const amt = Math.max(0, Math.min(amount, order.total - paid));
  if (!amt) return 0;
  const pay: Omit<Payment, 'id'> = {
    order_id: order.id, outlet_id: order.outlet_id || cfg.outletId, method, amount: amt, kind: 'pelunasan',
    shift_id: shift?.id || null, user_id: s.user?.id,
  };
  const writes: { c: Collection; id: string; patch: Record<string, unknown> }[] = [{ c: 'payments', id: newId('p'), patch: pay as any }];
  const cur = (await db.orders.get(order.id)) || order; // status terbaru, bukan yang tampil saat jendela dibuka
  if (selesaiSaatLunas(cur, paid + amt)) writes.push({ c: 'orders', id: order.id, patch: { production_status: 'selesai', done_at: nowIso() } });
  await saveMany(writes);
  return amt;
}

export async function setProductionStatus(order: Order, status: ProductionStatus) {
  const ts = nowIso();
  const patch: Partial<Order> = { production_status: status };
  if (status === 'dirangkai') { patch.production_at = ts; patch.assigned_to = getSession().user?.id; }
  if (status === 'siap') patch.ready_at = ts;
  if (status === 'selesai') patch.done_at = ts;
  await save<Order>('orders', order.id, patch);
}

/** v1.11: ubah kartu ucapan & catatan rangkaian (server mengecap siapa & kapan). */
export async function editOrderText(order: Order, card: string, notes: string) {
  const u = getSession().user;
  await save<Order>('orders', order.id, { card_message: card.trim().slice(0, 500), notes: notes.trim().slice(0, 500), text_edited_at: nowIso(), text_edited_by: u?.id, text_edited_name: u?.name });
}

/** v1.28: simpan ucapan papan ke pesanan supaya bisa dicetak ulang dengan susunan yang sama. */
export async function savePapan(order: Order, papan: NonNullable<Order['papan']>) {
  const u = getSession().user;
  await save<Order>('orders', order.id, { papan: bersihPapan(papan), text_edited_at: nowIso(), text_edited_by: u?.id, text_edited_name: u?.name });
}

/** v1.12: catat pengembalian sewa akrilik (denda, bila ada, dibuat sebagai transaksi tersendiri oleh pemanggil). */
export async function markRentalReturned(order: Order, r: { idReturned: boolean; fineTotal: number; fineOrderId?: string | null; note?: string }) {
  if (!order.rental) return;
  await save<Order>('orders', order.id, { rental: { ...order.rental, returned_at: nowIso(), id_returned: r.idReturned, fine_total: r.fineTotal, fine_order_id: r.fineOrderId || null, fine_note: r.note || '' } });
}

const batalPatch = (reason: string, ts: string) => ({ void: true, void_reason: reason, void_at: ts, production_status: 'batal' as const });
export const alasanPutih = (alasan: string, owner?: string) => `Pemutihan denda oleh ${owner || 'owner'}: ${alasan}`;

export async function voidOrder(order: Order, reason: string, extra: Partial<Order> = {}) {
  const writes: { c: Collection; id: string; patch: Record<string, unknown> }[] = [
    { c: 'orders', id: order.id, patch: { ...batalPatch(reason, nowIso()), ...extra } },
  ];
  for (const p of await db.payments.where('order_id').equals(order.id).toArray()) {
    if (!p.void) writes.push({ c: 'payments', id: p.id, patch: { void: true } });
  }
  const moves = (await db.stock_moves.toArray()).filter((m) => m.ref_id === order.id && m.reason === 'penjualan');
  for (const m of moves) {
    writes.push({ c: 'stock_moves', id: newId('m'), patch: { product_id: m.product_id, outlet_id: m.outlet_id, qty: -m.qty, reason: 'batal', ref_id: order.id } });
  }
  await saveMany(writes);
}

/** Buka shift di perangkat ini dengan kas awal laci. */
export async function openShift(openingCash: number) {
  const s = getSession();
  const cfg = await getDeviceConfig();
  await save<Shift>('shifts', newId('s'), { outlet_id: cfg.outletId, device_id: s.deviceId, user_id: s.user!.id, user_name: s.user!.name, opened_at: nowIso(), opening_cash: openingCash, closed_at: null });
}

/** Admin: ajukan pembatalan pesanan lunas ke owner (wajib beralasan). */
export async function requestCancel(order: Order, reason: string) {
  const u = getSession().user;
  await save<Order>('orders', order.id, { cancel_request: { status: 'pending', reason: reason.trim(), by: u?.id || '', by_name: u?.name || '', at: nowIso() } });
}
export async function withdrawCancel(order: Order) {
  await save<Order>('orders', order.id, { cancel_request: null });
}
/** Owner: setujui (pesanan & pembayaran dibatalkan) atau tolak pengajuan. */
export async function decideCancel(order: Order, approve: boolean, note = '') {
  const u = getSession().user;
  const cr = order.cancel_request;
  if (!cr) return;
  const decided = { ...cr, status: approve ? 'approved' as const : 'rejected' as const, decided_by: u?.id, decided_by_name: u?.name, decided_at: nowIso(), decision_note: note.trim() };
  if (approve) await voidOrder(order, isDenda(order) ? `${alasanPutih(cr.reason, u?.name)} (diajukan ${cr.by_name})` : `${cr.reason} (diajukan ${cr.by_name}, disetujui ${u?.name || 'owner'})`, { cancel_request: decided });
  else await save<Order>('orders', order.id, { cancel_request: decided });
}

/** Catat kas masuk/keluar. Sejak v1.9 selalu laci meja kamar (kas kecil); shift aktif dicatat hanya sebagai jejak. */
export async function addCashMove(m: Omit<CashMove, 'id' | 'outlet_id' | 'shift_id' | 'user_id' | 'drawer'>) {
  const cfg = await getDeviceConfig();
  const shift = await activeShift();
  const u = getSession().user;
  await save<CashMove>('cash_moves', newId('k'), { ...m, drawer: 'kamar', outlet_id: cfg.outletId, shift_id: shift?.id || null, user_id: u?.id, user_name: u?.name });
}

export async function stockLevels(outletId?: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const m of await db.stock_moves.toArray()) {
    if (m.deleted || (outletId && m.outlet_id !== outletId)) continue;
    map.set(m.product_id, (map.get(m.product_id) || 0) + m.qty);
  }
  return map;
}
