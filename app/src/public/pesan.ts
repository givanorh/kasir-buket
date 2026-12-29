// v1.12: halaman pemesanan pelanggan (/pesan). Ringan (tanpa React/Dexie): pelanggan mengetik buket yang diinginkan,
// harga dihitung dari katalog toko (aturan sama dengan Kasir: add-on wajib/opsional, plastik gratis ≤ 300 rb,
// uang dari toko, sewa akrilik), lalu ringkasan dikirim ke WhatsApp cabang pilihan. Tidak ada data yang disimpan di server.
import './pesan.css';
import { baseLabel, stepTitle, catalogItem, groupsOf, isPembeda, optionLabel, PECAHAN, PLASTIK_FREE_MAX, priceItem, sewaKe, TUJUAN_SEWA, type TujuanSewa, visibleParts, type CatalogProduct, type Choice } from '../lib/catalog';
import { narrow, nextQuestion, parseOrder } from '../lib/parse-order';
import { dpRuleOf, minDownPayment, type DpSettings } from '../lib/dp';
import type { OrderItem } from '../lib/types';

interface Outlet { id: string; name: string; address: string; wa: string }
interface Catalog { store: string; outlets: Outlet[]; products: CatalogProduct[]; uang_toko?: boolean; tujuan_sewa?: TujuanSewa[]; dp?: DpSettings }

const rp = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
const num = (n: number) => Math.round(n).toLocaleString('id-ID');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** 08xx → 628xx untuk tautan wa.me */
export const waNumber = (p: string) => { const d = p.replace(/\D/g, ''); return d.startsWith('0') ? `62${d.slice(1)}` : d.startsWith('62') ? d : `62${d}`; };

const root = document.getElementById('pesan')!;
let cat: Catalog = { store: '', outlets: [], products: [] };
let lines: OrderItem[] = [];
type Msg = { from: 'bot' | 'me'; html: string };
const msgs: Msg[] = [];
let pending: { cands: CatalogProduct[]; qty: number; choice: Choice } | null = null;
let outletId = '';
let custName = '';
let when = '';
let how: 'ambil' | 'antar' = 'ambil';

async function load() {
  const base = location.origin;
  const r = await fetch(`${base}/api/public/catalog`, { headers: /ngrok/i.test(base) ? { 'ngrok-skip-browser-warning': '1' } : {} });
  if (!r.ok) throw new Error('Katalog tidak dapat dimuat');
  cat = await r.json();
  outletId = cat.outlets[0]?.id || '';
  document.title = `Pesan Buket · ${cat.store}`;
  bot(`Halo! Ketik buket yang diinginkan, misalnya <i>"round bouquet 20 kuntum pakai edelweiss tile"</i>, <i>"buket uang 30 lembar"</i>, atau <i>"sewa akrilik biasa 2 hari"</i>. Harga dihitung otomatis.`);
  bot('Atau pilih jenis buket:', groupsOf(cat.products).map((g) => ({ label: `${g.group} · mulai ${num(g.min)}`, act: () => choose(g.items, 1, {}) })));
}

type Chip = { label: string; act: () => void };
const chipSets: Chip[][] = [];
function bot(html: string, chips?: Chip[]) {
  if (chips) { chipSets.push(chips); html += `<div class="chips" data-set="${chipSets.length - 1}">${chips.map((c, i) => `<button data-i="${i}">${esc(c.label)}</button>`).join('')}</div>`; }
  msgs.push({ from: 'bot', html });
  render();
}

function choose(cands: CatalogProduct[], qty: number, choice: Choice) {
  pending = { cands, qty, choice };
  const q = nextQuestion(cands);
  if (!cands.length) { bot('Maaf, buket itu belum ada di daftar harga. Coba sebut jenisnya (round, hand bouquet, buket uang, boneka jumbo, selempang, bingkai, papan ucapan).'); return; }
  if (q) {
    // v1.25: satu jenis dengan beberapa bahan (Hand Bouquet) → cukup menanyakan bahannya
    const jenis = cands[0].catalog!.jenis, bahan = q.level < 0 && cands.every((p) => p.catalog!.jenis === jenis);
    const label = (o: string) => optionLabel(bahan ? o.replace(`${jenis} · `, '') : o, q.options.map((value) => ({ value })));
    bot(bahan ? `Pilih bahan ${esc(jenis)}:` : q.level < 0 ? 'Jenis yang mana?' : `Pilih ${stepTitle(cands[0], q.level, q.options, cands).toLowerCase()}:`, q.options.map((o) => ({ label: label(o), act: () => { me(label(o)); choose(narrow(cands, q.level, o), qty, choice); } })));
    return;
  }
  render();
}

function me(text: string) { msgs.push({ from: 'me', html: esc(text) }); }

function onSend(text: string) {
  if (!text.trim()) return;
  me(text);
  const r = parseOrder(text, cat.products, tujuan().map((x) => x.nama));
  if (cat.uang_toko === false) delete r.choice.uang;
  if (!r.candidates.length) { bot(`Maaf, belum ketemu${r.unknown.length ? ` untuk "${esc(r.unknown.join(' '))}"` : ''}. Pilih jenis buket:`, groupsOf(cat.products).map((g) => ({ label: g.group, act: () => choose(g.items, r.qty, r.choice) }))); return; }
  choose(r.candidates, r.qty, r.choice);
}

const tujuan = () => cat.tujuan_sewa || TUJUAN_SEWA;
/** Kartu konfigurasi untuk satu SKU yang sudah pasti. */
function configCard(): string {
  if (!pending || pending.cands.length !== 1) return '';
  const p = pending.cands[0];
  const c = p.catalog!;
  const ch = pending.choice;
  const pr = priceItem(c, p.price, { ...ch, ...(c.uang ? { uang: ch.uang || { sumber: 'pelanggan' } } : {}), ...(c.sewa ? { sewa: sewaKe(ch.sewa?.hari || 1, ch.sewa?.kampus, tujuan(), p) } : {}) }, { pembeda: isPembeda(c, cat.products) });
  const parts = visibleParts(pr.parts);
  return `<div class="card cfg" data-testid="pesan-cfg">
    <b>${esc(p.name)}</b>
    ${c.deskripsi ? `<small>${esc(c.deskripsi)}</small>` : ''}
    <div class="rows"><div><span>${baseLabel(c)}</span><span>${num(pr.base)}</span></div>
      ${parts.map((x) => `<div><span>+ ${esc(x.label)}</span><span>${x.amount ? num(x.amount) : 'gratis'}</span></div>`).join('')}
      ${c.plastik && p.price <= PLASTIK_FREE_MAX && (!c.plastik_opsional || ch.plastik) ? '<div class="muted"><span>+ Plastik</span><span>gratis</span></div>' : ''}
    </div>
    ${c.opsional.map((a) => `<label class="opt"><input type="checkbox" data-op="${esc(a.name)}" ${ch.opsional?.includes(a.name) ? 'checked' : ''}> + ${esc(a.name)} (${num(a.price)})</label>`).join('')}
    ${c.plastik_opsional ? `<label class="opt"><input type="checkbox" data-plastik ${ch.plastik ? 'checked' : ''}> Pakai plastik</label>` : ''}
    ${c.uang && cat.uang_toko !== false ? `<div class="opt">Uang: <select data-uang><option value="pelanggan">dari saya sendiri</option><option value="toko" ${ch.uang?.sumber === 'toko' ? 'selected' : ''}>disediakan toko (+15.000 + nominal)</option></select>
      ${ch.uang?.sumber === 'toko' ? `<select data-pecahan><option value="">pilih pecahan</option>${PECAHAN.map((x) => `<option value="${x}" ${ch.uang?.pecahan === x ? 'selected' : ''}>${num(x)}</option>`).join('')}</select>` : ''}</div>` : ''}
    ${c.sewa ? `<div class="opt">Lama sewa <input type="number" min="1" value="${ch.sewa?.hari || 1}" data-hari> × 24 jam · Tujuan <select data-kampus><option value="">lainnya / ambil sendiri</option>${tujuan().map((x) => `<option value="${esc(x.nama)}" ${ch.sewa?.kampus === x.nama ? 'selected' : ''}>${esc(x.nama)} (antar + jemput ${num(x.antar)})</option>`).join('')}</select>
      <small>Wajib meninggalkan kartu identitas asli. Tujuan lain: ongkir × 2 (antar + jemput) menurut jarak.</small></div>` : ''}
    <div class="row-total"><span>Jumlah <input type="number" min="1" value="${pending.qty}" data-qty></span><b data-testid="pesan-harga">${rp(pr.unit * pending.qty)}</b></div>
    <button class="primary" data-add ${c.uang && ch.uang?.sumber === 'toko' && !ch.uang.pecahan ? 'disabled' : ''}>Tambah ke pesanan</button>
  </div>`;
}

function waText(): string {
  const out = cat.outlets.find((o) => o.id === outletId);
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const aturan = dpRuleOf(cat.dp), dp = minDownPayment(lines, aturan).min;
  const body = lines.map((l, i) => {
    const extra = visibleParts(l.parts).map((x) => `   + ${x.label}${x.amount ? ` ${num(x.amount)}` : ''}`);
    const spec = (l.spec || []).filter((x) => /^Uang dari|^SEWA|Tanpa plastik/.test(x)).map((x) => `   ${x}`);
    return [`${i + 1}. ${l.qty}x ${l.name} = ${rp(l.price * l.qty)}`, ...extra, ...spec].join('\n');
  }).join('\n');
  return [
    `Halo ${cat.store}${out ? ` ${out.name}` : ''}, saya ingin memesan:`, body, `Total: ${rp(total)} (belum termasuk ongkir bila diantar)`,
    ...(dp ? [`DP minimal: ${rp(dp)}${aturan.cara === 'persen' ? ` (${aturan.percent}% buket ≥ ${rp(aturan.threshold)})` : ''}`] : []),
    `Nama: ${custName || '-'}`, `${how === 'antar' ? 'Diantar' : 'Diambil'}: ${when || '-'}`,
  ].join('\n');
}

function render() {
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const out = cat.outlets.find((o) => o.id === outletId);
  root.innerHTML = `
  <header><b>${esc(cat.store || 'Pesan Buket')}</b><span>Hitung harga buket sendiri</span></header>
  <main>
    <section class="chat" aria-live="polite">${msgs.map((m) => `<div class="msg ${m.from}">${m.html}</div>`).join('')}${configCard()}</section>
    <form class="send"><input name="q" placeholder="Ketik buket yang diinginkan…" autocomplete="off" aria-label="Pesan" data-testid="pesan-input"><button class="primary">Kirim</button></form>
    <section class="card order" data-testid="pesan-ringkasan">
      <h2>Pesanan Anda</h2>
      ${lines.length ? lines.map((l, i) => `<div class="line"><span>${l.qty}× ${esc(l.name)}${visibleParts(l.parts).map((x) => `<small>+ ${esc(x.label)}</small>`).join('')}</span><b>${num(l.price * l.qty)}</b><button data-del="${i}" aria-label="Hapus">×</button></div>`).join('') : '<p class="muted">Belum ada buket.</p>'}
      <div class="line total"><span>Total</span><b data-testid="pesan-total">${rp(total)}</b></div>
      <label>Nama <input data-name value="${esc(custName)}" placeholder="Nama pemesan"></label>
      <label>Cabang <select data-outlet>${cat.outlets.map((o) => `<option value="${o.id}" ${o.id === outletId ? 'selected' : ''}>${esc(o.name)}${o.address ? ` · ${esc(o.address)}` : ''}</option>`).join('')}</select></label>
      <label>Diambil / diantar <select data-how><option value="ambil">Diambil di toko</option><option value="antar" ${how === 'antar' ? 'selected' : ''}>Diantar (ongkir dihitung toko)</option></select></label>
      <label>Tanggal & jam <input data-when value="${esc(when)}" placeholder="mis. Sabtu 6 Des, 10.00"></label>
      <a class="wa ${lines.length && out?.wa ? '' : 'off'}" data-testid="pesan-wa" target="_blank" rel="noopener" href="${lines.length && out?.wa ? `https://wa.me/${waNumber(out.wa)}?text=${encodeURIComponent(waText())}` : '#'}">Kirim pesanan via WhatsApp${out?.wa ? ` (${esc(out.name)})` : ''}</a>
    </section>
  </main>`;
  const chat = root.querySelector('.chat')!;
  chat.scrollTop = chat.scrollHeight;
  bind();
}

function bind() {
  const $ = <T extends Element>(s: string) => root.querySelector<T & HTMLElement>(s);
  root.querySelectorAll<HTMLElement>('.chips[data-set] button').forEach((b) => b.addEventListener('click', () => {
    const set = chipSets[Number(b.parentElement!.dataset.set)];
    set?.[Number(b.dataset.i)]?.act();
  }));
  $('form.send')?.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target as HTMLFormElement; const q = (f.elements.namedItem('q') as HTMLInputElement).value; onSend(q); });
  if (pending?.cands.length === 1) {
    const ch = pending.choice;
    root.querySelectorAll<HTMLInputElement>('[data-op]').forEach((x) => x.addEventListener('change', () => { const n = x.dataset.op!; ch.opsional = x.checked ? [...(ch.opsional || []), n] : (ch.opsional || []).filter((o) => o !== n); render(); }));
    $<HTMLInputElement>('[data-plastik]')?.addEventListener('change', (e) => { ch.plastik = (e.target as HTMLInputElement).checked; render(); });
    $<HTMLSelectElement>('[data-uang]')?.addEventListener('change', (e) => { ch.uang = { sumber: (e.target as HTMLSelectElement).value as 'pelanggan' | 'toko' }; render(); });
    $<HTMLSelectElement>('[data-pecahan]')?.addEventListener('change', (e) => { ch.uang = { sumber: 'toko', pecahan: Number((e.target as HTMLSelectElement).value) || undefined }; render(); });
    $<HTMLInputElement>('[data-hari]')?.addEventListener('change', (e) => { ch.sewa = { ...(ch.sewa || { kampus: null }), hari: Math.max(1, Number((e.target as HTMLInputElement).value) || 1) }; render(); });
    $<HTMLSelectElement>('[data-kampus]')?.addEventListener('change', (e) => { ch.sewa = { hari: ch.sewa?.hari || 1, kampus: (e.target as HTMLSelectElement).value || null }; render(); });
    $<HTMLInputElement>('[data-qty]')?.addEventListener('change', (e) => { pending!.qty = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); render(); });
    $('[data-add]')?.addEventListener('click', () => {
      const p = pending!.cands[0];
      const c = p.catalog!;
      const choice: Choice = { ...ch, ...(c.uang ? { uang: ch.uang || { sumber: 'pelanggan' } } : {}), ...(c.sewa ? { sewa: sewaKe(ch.sewa?.hari || 1, ch.sewa?.kampus, tujuan(), p) } : {}) };
      lines.push(catalogItem(p, choice, pending!.qty, { pembeda: isPembeda(c, cat.products) }));
      pending = null;
      bot(`Ditambahkan: <b>${esc(p.name)}</b>. Ada lagi? Ketik buket berikutnya, atau isi nama lalu tekan <b>Kirim pesanan via WhatsApp</b>.`);
    });
  }
  root.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => b.addEventListener('click', () => { lines.splice(Number(b.dataset.del), 1); render(); }));
  $<HTMLInputElement>('[data-name]')?.addEventListener('change', (e) => { custName = (e.target as HTMLInputElement).value.trim(); render(); });
  $<HTMLInputElement>('[data-when]')?.addEventListener('change', (e) => { when = (e.target as HTMLInputElement).value.trim(); render(); });
  $<HTMLSelectElement>('[data-outlet]')?.addEventListener('change', (e) => { outletId = (e.target as HTMLSelectElement).value; render(); });
  $<HTMLSelectElement>('[data-how]')?.addEventListener('change', (e) => { how = (e.target as HTMLSelectElement).value as 'ambil' | 'antar'; render(); });
  $<HTMLInputElement>('input[name=q]')?.focus({ preventScroll: true });
}

load().catch((e) => { root.innerHTML = `<p class="err">${esc((e as Error).message)}. Silakan hubungi toko lewat WhatsApp.</p>`; });
