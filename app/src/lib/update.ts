// v1.18: pemberitahuan pembaruan di dalam aplikasi.
// APK: server memberi versi + tautan APK terbaru (GitHub Releases); satu ketukan mengunduh lalu membuka layar Pasang Android.
// Web: versi server lebih baru dari aplikasi yang sedang terbuka → tawarkan muat ulang.

/** Bandingkan versi "a.b.c": > 0 bila a lebih baru dari b. Versi tidak sah dianggap 0.0.0. */
export function cmpVersion(a: string, b: string): number {
  const p = (v: string) => (/^\d+\.\d+\.\d+$/.test(String(v || '').replace(/^v/, '')) ? String(v).replace(/^v/, '').split('.').map(Number) : [0, 0, 0]);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export interface UpdateInfo { server: string; version: string; apkUrl: string; size: number; publishedAt?: string | null }
export type UpdateOffer = { kind: 'apk'; version: string; apkUrl: string; size: number } | { kind: 'web'; version: string } | null;

/** Keputusan murni: tawaran apa yang ditampilkan untuk versi aplikasi `current`. */
export function decideOffer(info: UpdateInfo | null, current: string, native: boolean): UpdateOffer {
  if (!info) return null;
  if (native) return cmpVersion(info.version, current) > 0 && /^https:\/\/github\.com\//.test(info.apkUrl) ? { kind: 'apk', version: info.version, apkUrl: info.apkUrl, size: info.size } : null;
  return cmpVersion(info.server, current) > 0 ? { kind: 'web', version: info.server } : null;
}

/** "Nanti" menunda tawaran versi yang sama selama 24 jam (per perangkat). */
export const SNOOZE_MS = 24 * 3600e3;
export function snoozed(version: string, now = Date.now()): boolean {
  try {
    const raw = localStorage.getItem('kb_update_snooze');
    if (!raw) return false;
    const s = JSON.parse(raw) as { v: string; until: number };
    return s.v === version && now < s.until;
  } catch { return false; }
}
export function snooze(version: string, now = Date.now()) {
  try { localStorage.setItem('kb_update_snooze', JSON.stringify({ v: version, until: now + SNOOZE_MS })); } catch { /* abaikan */ }
}
