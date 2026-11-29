// v1.13: galat JavaScript di aplikasi (window.onerror, promise tanpa penanganan, galat render React) dikirim ke
// log server (POST /api/client-log) agar owner bisa melacak galat di semua perangkat dari Pengaturan › Log server.
// Pesan sama dalam 60 detik dikirim sekali; gagal kirim (offline) diabaikan, galat tidak pernah memicu galat baru.
import { api, getSession } from './session';

const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
const recent = new Map<string, number>();

export function errorKey(message: string, stack = '') {
  return `${message}|${stack.split('\n').slice(0, 2).join('|')}`.slice(0, 300);
}

/** true bila pesan yang sama sudah dikirim dalam `windowMs` terakhir (dan mencatat waktu kirim bila belum). */
export function seenRecently(key: string, now = Date.now(), windowMs = 60_000) {
  const t = recent.get(key);
  if (t && now - t < windowMs) return true;
  recent.set(key, now);
  if (recent.size > 50) recent.delete(recent.keys().next().value!);
  return false;
}

export function reportError(err: unknown, extra = '') {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));
    const message = `${extra ? `${extra}: ` : ''}${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`.slice(0, 500);
    const stack = String(e.stack || '').slice(0, 2000);
    // galat jaringan biasa (offline, server mati) bukan galat aplikasi
    if (/Failed to fetch|NetworkError|Load failed|AbortError|aborted/i.test(message)) return;
    if (!getSession().token || seenRecently(errorKey(message, stack))) return;
    api('/api/client-log', {
      body: { message, stack, version: VERSION, page: location.hash || location.pathname, ua: navigator.userAgent },
      timeout: 8000,
    }).catch(() => {});
  } catch { /* jangan pernah melempar dari pelapor galat */ }
}

let installed = false;
export function installErrorReporter() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => {
    // galat memuat gambar/skrip tidak membawa ev.error
    if (ev.error || ev.message) reportError(ev.error || ev.message, ev.filename ? `${ev.filename.split('/').pop()}:${ev.lineno}` : '');
  });
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'Promise'));
}
