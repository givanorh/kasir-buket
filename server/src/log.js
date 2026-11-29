// Log berkas harian server: DATA_DIR/logs/server-YYYY-MM-DD.log (tanggal & jam WIB), disimpan 30 hari.
// Satu kejadian = satu baris: "<waktu WIB> <LEVEL> [<bagian>] <pesan> | <rincian>" agar mudah disaring & dibaca di Notepad.
// Folder data/ ada di .gitignore, jadi log tidak pernah ikut ke GitHub.
import fs from 'node:fs';
import path from 'node:path';

const WIB_MS = 7 * 3600 * 1000;
export const wibStamp = (d = new Date()) => new Date(d.getTime() + WIB_MS).toISOString().replace('Z', '+07:00');
export const wibDate = (d = new Date()) => wibStamp(d).slice(0, 10);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_FIELD = 4000;

/** Satu baris: baris baru diganti " ↵ ", panjang dibatasi. */
export const oneLine = (v) => String(v ?? '').replace(/\r?\n\s*/g, ' ↵ ').slice(0, MAX_FIELD);

export function createLogger(dataDir, { keepDays = 30, echo = false, now = () => new Date() } = {}) {
  const dir = path.join(dataDir, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  let prunedFor = '';
  const fileOf = (date) => path.join(dir, `server-${date}.log`);

  function prune(today) {
    const limit = new Date(Date.parse(`${today}T00:00:00Z`) - keepDays * 86400000).toISOString().slice(0, 10);
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(/^server-(\d{4}-\d{2}-\d{2})\.log$/);
      if (m && m[1] < limit) { try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* abaikan */ } }
    }
  }

  function write(level, tag, msg, detail) {
    const t = now();
    const day = wibDate(t);
    if (day !== prunedFor) { prunedFor = day; try { prune(day); } catch { /* abaikan */ } }
    const line = `${wibStamp(t)} ${level.padEnd(5)} [${tag}] ${oneLine(msg)}${detail ? ` | ${oneLine(detail)}` : ''}`;
    try { fs.appendFileSync(fileOf(day), line + '\n'); } catch { /* disk penuh / izin: jangan hentikan server */ }
    if (echo) (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)(line);
    return line;
  }

  return {
    dir,
    info: (tag, msg, detail) => write('INFO', tag, msg, detail),
    warn: (tag, msg, detail) => write('WARN', tag, msg, detail),
    error: (tag, msg, detail) => write('ERROR', tag, msg, detail),
    /** Daftar berkas log terbaru dulu: [{ date, size, errors, warns }] */
    files() {
      return fs.readdirSync(dir).map((f) => f.match(/^server-(\d{4}-\d{2}-\d{2})\.log$/)?.[1]).filter(Boolean).sort().reverse().map((date) => {
        const text = fs.readFileSync(fileOf(date), 'utf8');
        return { date, size: Buffer.byteLength(text), errors: (text.match(/^\S+ ERROR /gm) || []).length, warns: (text.match(/^\S+ WARN  /gm) || []).length };
      });
    },
    /** Baris log satu tanggal (terbaru di akhir), bisa disaring level; maks. `limit` baris terakhir. */
    read(date, { level = '', limit = 500 } = {}) {
      if (!DATE_RE.test(String(date))) throw Object.assign(new Error('Tanggal log tidak valid'), { status: 400 });
      const f = fileOf(date);
      if (!fs.existsSync(f)) return [];
      let lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
      if (level) lines = lines.filter((l) => l.split(' ')[1] === level);
      return lines.slice(-Math.max(1, Math.min(5000, Number(limit) || 500)));
    },
  };
}
