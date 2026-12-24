import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) }, // v1.13: versi aplikasi ikut di laporan galat ke log server
  // v1.12: dua halaman: aplikasi kasir (index.html) dan halaman pemesanan pelanggan yang ringan (pesan.html → /pesan)
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: 'index.html', pesan: 'pesan.html' } } },
  server: { proxy: { '/api': 'http://localhost:8080' }, fs: { allow: ['..'] } }, // tools/ekspor-kasirpintar.js dibaca layar impor
});
