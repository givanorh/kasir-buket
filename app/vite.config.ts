import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // v1.12: dua halaman: aplikasi kasir (index.html) dan halaman pemesanan pelanggan yang ringan (pesan.html → /pesan)
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: 'index.html', pesan: 'pesan.html' } } },
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
