# Panduan Instalasi dan Pemakaian Kasir Buket

Singkatan: VPS (Virtual Private Server), APK (Android Package), HTTPS (HTTP Secure), DNS (Domain Name System), IP (Internet Protocol), LAN (Local Area Network), SSH (Secure Shell), PWA (Progressive Web App), DP (Down Payment).

## 1. Urutan Kerja yang Disarankan
1. Uji di komputer sendiri (bagian 2), 15 menit.
2. Pasang server di VPS dengan domain dan HTTPS (bagian 3).
3. Bangun APK lewat GitHub Actions (bagian 4) dan pasang di HP kasir dan HP/tablet ruang perangkai.
4. Atur printer (bagian 5).
5. Pindahkan data dari Kasir Pintar (bagian 6).
6. Jalankan paralel dengan Kasir Pintar 3–7 hari, cocokkan laporan harian, lalu beralih penuh.

## 2. Uji Coba di Komputer (Windows)
1. Pasang Node.js 22 LTS atau lebih baru dari nodejs.org.
2. Ekstrak `kasir-buket.zip`, buka folder `deploy`, klik dua kali `jalankan-lokal-windows.bat`.
3. Buka `http://localhost:8080`. Isi data toko dan akun owner.
4. Dari HP yang terhubung WiFi sama: buka `http://IP-KOMPUTER:8080` (lihat IP dengan perintah `ipconfig`). Bila tidak terbuka, izinkan Node.js di Windows Firewall.

Data tersimpan di folder `data/` (berkas `kasir.db` dan `backups/`).

## 3. Server di VPS (Ubuntu 22.04/24.04)

### 3.1. Kebutuhan
1 vCPU, RAM 512 MB–1 GB sudah cukup. Domain/subdomain, misalnya `kasir.domainanda.com`, dengan rekaman DNS A mengarah ke IP VPS. VPS yang sama bisa dipakai bersama website lain; Caddy melayani banyak domain.

### 3.2. Pasang Node.js dan Caddy
```bash
# Node.js 22 (NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs unzip
node -v   # harus v22.13 atau lebih baru

# Caddy (HTTPS otomatis), sesuai dokumentasi resmi caddyserver.com
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```
Perintah pemasangan dari pihak ketiga dapat berubah. Bila salah satu gagal, ikuti petunjuk terbaru di nodejs.org dan caddyserver.com.

### 3.3. Pasang aplikasi
```bash
sudo useradd --system --home /opt/kasir-buket --shell /usr/sbin/nologin kasir
sudo mkdir -p /opt/kasir-buket && cd /opt/kasir-buket
# unggah kasir-buket.zip ke VPS (mis. lewat scp atau panel penyedia), lalu:
sudo unzip -o ~/kasir-buket.zip -d /opt/kasir-buket
sudo mkdir -p /opt/kasir-buket/data && sudo chown -R kasir:kasir /opt/kasir-buket
sudo cp deploy/kasir-buket.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now kasir-buket
sudo systemctl status kasir-buket   # harus "active (running)"
```
Folder `app/dist` di dalam zip sudah berisi aplikasi web jadi, jadi VPS tidak perlu `npm install`. Server tidak memakai paket npm sama sekali.

### 3.4. HTTPS
```bash
sudo cp /opt/kasir-buket/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile        # ganti kasir.domainanda.com
sudo systemctl reload caddy
```
Buka `https://kasir.domainanda.com`, lakukan penyiapan toko (sekali saja).

### 3.5. Pembaruan dan cadangan
1. Pembaruan: unggah zip baru, ekstrak ke `/opt/kasir-buket` (folder `data/` tidak tersentuh), lalu `sudo systemctl restart kasir-buket`.
2. Cadangan otomatis harian ada di `/opt/kasir-buket/data/backups/` (14 terakhir). Salin berkala ke luar VPS, misalnya Google Drive, karena kerusakan VPS juga menghapus cadangan di dalamnya.
3. Pemulihan: hentikan layanan, salin satu berkas cadangan menjadi `data/kasir.db`, hapus `kasir.db-wal` dan `kasir.db-shm` bila ada, jalankan lagi.

## 4. APK Android

### 4.1. Lewat GitHub Actions (tanpa memasang apa pun di PC)
1. Buat akun GitHub, lalu repositori **private** baru, misalnya `kasir-buket`.
2. Kirim kode ke repositori itu. Upload lewat web GitHub dibatasi 100 berkas per unggahan, jadi pakai git (atau GitHub Desktop) dari berkas `kasir-buket.bundle`:
   ```bash
   git clone kasir-buket.bundle kasir-buket
   cd kasir-buket
   git remote set-url origin https://github.com/<akun-anda>/kasir-buket.git
   git push -u origin main
   ```
3. Buka tab **Actions**. Workflow “Build APK Android” berjalan otomatis (sekitar 5–8 menit). Bila tidak, pilih workflow itu › Run workflow.
4. Setelah selesai (centang hijau), APK terbit otomatis di halaman **Releases** repositori (`Kasir Buket v<versi>` › Assets › `kasir-buket-v<versi>.apk`). Salinannya juga ada di run tersebut › Artifacts › `kasir-buket-apk`.
5. Buka halaman Releases dari HP, unduh APK, buka, izinkan “Instal aplikasi tidak dikenal”.
6. Alamat server sudah terisi otomatis (lihat 4.4), lalu login.

APK ditandatangani kunci tetap (`app/android/app/debug.keystore`), sehingga APK versi berikutnya bisa dipasang menimpa versi lama tanpa uninstall. Kode versi Android = nomor run (naik tiap build); nama versi = `version` di `app/package.json`. Push dengan versi yang sama mengganti berkas APK di rilis yang sama; versi baru membuat rilis baru.

### 4.4. Alamat server bawaan APK (ngrok sementara, lalu VPS)
1. Saat build, workflow menanam alamat server ke APK: variabel repositori `KB_SERVER_URL` (GitHub › Settings › Secrets and variables › Actions › Variables). Bila variabel itu kosong, dipakai tunnel ngrok toko `https://daydream-vowel-snaking.ngrok-free.dev`.
2. Selama memakai ngrok: komputer server dan jendela ngrok (`ngrok http http://localhost:8080 --url https://daydream-vowel-snaking.ngrok-free.dev`) harus menyala. Bila mati, aplikasi tetap bisa transaksi offline dan mengirim data begitu tunnel hidup lagi.
3. Saat pindah ke VPS: isi `KB_SERVER_URL` dengan alamat VPS (mis. `https://kasir.domainanda.com`), jalankan ulang workflow (Actions › Build APK Android › Run workflow), lalu pasang APK baru menimpa yang lama. Perangkat yang masih memakai alamat bawaan lama otomatis pindah ke alamat baru; alamat yang diketik manual di layar masuk tidak diubah.
4. Alamat tetap bisa diganti manual di layar masuk (kolom **Alamat server**) tanpa build ulang.
5. Kuota ngrok gratis 20.000 permintaan/bulan. Lewat ngrok, saluran SSE dibuka dengan `fetch` + header `ngrok-skip-browser-warning` (EventSource tidak bisa mengirim header dan akan dibelokkan ke halaman peringatan ngrok), sehingga polling cadangan cukup 5 menit sekali: ± 12 permintaan/jam per perangkat saat diam, ditambah permintaan saat ada transaksi.

### 4.2. Lewat Android Studio di PC
```bash
cd app
npm install
npm run android:sync
npx cap open android      # Android Studio terbuka › Build › Build APK(s)
```

### 4.3. Versi web
Buka alamat server di Chrome komputer/tablet. Menu Chrome › “Instal aplikasi” untuk memasangnya seperti aplikasi (PWA).

## 5. Printer

### 5.1. Dua cetakan per transaksi
| Cetakan | Target | Isi |
|---|---|---|
| Struk pelanggan | Printer kasir | rincian harga, pembayaran, DP/sisa, jadwal ambil |
| Tiket produksi | Printer ruang perangkai | nomor besar, jadwal besar, item, catatan rangkaian, kartu ucapan, tanpa harga |

### 5.2. Pilihan susunan
| Susunan | Printer kasir | Printer ruang perangkai | Butuh internet untuk tiket |
|---|---|---|---|
| A (disarankan) | Bluetooth 58 mm, dicetak HP kasir | WiFi/LAN 80 mm, dicetak HP kasir lewat IP | Tidak (cukup WiFi toko) |
| B | Bluetooth, dicetak HP kasir | Bluetooth, dicetak HP/tablet ruang perangkai sebagai stasiun | Ya |
| C (komputer kasir) | Dialog cetak sistem (printer USB terpasang driver) | relay ke stasiun ruang perangkai | Ya |

### 5.3. Langkah atur
1. **Bluetooth** (hanya di aplikasi Android, tidak bisa lewat browser): Pengaturan › Printer › Printer kasir › **Pasangkan printer baru** (PIN umumnya 0000 atau 1234), lalu kembali ke aplikasi. Bila hanya ada satu printer, namanya langsung terpilih. Tekan **Tes cetak**; bila gagal, alasannya tampil di bawah tombol dan tercatat di Pengaturan › Log server. Izinkan “Perangkat sekitar” bila diminta. Satu printer hanya bisa tersambung ke satu HP atau tablet pada satu waktu.
2. **WiFi/LAN**: sambungkan printer ke WiFi toko, beri IP tetap (lewat menu printer atau reservasi DHCP di router). Cek IP di cetakan self-test printer. Di aplikasi: pilih “WiFi/LAN IP”, isi IP, port 9100, Tes cetak.
3. **Stasiun cetak (susunan B/C)**: di HP kasir, printer ruang perangkai diatur “Dicetak perangkat lain”. Di HP/tablet ruang perangkai: login akun perangkai › Pengaturan › Printer › printer ruang perangkai = Bluetooth/LAN › centang “Stasiun cetak”. Biarkan aplikasi terbuka di menu Produksi.
4. Lebar kertas 58 mm = 32 karakter per baris, 80 mm = 48 karakter.

Tiket yang gagal tercetak tampil di menu Produksi dengan tombol “Ulangi gagal”. Struk/tiket bisa dicetak ulang dari detail pesanan.

## 6. Pindah dari Kasir Pintar
1. Di Chrome komputer, login back office Kasir Pintar, buka halaman mana pun di `kasirpintar.co.id/account/...`.
2. Tekan F12 › Console › tempel isi `tools/ekspor-kasirpintar.js` › Enter. Isi tanggal awal (misalnya 2025-04-01). Proses mengambil per 30 hari dengan jeda, jadi 1,5 tahun data butuh beberapa menit.
3. Berkas `kasirpintar-ekspor.json` terunduh.
4. Di Kasir Buket (akun owner): Pengaturan › Impor Kasir Pintar › pilih berkas › periksa ringkasan › Impor sekarang.
5. Cocokkan: Laporan › Pilih tanggal yang sama di kedua aplikasi; penjualan bersih dan jumlah transaksi harus sama.

Catatan: Chrome mungkin meminta Anda mengetik “allow pasting” sebelum bisa menempel kode di Console. Itu pengaman bawaan Chrome; jalankan hanya skrip yang Anda kenal.

## 7. Pemakaian Harian
1. **Buka shift** (menu Shift, atau langsung di halaman Kasir): kas awal laci kasir terisi otomatis Rp 1.000.000 (modal kembalian, bisa diubah). Akun Admin dan Perangkai tidak bisa memakai Kasir sebelum shift dibuka; owner tetap bisa.
2. **Transaksi**: pilih produk › Bayar › isi pelanggan, pengambilan, perangkai, kartu ucapan, catatan › pilih Lunas/DP › Simpan. Pesanan ambil nanti/diantar mencetak struk + tiket produksi; pengambilan **Ready** (buket jadi, langsung dibawa) hanya mencetak struk.
3. **Ruang perangkai** (akun perangkai): menu Produksi, ketuk “Mulai rangkai” › “Selesai dirangkai” pada pesanan yang ditunjuk ke Anda. Pesanan perangkai lain tampil dengan tombol abu-abu. Status langsung terlihat di kasir.
4. **Pengambilan & pelunasan DP** (akun kasir/Admin): Produksi › kolom Siap diambil/antar. Pesanan yang masih DP menampilkan **Bayar pelunasan** › pilih metode › Bayar; struk pelunasan tercetak otomatis dan pesanan langsung **Selesai**. Pesanan yang lunas sejak awal: tekan **Sudah diambil** saat buketnya diambil.
5. **Kas keluar** (uang sampah, sumbangan, pembelian darurat): menu Shift › Laci meja kamar (kas kecil). Uang di laci kasir tidak dipakai untuk biaya, hanya untuk kembalian pelanggan.
6. **Tutup shift**: hitung uang di laci kasir, isi kas aktual, tekan Tutup shift, periksa ringkasan selisih, lalu **Ya, tutup shift**.
7. **Hari ramai** (Valentine, wisuda): isi kapasitas harian di Pengaturan › Toko. Kasir melihat peringatan saat tanggal pesanan sudah penuh; Laporan menampilkan jadwal 14 hari.

Sinkron berjalan sendiri. Lencana di kanan atas: hijau “Tersinkron”, kuning “Menyinkron · n” (n perubahan sedang dikirim), merah “Offline · n menunggu” (tersimpan aman di perangkat, terkirim otomatis saat internet kembali).

## 8. Ongkir, Perangkai, Poin, Ulasan, dan Survei
1. **Lokasi toko** (sekali per cabang, owner): Pengaturan › Toko & cabang › tempel link Google Maps toko atau koordinat › Simpan.
2. **Kunci OpenRouteService** (sekali, owner): daftar gratis di account.heigit.org › buat API key › tempel di Pengaturan › Promo, poin & ongkir › Rute jalan kendaraan › Simpan kunci › Uji rute. Kuota gratis 2.000 rute per hari dan 40 per menit. Kunci hanya tersimpan di server.
3. **Ongkir otomatis**: di Pembayaran pilih *Diantar*, tempel link Google Maps, Plus Code (mis. `VP3+PR Stabat`), atau koordinat dari pelanggan › **Hitung**.
   - Jarak = rute jalan kendaraan (profil mobil) dari OpenRouteService. Bila kunci belum ada atau kuota habis, server memakai OSRM sebagai cadangan.
   - Bila keduanya gagal, aplikasi meminta kasir mengisi km manual (lihat jarak rute di Google Maps). Tidak ada lagi perkiraan garis lurus.
   - Rumus: ongkir = maks(Rp 15.000, km × Rp 3.000), km dibulatkan ke atas 0,1 km, rupiah dibulatkan ke atas Rp 1.000. Contoh 7,38 km → 7,4 km × 3.000 = 22.200 → Rp 23.000.
4. **Email tugas perangkai** (owner, Pengaturan › Staff): isi email tiap perangkai lewat tombol **Data**. Alamat itu satu-satunya yang dipakai, untuk tugas rangkai dan reset sandi (v1.29).
   - Saat perangkai ditunjuk (di kasir atau di detail pesanan), server mengirim email berisi Tugas kalender ±15 detik kemudian. Acara muncul di Google Calendar perangkai, berakhir pada jadwal ambil/antar dan dimulai sesuai "durasi rangkai" (bawaan 60 menit).
   - Jadwal, item, catatan, atau kartu ucapan berubah: Tugas diperbarui. Perangkai diganti: Tugas lama dibatalkan dan perangkai baru menerima Tugas. Pesanan dibatalkan: Tugas dibatalkan dan acara hilang dari kalendernya.
   - Syarat: Akun GMAIL Toko sudah diatur (Pengaturan › Reset Password). Sekali per perangkai: simpan alamat Gmail toko di Kontak Google perangkai, atau di Google Calendar › Setelan › Setelan acara › "Tambahkan undangan ke kalender saya" pilih "Dari semua orang". Pastikan dengan tombol **Uji** lalu **Batalkan uji**.
   - Riwayat pengiriman (terkirim, menunggu, gagal) tampil di tab yang sama. Gagal kirim dicoba ulang otomatis sampai 8 kali dengan jeda 30 detik s.d. 1 jam.
5. **Poin loyalitas**: bawaan 1 poin per Rp 10.000 (tanpa ongkir), 1 poin = Rp 100, minimal tukar 50 poin; tingkat Silver ≥ Rp 1 jt dan Gold ≥ Rp 3 jt belanja 12 bulan. Poin muncul di kasir saat nomor HP pelanggan dikenali, dan profil lengkap ada di menu Pelanggan.
6. **Pop-up ulasan & survei**: muncul di kasir setiap N transaksi per perangkat (bawaan 5). Berisi QR ulasan Google Maps, kolom diskon ulasan beserta sisa budget bulan ini (lihat 8b.4), dan 1–2 pertanyaan yang diacak dari bank pertanyaan.
7. **Bank survei** (owner, Pengaturan › Survei): 20 pertanyaan bawaan (sumber info, acara, penerima, budget, frekuensi, alasan memilih, minat produk, kanal pesan, pesaing, waktu pesan, waktu tunggu, antar, media sosial, cara bayar, kepuasan, rekomendasi, domisili, usia, produk tambahan, promo). Bisa diubah, ditambah, dihapus, atau dinonaktifkan. Jumlah jawaban per pertanyaan tampil di tab itu; rinciannya di Laporan › Analisis penjualan.
8. **Admin & cabang**: buat akun Admin (Tiara, Ririn di Toko Utama; Putri di Cabang 1) di Pengaturan › Pengguna dan pilih cabangnya. Perangkat otomatis mengikuti cabang akun yang masuk. Tambah cabang di Pengaturan › Toko & cabang.
9. **Ganti akun / keluar**: ketuk nama di kanan atas.
10. **Kode perangkat** (awalan nomor struk): huruf jenis + huruf fungsi.

    | Kode | Arti | Contoh nomor struk |
    |---|---|---|
    | KK | Komputer Kasir | 261115-KK001 |
    | HK | HP Kasir | 261115-HK001 |
    | TK | Tablet Kasir | 261115-TK001 |
    | KR / HR / TR | Komputer / HP / Tablet Ruang Rangkai | 261115-HR001 |
    | KO / HO / TO | Komputer / HP / Tablet Owner | 261115-HO001 |

    Sejak v1.8 kode diberikan otomatis saat perangkat pertama kali masuk (lihat bagian 8e) dan hanya owner yang mengubahnya di Pengaturan › Perangkat › Perangkat terdaftar. Perangkat sejenis kedua menjadi KK2, ketiga KK3. Kode yang pernah dipakai tidak diberikan ke perangkat lain, sehingga nomor struk tidak pernah kembar. Nomor struk lama (mis. 261115-A001) tidak berubah.
11. **HPP hasil impor**: bila menu Produk menampilkan peringatan "HPP lebih besar dari harga jual", tekan **Perbaiki HPP**. Impor versi lama membaca nilai modal total Kasir Pintar (HPP × stok); perbaikan membagi nilai itu dengan stok awal impor. Contoh: Rp 149.998.950.000 ÷ 999.993 = Rp 150.000.

## 8a. Fitur Versi 1.4
1. **Tombol − / + di kartu produk**: setelah produk diketuk, muncul pengatur jumlah di atas fotonya. − mengurangi 1 (bila 0, keluar dari keranjang), + menambah 1, tanpa membuka keranjang.
2. **Member & poin**: hanya member yang mendapat dan menukar poin. Nomor member = nomor HP pelanggan (08…, otomatis dinormalisasi dari +62/62). Daftar lewat centang **Daftarkan member** di Pembayaran, tombol **Daftarkan member** di profil Pelanggan, atau kotak Member di formulir pelanggan. Saldo poin lama dari transaksi sebelum v1.4 aktif setelah pelanggan terdaftar. Struk member memuat baris `MEMBER : 08…` dan saldo poin.
3. **Pembatalan pesanan lunas**: Admin tidak bisa membatalkan pesanan yang sudah lunas. Admin menekan **Ajukan pembatalan ke owner** dan wajib mengisi alasan. Owner menerima email (bila email owner & pengirim sudah diatur) dan melihat daftar **Menunggu persetujuan pembatalan** di menu Pesanan dan Produksi (angka merah di menu Pesanan). **Setujui & batalkan** membatalkan pesanan, pembayaran, dan mengembalikan stok; **Tolak** mencatat alasan penolakan. Aturan ini juga dijaga server, jadi tidak bisa dilewati dari perangkat mana pun. Pesanan DP/belum bayar tetap bisa dibatalkan Admin dengan alasan.
4. **Peringatan H-1**: pesanan ambil/antar untuk besok yang masih Antri/Dirangkai tampil sebagai pita kuning di atas setiap halaman (kecuali Pengaturan), beserta pesanan hari ini yang belum selesai. Kartu di papan Produksi diberi tanda "H-1". Tombol **Lihat** membuka Produksi › Besok.
5. **Kalender** (owner): 32 event 2026 terisi otomatis (libur nasional & cuti bersama sesuai SKB 3 Menteri, puncak penjualan termasuk wisuda, lonjakan dari data toko), lengkap dengan catatan omzet. Setiap event menampilkan omzet hari itu (atau tahun lalu bila belum terjadi) dan rasio terhadap median ±14 hari. Peta panas 12 bulan menandai hari ramai; daftar **Lonjakan omzet tanpa event** membantu menemukan momen baru. Event bisa ditambah, diubah, dihapus, dan **Salin ke 2027** untuk event bertanggal tetap.
6. **Belanja bahan** (owner, sejak v1.6 di Laporan › Perhitungan HPP › Belanja bahan): catat manual (tanggal, bahan, kategori, jumlah, satuan, harga satuan, pemasok) atau **Unggah CSV/Excel** (.xlsx atau .csv; Google Sheets › File › Download). Baris pertama berisi judul kolom; wajib kolom Bahan dan Harga satuan atau Total. Tanggal boleh `2026-11-16`, `16/11/2026`, atau tanggal Excel. Unggah ulang berkas yang sama tidak menggandakan data. Tombol **Template** mengunduh contoh berkas.
7. **Dasar HPP laba rugi** (Laporan atau Belanja bahan): *Gabungan* = Σ modal produk terjual + Σ belanja bahan periode (bawaan); *Belanja bahan* = metode periodik (cocok bila HPP produk belum diisi); *Modal produk* = hanya HPP produk (pilih bila HPP produk sudah dihitung dari bahan yang sama, agar tidak terhitung dua kali). Asumsi metode periodik: bahan yang dibeli habis dipakai pada periode yang sama.

## 8b. Fitur Versi 1.5
1. **Pembayaran dimulai dari Nomor HP**: kolom pertama di jendela Pembayaran adalah **Nomor HP** dan langsung aktif. Nomor yang sudah tersimpan mengisi otomatis nama, alamat, dan saldo poin (tanda centang hijau). Nomor boleh dikosongkan atau belum tersimpan: transaksi tetap jalan sebagai pelanggan bukan member, tanpa poin. Centang **Daftarkan member** bila pelanggan setuju.
2. **Wajib buka shift**: Admin dan Perangkai melihat kartu "Buka shift untuk mulai berjualan" di halaman Kasir sampai shift dibuka (isi kas awal). Owner tetap bisa berjualan tanpa shift dan hanya melihat catatan kuning.
3. **Jadikan event rutin** (Kalender, owner): event berjenis *lonjakan data* dan daftar lonjakan omzet punya tombol **Jadikan event rutin**. Nama diusulkan dari tanggal (mis. lonjakan 31 Jul–2 Agu menjadi "National Girlfriend Day (1 Agu)", lonjakan 1–3 Okt menjadi "National Boyfriend Day (3 Okt)"). Event rutin bertanda **Rutin** dan otomatis muncul tiap tahun pada tanggal yang sama (29 Feb menjadi 28 Feb pada tahun bukan kabisat).
4. **Diskon ulasan Google Maps** (owner, Pengaturan › Promo, poin & ongkir):
   - **Budget per bulan** (bawaan Rp 250.000; Rp 0 = tanpa batas). Pemakaian dihitung dari transaksi tidak void pada bulan kalender berjalan di semua perangkat yang sudah tersinkron.
   - **Belanja minimal** (bawaan Rp 50.000): subtotal setelah potongan item. Di bawah nilai ini diskon ulasan tidak ditawarkan.
   - **Kolom diskon**: bawaan Ulasan bintang Rp 5.000, Ulasan + komentar Rp 7.500, Ulasan + foto buket Rp 10.000. **Tambah kolom diskon** untuk kolom baru; tiap kolom bisa nominal (Rp) atau persen dengan batas maksimal, diaktifkan/nonaktifkan, diganti nama, atau dihapus. Persen dibulatkan ke bawah kelipatan Rp 100. Contoh 5% maks Rp 15.000 pada belanja Rp 142.000: 142.000 × 5% = 7.100.
   - **Pop-up kasir** menampilkan sisa budget bulan ini. Kolom yang nominalnya melebihi sisa budget atau belanja di bawah minimal dinonaktifkan beserta alasannya. Nama kolom yang dipilih tercatat di transaksi dan tampil di ringkasan pembayaran.
   - **Saran budget** dihitung dari data 12 bulan kalender penuh terakhir (tanpa void dan rekap ≥ Rp 10 jt): transaksi per bulan ÷ frekuensi pop-up × 40% (asumsi pelanggan mau mengulas) × rata-rata diskon kolom aktif, dibulatkan ke atas kelipatan Rp 50.000. Data toko Nov 2025–Okt 2026: 4.571 ÷ 12 = 380,9 transaksi/bulan; ÷ 5 = 76,2 tawaran; × 40% × Rp 7.500 = Rp 228.550 → Rp 250.000. Angka 40% adalah asumsi awal; sesuaikan setelah 1–2 bulan berjalan dengan melihat jumlah transaksi berdiskon ulasan.
   - Batas budget dihitung di perangkat. Dua perangkat yang sedang offline bisa sama-sama memberi diskon sehingga pemakaian sedikit melebihi budget; selisihnya tetap tercatat di laporan.
   - Kebijakan konten Google Maps melarang memberi imbalan (termasuk diskon) sebagai ganti ulasan. Ulasan yang terdeteksi bisa dihapus Google dan profil toko bisa dibatasi. Pertimbangkan menamai kolom sebagai imbalan mengisi survei atau masukan, bukan imbalan ulasan.
5. **Tampilan & animasi**: penanda menu aktif bergeser halus, perpindahan halaman dan tab berarah, kartu produk muncul berurutan saat pertama dimuat, tombol mengecil saat ditekan, jendela muncul dengan efek membesar, dan latar bermotif garis kelopak tipis. Animasi hanya memakai transform dan opacity, 150–600 ms, dan dimatikan bila perangkat mengaktifkan pengaturan kurangi gerak.

## 8c. Fitur Versi 1.6
1. **Laporan › Perhitungan HPP** (owner). Menu Belanja bahan dipindah ke sini. Tiga bagian:
   - **Ringkasan HPP**: HPP penuh per buket = (HPP bahan + tenaga kerja + overhead) ÷ buket terjual, harga rata-rata per buket, margin, dan titik impas. Contoh data toko Okt 2026: bahan Rp 3.915.000 + tenaga kerja Rp 9.425.000 + overhead Rp 0 = Rp 13.340.000 ÷ 404 buket = Rp 33.020 per buket. Bila banyak produk ber-HPP Rp 0 (hasil impor), muncul peringatan karena HPP bahan terlalu rendah.
   - **Belanja bahan**: sama seperti versi 1.4 (catat manual, unggah CSV/Excel).
   - **Gaji & biaya** (semua bisa diubah, tekan **Simpan gaji & biaya**):
     - Gaji pegawai: Iin 1.400.000, Fira 1.500.000, Nazra 1.400.000, Tiara 1.400.000, Mirna 1.000.000, Putri 1.000.000, Ririn 1.000.000; jumlah Rp 8.700.000 per bulan. Kolom bonus tahunan dan tanggal mulai kerja per orang.
     - THR: gaji × pengali (bawaan 1); masa kerja 1–11 bulan proporsional (masa kerja ÷ 12), di bawah 1 bulan Rp 0 (Permenaker 6/2016; dibayar paling lambat H-7 hari raya). Tanpa tanggal mulai kerja dianggap ≥ 12 bulan.
     - Biaya operasional: bonus tambahan, listrik, air, internet & pulsa, servis AC (tiap 3 bulan), servis printer (tiap 6 bulan), servis komputer (per tahun), pembelian lampu (tiap 6 bulan), jajan dadakan, BBM & parkir antar, kebersihan & keamanan, sewa tempat, biaya admin bank/QRIS (% penjualan), perbaikan tak terduga. **Tambah biaya** untuk pos lain. Frekuensi: per bulan, tiap N bulan, per tahun, sekali (tanggal), atau % penjualan.
     - Uang standby di laci: dicatat sebagai modal kerja, tidak mengurangi laba.
2. **Laba rugi** kini memuat − Gaji pegawai, − THR & bonus, − Biaya operasional, dan − Kas keluar berjenis biaya. Alokasi proporsional hari per bulan kalender: satu bulan penuh = nilai bulanan; biaya tahunan (THR, bonus tahunan, sewa) dibagi 12 (akrual). Contoh Okt 2026: gaji Rp 8.700.000 + THR 8.700.000 ÷ 12 = Rp 725.000. Bila biaya yang sama juga dicatat sebagai kas keluar di Shift, nolkan salah satunya. Data gaji hanya dikirim server ke perangkat owner.
3. **Kalender**: kategori **Libur Nasional, Lokal, Puncak Penjualan** (dulu Momen buket), **Lonjakan data, Toko**. Kategori *Musim* dihapus: Ramadan dihapus dari kalender, buket uang menjelang Lebaran dan wisuda menjadi Puncak Penjualan (otomatis saat owner membuka Kalender). Filter kategori menampilkan jumlah event; **Urutkan › Total omzet** memeringkat event (event yang belum terjadi memakai omzet tahun lalu).
4. **Google Calendar owner** (Kalender › tombol Google Calendar): centang aktif, penerima = email akun owner (Pengaturan › Pengguna) + email tambahan (maks. 10), pilih kategori, **Simpan & sinkronkan**. Event masa depan dan event rutin dikirim sebagai acara sepanjang hari (event rutin berulang tiap tahun). Ubah/hapus event di aplikasi, kalender penerima ikut berubah; mematikan sinkron menghapus acara dari kalender penerima. Pengingat H-7 dan H-3 pukul 08.00 WIB dikirim server sebagai email karena Google Calendar tidak memakai alarm dari undangan email. Agar juga muncul notifikasi di HP: Google Calendar › Setelan › pilih kalender › Notifikasi acara sepanjang hari › tambah "1 minggu sebelumnya" dan "3 hari sebelumnya".
5. **Lihat sandi** (Pengaturan › Pengguna › Lihat): menampilkan sandi yang diatur owner (saat membuat pengguna atau lewat tombol Sandi). Disimpan terenkripsi AES-256-GCM dengan kunci server. Sandi yang diganti pengguna sendiri lewat "Lupa kata sandi?" tidak disimpan; sandi lama sebelum v1.6 juga belum tersimpan, jadi atur ulang sekali lewat tombol Sandi.
6. **Reset Password (perbaikan v1.6.1)**: untuk Gmail, Pass Email Toko wajib App Password 16 huruf; spasi dan karakter tak terlihat hasil salin dibuang, sandi Gmail biasa ditolak sebelum disimpan, dan jumlah huruf tampil saat mengetik. **Tes Email** memakai isian yang sedang tampil (belum perlu Simpan). Kolom Kirim ke kosong: dikirim ke email akun owner; bila owner belum punya email, ke Akun GMAIL Toko sendiri. Penolakan Google (535 5.7.8) diterjemahkan menjadi langkah perbaikan.
7. **Perubahan nama**: tab Email menjadi **Reset Password** (Email Reset, Akun GMAIL Toko, Pass Email Toko, Tes Email); "undangan" untuk perangkai menjadi **Tugas**; kolom Nomor HP di Pembayaran tanpa keterangan opsional. Formulir Tambah pengguna tidak lagi diisi otomatis oleh browser dengan username/sandi owner.

## 8d. Fitur Versi 1.7
1. **Menu Riwayat** (dulu Pesanan) dipindah ke bawah Produksi. Riwayat hanya catatan: ketuk transaksi untuk melihat **invoice** (pratinjau struk) dan **status transaksi** (pembayaran, produksi, tanggal siap/diambil, pembatalan). Transaksi DP menampilkan nominal + tanggal DP dan nominal + tanggal pelunasan. Tidak ada form pelunasan, ubah status, atau pembatalan di Riwayat; tersedia Cetak ulang struk. Tautan lama `#/pesanan` otomatis dialihkan ke `#/riwayat`.
2. **Wewenang tombol Produksi** (tombol yang bukan wewenang akun tampil abu-abu):

| Status → tujuan | Perangkai | Kasir/Admin | Owner |
|---|---|---|---|
| Antri → Dirangkai (Mulai rangkai) | ya | abu-abu | ya |
| Dirangkai → Siap (Selesai dirangkai) | ya | abu-abu | ya |
| Siap → Selesai (Sudah diambil) | abu-abu | ya, bila sisa tagihan = 0 | ya, bila sisa tagihan = 0 |
| Siap + masih DP/belum bayar | abu-abu ("Sudah diambil") | **Bayar pelunasan**, lalu otomatis Selesai (v1.28.2) | **Bayar pelunasan**, lalu otomatis Selesai (v1.28.2) |

3. **Jendela pelunasan**: riwayat pembayaran bertanggal, sisa tagihan, metode, nominal (bawaan = seluruh sisa; boleh sebagian), uang diterima dan kembalian untuk tunai. Bila sisa menjadi Rp 0, printer kasir mencetak **STRUK PELUNASAN** berisi DP (metode, nominal, tanggal), pelunasan (metode, nominal, tanggal), dan status LUNAS. Pesanan lama yang sudah diambil tetapi belum lunas tampil di bagian **Sudah diambil, belum lunas** di bawah papan Produksi.
4. **Pembatalan & persetujuan owner** pindah ke detail kartu Produksi (ketuk nomor/isi kartu). Daftar pengajuan pembatalan untuk owner ada di atas papan Produksi; angka pengajuan tampil di menu Produksi.
5. **Galat lewat ngrok/tunnel**: bila agen ngrok di PC toko berhenti, alamat ngrok menjawab dengan halaman galat HTML milik ngrok (ERR_NGROK_3200, endpoint offline), bukan jawaban JSON server Kasir Buket. Versi lama menampilkan setiap jawaban non-JSON sebagai "Galat <status>" (contoh: "Galat 404" saat hitung ongkir di HP), sedangkan PC yang membuka `localhost` tetap normal karena tidak lewat ngrok. Sekarang pesan menyebut penyebabnya, misalnya "Tunnel ngrok sedang mati (ERR_NGROK_3200). Jalankan lagi ngrok di PC toko", dan lencana sinkron berubah menjadi Offline. ERR_NGROK_8012 berarti ngrok hidup tetapi server di PC mati atau port berbeda. Aplikasi juga mengirim header `ngrok-skip-browser-warning` agar halaman peringatan ngrok gratis tidak menghalangi permintaan data.

## 8e. Fitur Versi 1.8
1. **Pengambilan "Ready"**: pilihan *Ditunggu* berganti nama menjadi **Ready** (barang siap, langsung dibawa). Berlaku di Kasir, detail pesanan, Riwayat, kartu Produksi, tiket produksi, dan email tugas perangkai. Struk tetap mencetak `AMBIL : SEKARANG`.
2. **Riwayat**: filter *Jadwal* menjadi **Deadline**; urutan filter: Hari ini, 30 hari, Deadline, Belum lunas.
3. **Layar masuk hanya username dan kata sandi.** Pilihan "Jenis perangkat ini" dan "Dipakai untuk" dihapus. Perangkat dikenali otomatis:
   - Identitas: ID acak yang tersimpan di perangkat sejak pertama kali dibuka (tetap sama selama data browser/aplikasi tidak dihapus).
   - Jenis: layar sentuh dengan sisi pendek < 600 px = HP, layar sentuh ≥ 600 px = Tablet, selain itu Komputer.
   - Fungsi awal: mengikuti peran akun yang pertama masuk (Admin = Kasir, Perangkai = Ruang Rangkai, Owner = Owner).
   - Perangkat yang sudah terdaftar tidak berubah kode saat masuk lagi, siapa pun yang masuk.
4. **Pengaturan › Perangkat › Perangkat terdaftar** (owner): daftar semua perangkat yang pernah masuk, berisi kode, nama, browser dan sistem (mis. "Chrome · Android SM-A546E"), pengguna terakhir, waktu masuk terakhir, dan jumlah login. Owner mengisi **nama** (mis. "Tablet depan") dan memilih **jenis** serta **fungsi**, lalu Simpan. Bila kategori berubah, perangkat itu langsung memakai kode baru tanpa masuk ulang; kode lama tetap dicadangkan dan nomor struk yang sudah terbit tidak berubah. **Lihat riwayat login** menampilkan 30 login terakhir (waktu, pengguna, perangkat). Perangkat berkode versi lama (mis. "B") diberi kode baru setelah owner memilih jenis dan fungsinya.
5. **"Perubahan ditolak server" dihapus dari layar.** Daftar itu berisi perubahan yang tidak diterima server. Sekarang ditangani otomatis: rekaman ber-ID tidak sah dibuang dari perangkat, penolakan lain membuat perangkat menarik ulang versi server. Penyebab baris `products/kp-` (impor Kasir Pintar 15 Nov 2026): baris produk tanpa ID dan tanpa kode barang menghasilkan ID "kp-" (3 karakter, di bawah syarat 4–64 karakter), sehingga ditolak dan tidak pernah sampai ke server. Sejak v1.8 baris seperti itu mendapat ID dari nama + harga + kategori; baris yang benar-benar kosong dilewati dan jumlahnya tampil di ringkasan impor. **Impor ulang berkas Kasir Pintar yang sama** (Pengaturan › Impor Kasir Pintar) untuk memasukkan produk yang dulu tertolak; data lain tidak menjadi ganda.
6. **Sinkron lebih hemat**: server mengirim denyut lewat saluran realtime (SSE) tiap 25 detik. Selama denyut diterima, polling cadangan cukup 5 menit sekali (sebelumnya 30 detik sekali). Hitungan per perangkat untuk 12 jam buka: 12 × 3600 ÷ 30 = 1.440 permintaan menjadi 12 × 60 ÷ 5 = 144 permintaan. Bila saluran realtime terputus, polling kembali 30 detik sekali.
7. **Peran ngrok dan rencana setelah VPS**:
   - ngrok bukan bagian aplikasi. Fungsinya hanya meneruskan alamat publik HTTPS ke server di PC toko, untuk perangkat di luar WiFi toko. Perangkat di WiFi yang sama cukup membuka `http://IP-KOMPUTER:8080` tanpa ngrok.
   - Batas ngrok gratis: 20.000 permintaan HTTP dan 1 GB data keluar per bulan, 1 domain. Dengan polling lama, 20.000 ÷ 1.440 ≈ 13,9 hari-perangkat (3 perangkat ≈ 4,6 hari). Dengan v1.8: 20.000 ÷ 144 ≈ 138 hari-perangkat (3 perangkat × 30 hari = 90 hari-perangkat, kira-kira 65% kuota, belum termasuk transaksi dan buka halaman).
   - Cloudflare Quick Tunnel (alamat `trycloudflare.com`) tidak cocok: tidak mendukung SSE, alamat acak tiap dijalankan, tanpa jaminan layanan.
   - Setelah server pindah ke VPS (bagian 3): ngrok tidak diperlukan lagi. Hapus agen ngrok dari PC, lalu di tiap perangkat buka alamat VPS dan masuk. Header `ngrok-skip-browser-warning` hanya dikirim bila alamat server mengandung "ngrok", jadi otomatis berhenti; pesan galat untuk jawaban non-JSON tetap berguna (mis. saat layanan di VPS sedang dimulai ulang).
8. **Pembaruan sekali klik di PC toko**: klik dua kali `deploy\perbarui.bat`. Urutannya: (1) build aplikasi; (2) hentikan server lama, salin basis data ke `data\backups\sebelum-pembaruan-<waktu>-kasir.db` (5 set terakhir disimpan), jalankan server baru; (3) commit; (4) push ke GitHub. Bila build gagal, server tidak diubah. Hasil tiap langkah tercatat di `deploy\perbarui.log`. Karena repositori bersifat publik, berkas baru yang bukan berkas sumber (basis data, ekspor JSON, Excel/CSV, arsip, kunci) tidak pernah ikut commit otomatis dan hanya disebut di catatan.

## 8f. Fitur Versi 1.9
1. **Konfirmasi tutup shift**: tombol Tutup shift membuka ringkasan (kas seharusnya di laci kasir, kas aktual, selisih). Shift baru ditutup setelah **Ya, tutup shift**; Batal mengembalikan ke halaman Shift. Bila kas aktual belum diisi, muncul peringatan.
2. **Pengingat saat keluar**: bila perangkat masih punya shift terbuka, menu Keluar/Ganti akun menampilkan pengingat dengan tiga pilihan: **Tutup shift dulu** (ke halaman Shift), **Tetap keluar** (shift tetap terbuka, bisa ditutup saat masuk lagi di perangkat ini), atau Batal.
3. **Reset Password mandiri (Admin & Perangkai)**:
   - Owner mengisi data tiap pengguna di Pengaturan › Pengguna › **Data**: email pribadi, No HP, tanggal lahir. No HP disimpan dalam bentuk 08… (+62 812-… menjadi 0812…). Data ini hanya tersimpan di server, tidak dikirim ke perangkat.
   - Pengguna membuka Pengaturan › **Reset Password**, mengisi ketiga data. Bila cocok, server membuat sandi baru 10 karakter (huruf besar, huruf kecil, angka; tanpa 0/O, 1/l/I) dan mengirimnya ke email pribadi. Sandi lama hanya diganti bila email berhasil terkirim. Perangkat yang sedang masuk tidak ikut keluar.
   - 5 kali data salah = dikunci 15 menit. Owner tetap bisa melihat sandi baru lewat tombol Lihat.
   - Syarat: email toko sudah diatur di Pengaturan › Reset Password (akun owner).
4. **Menu akun Perangkai**: Produksi, Riwayat, Pengaturan. Riwayat untuk perangkai tidak memuat nominal uang: daftar menampilkan status produksi dan perangkai; detail menampilkan tiket produksi (tanpa harga) dan waktu dibuat, mulai dirangkai, siap, diambil; tombol cetak ulang mencetak tiket produksi.
5. **Kalender › Urutkan + Arah**: Tanggal (↑ Jan → Des / ↓ Des → Jan) dan Total omzet (↓ Terbesar dulu / ↑ Terkecil dulu). Nomor peringkat omzet tetap (1 = omzet terbesar) walau urutan dibalik.
6. **Dua laci kas**:

| | Laci kasir | Laci meja kamar (kas kecil) |
|---|---|---|
| Jumlah biasa | Rp 1.000.000 (modal kembalian) | Rp 500.000 (jumlah tetap) |
| Isi | Modal + penjualan tunai | Kas kecil |
| Kas keluar/masuk | Tidak bisa | Uang sampah, sumbangan, pembelian darurat; isi ulang dari owner |
| Rekap | Saat tutup shift | Saldo berjalan, tidak ikut shift |

   - Kas laci kasir seharusnya = kas awal + penjualan tunai. Contoh: 1.000.000 + 250.000 = 1.250.000.
   - Saldo kas kecil = saldo awal + Σ kas masuk − Σ kas keluar. Contoh: 500.000 − 20.000 (uang sampah) − 50.000 (sumbangan) = 430.000. Tombol **Isi ulang Rp 70.000 ke Rp 500.000** mencatat kas masuk sebesar kekurangannya (500.000 − 430.000 = 70.000).
   - Kas keluar yang melebihi saldo kas kecil ditolak.
   - Owner bisa **Hitung ulang saldo**: mengisi uang yang benar-benar ada di laci meja kamar. Saldo dihitung dari angka itu mulai saat itu; catatan lama tetap tersimpan.
   - Jumlah tetap kedua laci diatur di Pengaturan › Toko & cabang › Laci kas.
   - Kas keluar berkategori beban tetap masuk laporan laba rugi seperti sebelumnya. Catatan kas keluar/masuk lama (sebelum v1.9) tetap dihitung di rekap shift tempat catatan itu dibuat, jadi riwayat shift lama tidak berubah.

## 8g. Fitur Versi 1.10
1. **Ready tanpa perangkai**: pengambilan Ready (buket jadi, langsung dibawa) tidak menampilkan pilihan perangkai dan catatan perangkai, tidak masuk antrean produksi, dan hanya mencetak struk. Ready lunas langsung berstatus Selesai; Ready yang masih DP/bayar nanti masuk kolom Siap dengan tombol Bayar pelunasan.
2. **Tab Staff** (dulu Pengguna) di Pengaturan:
   - Satu pegawai = satu akun. Peran: **Admin** (kasir) dan/atau **Perangkai**; boleh keduanya. **Owner** tidak bisa digabung.
   - Kartu **Pegawai belum punya akun** mengambil nama dari daftar gaji (Laporan › Perhitungan HPP › Gaji & biaya), dicocokkan dengan nama depan akun yang sudah ada. Peran awal mengikuti daftar gaji (perangkai → Perangkai, admin → Admin) dan bisa diubah sebelum dibuat.
   - **Buat akun untuk N pegawai**: username = nama depan (huruf kecil; kembar diberi angka, mis. iin2), sandi awal 10 karakter dibuat acak oleh server. Buka lewat tombol **Lihat** untuk diberikan ke pegawai; pegawai bisa menggantinya lewat Reset Password atau owner lewat tombol Sandi.
   - Peran tiap akun diubah dengan tombol Admin/Perangkai di barisnya; akun yang sedang masuk ikut berubah saat sinkron, tanpa masuk ulang.
3. **Daftar perangkai** di checkout, detail pesanan, dan filter Produksi = akun aktif berperan Perangkai. Sejak v1.29 tab Perangkai dilebur ke tab Staff dan email tugas = email akun.
4. **Hanya perangkai yang ditunjuk** yang bisa menekan **Mulai rangkai** dan **Selesai dirangkai** (juga status Antri/Dirangkai/Siap di detail). Admin, owner, dan perangkai lain melihat tombol abu-abu. Aturan ini juga diperiksa server, jadi tidak bisa dilewati dari perangkat lain. Siap → Sudah diambil tetap dikonfirmasi Admin/owner setelah lunas.
5. **Belum ditunjuk**: bila kasir/owner memilih "Belum ditunjuk" saat checkout, muncul peringatan di formulir, dan kartu pesanan di kolom Antri diberi label merah **Perangkai belum ditunjuk** dengan tombol **Tunjuk perangkai** (hanya Admin/owner). Perangkai tidak bisa menunjuk dirinya sendiri.
6. Pesanan lama yang perangkainya tercatat sebagai nama (tanpa akun) dicocokkan ke akun lewat nama depan; bila tidak ada akun yang cocok, akun berperan Perangkai mana pun bisa memprosesnya.

## 8h. Versi 1.10.1 (APK di GitHub Releases)
1. APK terbit otomatis di halaman Releases setiap kali kode aplikasi di-push (bagian 4.1).
2. Alamat server bawaan APK = tunnel ngrok toko, bisa diganti lewat variabel `KB_SERVER_URL` saat pindah ke VPS (bagian 4.4).
3. Lewat ngrok, pemberitahuan data baru (SSE) kini tersambung juga dari APK, sehingga perubahan dari perangkat lain muncul dalam hitungan detik tanpa menghabiskan kuota ngrok.
4. Versi web lewat ngrok: berkas manifest dimuat dengan cookie sehingga tidak lagi tercatat galat `ERR_NGROK_6024` di Traffic Inspector ngrok.

## 8i. Fitur Versi 1.11
1. **Edit kartu ucapan & catatan** dari Produksi: tombol **Edit kartu & catatan** di kartu pesanan dan di detail. Bisa dipakai owner, Admin, dan semua perangkai selama pesanan belum Selesai/Batal (setelahnya hanya owner). Kartu diberi tanda "Diubah 14.32 oleh Nazra". Setelah simpan, tekan **Cetak ulang tiket produksi** agar tiket bertanda `*** REVISI ***` tercetak di ruang perangkai. Undangan kalender perangkai ikut diperbarui otomatis.
2. **Satu stasiun cetak untuk semua cabang**:
   - Teknis: printer Bluetooth tidak bisa tersambung ke internet sendiri. HP perangkai menjadi jembatan: kasir (Toko Utama/Cabang 1) → server → HP stasiun (± 1 detik lewat SSE) → printer Bluetooth.
   - Langkah sekali di HP perangkai: pasangkan (pair) printer di Pengaturan Bluetooth Android → aplikasi › Pengaturan › Printer › Printer produksi = Bluetooth, pilih printernya → centang **Stasiun cetak** → **Buka Mode Stasiun**.
   - Di semua perangkat kasir: Printer produksi = **Kirim ke stasiun**.
   - Biarkan Mode Stasiun terbuka dan HP tetap dicas; layar dijaga menyala karena Android menghentikan aplikasi saat layar mati.
   - Tiket memuat nama cabang besar. Gagal cetak dicoba ulang otomatis maks. 3 kali (jeda 30 detik). Kasir melihat indikator "Stasiun cetak aktif · terakhir 14.05" atau peringatan tiket tertunda > 2 menit.
3. **Keranjang samping** di Kasir: panel keranjang muncul otomatis saat produk dipilih (layar lebar: kolom kanan; HP/tablet tegak: laci dari kanan). Klik ulang produk tidak menambah jumlah; jumlah diubah di panel (−/+, ketik angka, × untuk hapus).
4. **Ongkir dari cabang akun**: titik awal = cabang akun yang login (Putri → Cabang 1, Tiara → Toko Utama), tampil di layar Pembayaran. Owner bisa memilih cabang asal. Syarat: Staff › cabang tiap akun benar, dan Toko & cabang › lokasi tiap cabang terisi. Rumus tetap: km ditagih × Rp 3.000, minimal Rp 15.000.
5. **DP wajib** (sejak v1.31 angkanya diatur owner, lihat 8zh): bila ada buket berharga dasar ≥ Rp 300.000, DP minimal = 50% × nilai baris buket tersebut (item lain dan ongkir tidak dihitung). Contoh: buket 350.000 + hand bouquet 50.000 + ongkir 15.000 → DP minimal 175.000. Akun Admin tidak bisa memilih Bayar nanti dan tidak bisa menyimpan bila bayar di bawah minimal; owner hanya diberi peringatan.
6. **Bagikan rincian**: tombol di panel keranjang dan layar Pembayaran membuat gambar PNG (tabel item, diskon, ongkir, total, DP/sisa, pengambilan, kartu ucapan, label BELUM DIBAYAR). Di APK langsung muncul lembar bagikan (WhatsApp); di PC gambar disalin (tempel Ctrl+V di WhatsApp Web/Desktop) dan diunduh.
7. **Nomor WhatsApp cabang** di Toko & cabang (bawaan: Toko Utama 0851-8441-6864, Cabang 0851-6137-0160), tampil di kop gambar rincian.

## 8j. Fitur Versi 1.12 (daftar harga varian)
1. **Impor daftar harga**: Produk › **Impor daftar harga** › pilih file Excel (format sama dengan *Varian_Buket.xlsx*). Pratinjau menampilkan setiap SKU (harga dasar, add-on wajib/opsional, plastik). Pilih **Berlaku mulai**, lalu **Terbitkan**.
   - Produk lama diarsipkan mulai tanggal itu (filter **Arsip** di halaman Produk); transaksi lama tetap memakai nama & harga saat itu.
   - Perubahan harga berikutnya: perbarui Excel, impor lagi dengan tanggal berlaku baru. Harga lama tidak ditimpa (versi `pl<TahunBulan>`).
2. **Kasir**: kartu per grup (mis. *Round Bouquet · Cello*). Klik grup → pilih varian bertingkat di panel kanan (varian › jumlah kuntum/lembar › add-on) → rincian harga → **Tambah**. Bisa juga mengetik di kolom cari, mis. `cello uang 30`.
3. **Aturan harga**:
   - Harga di Kasir = harga dasar (sejak v1.19.3, lihat 8r). Tambahan dipilih terpisah di checkout.
   - Plastik Rp 5.000 hanya ditagih dan ditulis bila harga dasar **> Rp 300.000**; harga dasar ≤ Rp 300.000 plastik gratis dan tidak ditulis di struk. Jilbab: plastik opsional.
   - Money Flower & buket Uang dihitung per **lembar**. Uang disediakan toko: + (lembar × pecahan) + Rp 15.000 per buket. Contoh Uang 30 lembar pecahan 2.000: jasa 115.000 + 60.000 + 15.000 = Rp 190.000.
   - Buket berharga dasar ≥ Rp 300.000 wajib DP 50% (bagian 8i).
4. **Sewa papan akrilik**: harga per 24 jam. Tujuan Almaksum/Akbid/Unipal = tarif kampus + antar-jemput Rp 30.000 (ongkir Rp 0). Tujuan lain = harga dasar + ongkir pulang-pergi (2 × ongkir menurut jarak); ambil sendiri tanpa ongkir (tarif: bagian 8t). Checkout wajib mencatat **jaminan kartu identitas asli** (jenis + atas nama). Pengembalian: Produksi › **Sewa papan akrilik belum kembali** › **Pengembalian**: isi bunga hilang (Rp 10.000/kuntum), tripod hilang (Rp 100.000), papan rusak/hilang beserta bunga (Rp 400.000), keterlambatan dihitung otomatis per 24 jam. Denda dibuat sebagai transaksi tersendiri.
5. **Halaman pelanggan** `alamat-server/pesan`: pelanggan mengetik buket yang diinginkan (mis. "buket uang 20 lembar", "round 20 kuntum pakai edelweiss tile"), memilih bila ada beberapa kemungkinan, melihat total, lalu menekan **Kirim pesanan via WhatsApp** ke cabang pilihan. Tidak ada data yang disimpan di server.
   - Selama memakai ngrok gratis, pelanggan akan melihat halaman peringatan ngrok lebih dulu dan setiap kunjungan memakai ± 5 permintaan dari kuota. Bagikan alamat ini ke pelanggan setelah server pindah ke VPS dan memakai domain sendiri (mis. `pesan.zivdec.com`).

## 8k. Fitur Versi 1.13 (mulai dipakai)
1. **Log server**: setiap kejadian penting ditulis ke `data\logs\server-YYYY-MM-DD.log` di PC server (jam WIB, disimpan 30 hari, tidak ikut ke GitHub).
   - Owner: Pengaturan › **Log server** › pilih tanggal (jumlah error/warn per hari tampil di daftar) › level **Error / Warn / Info / Semua** › **Unduh .log** bila perlu dikirim untuk diperiksa.
   - ERROR = galat server atau galat aplikasi dari perangkat kasir/perangkai (layar galat, tombol tidak bereaksi). WARN = login gagal, perubahan data ditolak server, permintaan lebih dari 5 detik. INFO = server mulai/berhenti, setiap kiriman data (jumlah diterima/ditolak, nomor pesanan), cadangan harian.
   - Bila aplikasi mengalami galat, perangkat menampilkan pesan **Terjadi galat pada aplikasi** dengan tombol **Muat ulang**; data yang belum terkirim tetap tersimpan di perangkat.
   - Jendela server (`jalankan-lokal-windows.bat`) memulai ulang server otomatis 5 detik setelah server berhenti karena galat. Bila port 8080 sudah dipakai, server tidak dimulai (tutup jendela server lama).
2. **Panel kanan Kasir**: keranjang dan pembayaran menjadi satu panel di kanan layar dari atas sampai bawah. Tekan **Bayar** → isian pelanggan, pengambilan, ringkasan, dan pembayaran muncul di panel yang sama, keranjang tetap terlihat di atasnya. **Kembali ke keranjang** membatalkan mode bayar tanpa mengosongkan keranjang. Di HP/tablet tegak panel berupa laci dari kanan.
3. **Foto & deskripsi varian**: saat varian dipilih, panel menampilkan foto dan deskripsi SKU itu. Deskripsi diubah di Produk › klik produk › **Deskripsi** (kosong = deskripsi dari Excel).
   - Owner: **Tambah foto / Ganti foto** langsung di panel Kasir atau di Produk. Setiap SKU punya foto sendiri, termasuk setiap jumlah lembar buket uang (v1.25.2). Ukuran buket uang yang belum berfoto menampilkan foto ukuran lain dengan tanda, misalnya "foto 10 lembar".
   - **Jadikan foto thumbnail**: foto SKU itu dipakai kartu grup di Kasir. Tanpa pilihan, kartu memakai foto SKU pertama yang berfoto.
   - Impor daftar harga versi baru membawa foto, deskripsi, dan thumbnail ke SKU yang sama.
4. **Add-on wajib** tampil sebagai tombol abu-abu bertanda ✓ (selalu ikut dihitung, tidak bisa dilepas); add-on opsional tetap tombol biasa.
5. **Filter cepat Kasir** (tombol bintang di sebelah **Semua**): bawaan **Thumbelina** (8 SKU dari 6 grup). Owner: **+ Filter** › Kata kunci (semua kata harus cocok dengan nama/grup/varian, jumlah SKU cocok tampil saat mengetik) atau **Terlaris** (N SKU terjual terbanyak dalam N hari, dari semua cabang) › **Simpan**.
6. **Contoh template** (di sebelah **Impor daftar harga**): mengunduh `template-daftar-harga-<versi>.xlsx` berisi daftar harga yang sedang berlaku dalam format ideal + lembar **Petunjuk**. Ubah harga di berkas itu lalu impor kembali.
   - Kolom: Jenis | Bahan | Varian | Jumlah | Satuan | Harga Dasar | Add-On Wajib | Add-On Opsional | Plastik | Plastik Opsional | Sewa 24 Jam | Publik | Deskripsi.
   - Varian bertingkat dipisah `>` (contoh `25 cm > Cutting Sticker XL > Full Bunga`); beberapa add-on ditulis `Lace=20000; Pita=5000`; Satuan `lembar` = buket uang; Publik `Tidak` = tidak tampil di halaman /pesan.
   - Format lama (Varian_Buket.xlsx) tetap bisa diimpor.

## 8l. Fitur Versi 1.14
1. **Print ucapan** (kartu ucapan ukuran kartu nama 55 × 91 mm):
   - Produksi › kartu pesanan di kolom **Siap diambil/antar** yang punya kartu ucapan › **Print ucapan** › pilih template (Klasik, Bunga, Elegan) › **Print kartu 55 × 91 mm**.
   - Teks diperkecil otomatis sampai muat (maksimal 13 pt, minimal 6 pt), baris baru dari kolom Kartu ucapan dipertahankan. **Atur** untuk menentukan ukuran huruf sendiri.
   - Printer: PC lewat dialog cetak browser (pilih kertas 55 × 91 mm atau ukuran khusus, margin Tidak ada, skala 100%); HP Android lewat layanan cetak Android (printer WiFi/Mopria, aplikasi pabrik printer, atau Simpan sebagai PDF; butuh APK v1.14). **Simpan gambar** = PNG 650 × 1075 px (300 DPI) untuk dicetak di percetakan.
   - Owner: Pengaturan › **Kartu ucapan** › tiap slot: **Unggah gambar** PNG/JPG (dipotong otomatis ke 55 × 91 mm; gambar melebar dikenali sebagai mendatar 91 × 55 mm; warna teks dipilih otomatis gelap/terang dari latar), nama, area teks (% dari atas, bawah, kiri-kanan), huruf, warna, ukuran maksimal, template **Bawaan** › **Simpan template**. **Pakai desain bawaan** mengembalikan slot.
2. **Produk baru bervarian**: Produk › **＋ Produk** › **Varian daftar harga** (bawaan). Semua tingkat tampil sekaligus: Jenis buket (Hand Bouquet, Round Bouquet, …), Bahan, Varian, Sub varian, Sub varian 2, Jumlah, Satuan, Harga dasar. Setiap kolom berupa dropdown dari katalog yang ada + **＋ Tambah baru…**.
   - **＋ Add-on wajib / ＋ Add-on opsional**: pilih nama dari dropdown (harga terisi otomatis dari harga yang paling sering dipakai) atau tambah baru, lalu isi harga.
   - Rincian harga tampil langsung. Add-on wajib hanya ditagih bila ada varian kembar tanpa add-on itu (bagian 8r). Nama produk dibentuk otomatis, boleh diubah.
   - SKU masuk ke daftar harga yang sedang berlaku dan langsung tampil di grupnya di Kasir. Kombinasi yang sudah ada ditolak. Produk biasa tanpa varian tetap bisa dibuat lewat pilihan **Produk biasa**.
   - Klik produk daftar harga yang ada untuk mengubah harga, add-on, atau tingkat variannya.
3. **Foto di panel Kasir/pembayaran**: rasio potret Instagram 4:5, tinggi hingga 56% layar; klik foto untuk layar penuh. Baris keranjang memuat foto kecil. Foto yang diunggah dipotong tengah ke 4:5 (800 × 1000 px, ± 70–130 KB per foto).

## 8m. Fitur Versi 1.15 (hapus transaksi massal)
1. **Hapus transaksi massal** (owner): Pengaturan › **Hapus transaksi**. Untuk membuang data uji atau data salah pada satu rentang tanggal.
   - Isi **Dari tanggal** dan **Sampai tanggal** (jam WIB, kedua tanggal ikut), lalu **Pratinjau**. Pratinjau tidak mengubah apa pun dan menampilkan jumlah pesanan (termasuk yang batal), jumlah penjualan tidak batal, pembayaran, mutasi stok penjualan, tugas cetak, serta pesanan tertua dan terbaru dalam rentang itu.
   - Yang ikut terhapus: pesanan yang **dibuat** pada rentang itu beserta semua pembayarannya (termasuk pelunasan yang dibayar setelah rentang), mutasi stok penjualan (`ref_id` = pesanan itu) dan tugas cetaknya. Opsional: shift yang dibuka dan kas masuk/keluar pada rentang yang sama. Pelanggan, produk, stok awal, dan poin tidak disentuh (saldo poin dihitung dari pesanan, jadi poin pesanan yang dihapus ikut hilang).
   - **Hapus … data** meminta sandi owner. Sandi salah ditolak; 5 kali salah mengunci 15 menit. Sebelum menghapus, server membuat cadangan `data\backups\sebelum-hapus-<YYYYMMDD>T<HHmmss>.db` (waktu UTC, tidak ikut rotasi 14 berkas). Kejadian tercatat di Log server (WARN, bagian `hapus`).
   - Perangkat lain membuang salinannya saat sinkron berikutnya. Undangan kalender perangkai untuk pesanan itu dibatalkan otomatis bila masih aktif.
   - Memulihkan: hentikan layanan, salin cadangan itu menjadi `data\kasir.db`, hapus `kasir.db-wal` dan `kasir.db-shm`, jalankan lagi (sama seperti pemulihan di bagian 3.5).
2. **Urutan membuang data uji lalu memuat ulang dari Kasir Pintar**: (1) Hapus transaksi pada rentang yang salah; (2) ekspor ulang dari Kasir Pintar (bagian 6); (3) Pengaturan › Impor Kasir Pintar. Impor memakai ID dari nomor struk, jadi transaksi yang sama menghidupkan kembali baris yang sudah dihapus dan tidak digandakan. Impor sendiri tidak pernah menghapus.
3. **Catatan**: pembatalan (void) dari Produksi tetap ada untuk koreksi satu pesanan dan meninggalkan jejak berlabel Batal di Riwayat. Hapus massal tidak meninggalkan jejak selain cadangan dan log.

## 8n. Fitur Versi 1.16 (Item custom di panel Keranjang)

- Tombol **Item custom** pindah dari bilah pencarian Kasir ke kepala panel **Keranjang** (sebelah tombol Kosongkan).
- Item custom adalah baris sekali jual: nama, harga, potongan, HPP, dan catatan diketik manual. Baris ini hanya masuk ke transaksi yang sedang berjalan dan tidak disimpan ke menu Produk, sehingga tidak muncul di pencarian Kasir. Barang yang dijual berulang ditambahkan lewat menu **Produk**.
- HP/tablet tegak: saat keranjang kosong muncul label **Keranjang kosong · Item custom** di bawah layar.

## 8o. Fitur Versi 1.17 (ongkir aman)

- **Penyebab ongkir jutaan (17 Des 2026)**: link Google Maps jenis "tempat" (mis. dibagikan dari kartu toko/alamat) tidak memuat koordinat. Versi lama memakai titik tengah peta yang ditentukan Google dari lokasi IP server; sejak server pindah ke VPS titik itu jatuh di Jawa sehingga rute 1.912 km. Versi 1.17 tidak pernah memakai titik tengah peta.
- **APK (tablet/HP)**: link tempat dibuka diam-diam di peramban tersembunyi selama ≤ 15 detik sampai Google menulis titik pin; hasilnya tepat.
- **Web (PC) atau bila cara di atas gagal**: alamat di dalam link dicari (geocoding) dalam radius layanan dari toko. Hasilnya ditandai **Titik PERKIRAAN (±1–2 km)**; periksa lewat tautan **Lihat di peta**.
- **Radius layanan** (Pengaturan › Promo, poin & ongkir › Ongkir, bawaan 60 km garis lurus): titik di luar radius ditolak, ongkir tetap 0.
- **Rute janggal** (lebih dari 1,5 × radius, atau lebih dari 3 × garis lurus untuk rute > 5 km): ongkir tidak diisi sampai kasir menekan **Saya sudah cek, pakai X km**.
- Bila ongkir memakai OSRM (cadangan), alasan OpenRouteService gagal ditampilkan di bawah rincian ongkir dan dicatat di log server (`[ongkir]`).
- Cara manual yang selalu tepat: buka link di peramban, tunggu peta tampil, salin alamat lengkap di bilah alamat (memuat `!3d…!4d…`), tempel ke kolom Titik antar.

## 8p. Fitur Versi 1.18 (pembaruan di dalam aplikasi)

- **APK (tablet/HP) versi 1.18 ke atas**: bila ada rilis baru di GitHub Releases, muncul pita **Versi x.y.z tersedia** di atas halaman. Tekan **Perbarui sekarang**: APK diunduh (persentase tampil), lalu layar Pasang Android terbuka; tekan **Pasang**. Data tidak terhapus karena APK ditandatangani kunci yang sama.
- Pertama kali, Android meminta izin **Instal aplikasi tidak dikenal** untuk Kasir Buket. Aktifkan, kembali ke aplikasi, tekan Perbarui sekarang lagi.
- **Nanti** menyembunyikan tawaran versi yang sama selama 24 jam di perangkat itu.
- **Versi web**: bila server sudah lebih baru dari halaman yang sedang terbuka, pita menawarkan **Muat ulang**.
- Pemeriksaan dilakukan saat aplikasi dibuka, setiap 6 jam, dan saat kembali ke aplikasi. Tablet yang masih memakai versi sebelum 1.18 perlu dipasang manual sekali.

## 8q. Fitur Versi 1.19 (add-on toko di checkout)

- **Pemilih varian di Kasir tidak lagi menampilkan add-on** (wajib, opsional, maupun plastik). Aturan harganya diganti di v1.19.3 (bagian 8r).
- **Checkout** menampilkan tetap dua pilihan: **Plastik** (dengan jumlah) dan **Kartu ucapan**. Plastik tercentang otomatis sebanyak buket berharga dasar di atas Rp 300.000; kasir boleh mengubahnya. Kartu ucapan tercentang otomatis saat kolom kartu ucapan diisi.
- Di bagian **Kartu ucapan & catatan**, kasir memilih dekorasi: **Pita** (isi warnanya), **Kupu-kupu kertas**, **Kain tile**, **Bunga kecil**. Dekorasi tidak tersedia untuk pesanan Ready.
- Semua add-on masuk sebagai baris tersendiri di struk dan laporan, dan tercetak di tiket produksi tanpa harga.
- **Harga add-on** diatur owner di **Produk › Add-on** (sebelum v1.35: Kelola › Add-on checkout). Bawaan: plastik Rp 5.000, lainnya Rp 0 (tampil "gratis") sampai diisi.
- Halaman pelanggan `/pesan` belum berubah (masih memakai add-on per varian).

## 8r. Fitur Versi 1.19.3 (harga Kasir = harga dasar)

- **Add-on wajib tidak ditagih lagi.** Harga di kartu, tombol varian, rincian, dan struk = **Harga dasar** di daftar harga. Contoh: Hand Bouquet Cello Bunga Thumbelina 14 kuntum = Rp 200.000 (sebelumnya tertagih Rp 225.000 karena Printilan Rp 25.000 ikut dijumlahkan tanpa terlihat).
- **Pengecualian: varian kembar.** Bila ada dua varian yang sama dan hanya berbeda add-on (Thumbelina 10 kuntum **Tanpa Lace** / **Lace**), harga add-on itu ditambahkan pada varian yang memakainya, dan tertulis di tombol, rincian, dan struk: 180.000 + Lace 20.000 = Rp 200.000.
- **Tidak ada rupiah tersembunyi.** Setiap komponen bernilai uang di luar harga dasar tertulis di struk. Cetak ulang transaksi v1.19.0 sampai v1.19.2 juga menampilkan komponen yang dulu tersembunyi.
- Bahan yang sudah termasuk harga ditulis di **Produk › Isi per buket** (tercetak di tiket produksi tanpa harga).
- Halaman pelanggan `/pesan` memakai harga yang sama.

## 8s. Fitur Versi 1.19.4 (impor transaksi saja, tanggal mulai bekerja)

- **Impor Kasir Pintar** (Pengaturan › Impor Kasir Pintar): bawaannya hanya transaksi dan pembayarannya. Akun staff, gaji, shift, kas, dan pengaturan toko tidak pernah ditulis. Transaksi yang sudah ada dilewati.
  1. Tekan **Salin skrip ekspor**, tempel di Console halaman `kasirpintar.co.id/account/monitoring`.
  2. Isi tanggal awal dan akhir, lalu pilih **Batal** pada pertanyaan produk & pelanggan.
  3. Pilih berkas hasil unduhan, tentukan rentang tanggal dan cabang, cocokkan **Nilai transaksi** dengan laporan Kasir Pintar, lalu **Impor sekarang**.
  - Peringatan kuning muncul bila Kasir Buket sudah mencatat transaksi di cabang dan rentang yang sama (risiko omzet terhitung dua kali).
  - Produk, stok, dan pelanggan hanya ikut bila dicentang di **Ikutkan data lain**.
- **Tanggal mulai bekerja** wajib diisi saat menambah staff (Pengaturan › Staff). Untuk akun lama: tombol **Data**. Tanggal ini sama dengan kolom Mulai kerja di Laporan › Perhitungan HPP › Gaji & biaya, sehingga THR (Tunjangan Hari Raya) dan alokasi gaji/bonus langsung mengikuti masa kerja.

## 8t. Fitur Versi 1.20 (bonus, satin, kertas cello, buket uang)

- **Bonus pegawai** (Laporan › Perhitungan HPP › Gaji & biaya): bonus = budget × masa kerja (bulan penuh) ÷ 12, di bawah 3 bulan Rp 0, mulai 12 bulan penuh. Contoh budget 2.000.000: masa kerja 6 bulan = 1.000.000. Yang bisa diubah: budget umum, masa training, bulan untuk bonus penuh, budget per pegawai, dan nilai **Bonus didapat** (isi manual; **pakai otomatis** mengembalikan hitungan).
- **Satin**: Round Bouquet Cello › Satin, 5 sampai 50 kuntum. Satin berlapis edelweiss menjadi varian **Satin Edelweiss** (10 kuntum, Rp 435.000).
- **Selempang**: Beludru Velvet Bordir Rp 100.000, Satin Bordir Biasa Rp 130.000, Satin Bordir Premium Rp 150.000.
- **Sewa papan akrilik**, per 24 jam:

  | Varian | Almaksum, Akbid, Unipal | Tujuan lain |
  |---|---|---|
  | Biasa | 50.000 + antar-jemput 30.000 = **80.000** | **65.000** + 2 × ongkir |
  | Cutting Sticker | 105.000 + antar-jemput 30.000 = **135.000** | **120.000** + 2 × ongkir |

  Antar-jemput kampus ditagih sekali per papan, tarif sewa dikali jumlah hari. Ubah di Produk › pilih papan › Biaya tambahan, sewa & katalog pelanggan (Harga dasar = tujuan lain, **Tarif sewa kampus**, **Antar + jemput kampus**).
- **Kertas Cello Kilat** (7.000) dan **Kertas Cello Transparan** (6.000) dijual sebagai produk tersendiri di Kasir, tidak lagi di add-on checkout. Impor daftar harga tidak mengarsipkannya.
- **Bunga tempel** di add-on: S Rp 25.000 dan L Rp 50.000. **Bunga satin** Rp 10.000 per kuntum.
- **Buket uang**: harga sudah termasuk bunga, dan struk menulis **Jasa** sebagai pengganti Harga dasar.
- **Potongan item** dan **HPP (Harga Pokok Penjualan)** di jendela Ubah item / Item custom hanya tampil untuk owner.
- **Tiket perangkai tercetak dua kali**: saat v1.20 pertama dibuka, jumlah salinan tiket di perangkat itu dikembalikan ke 1. Pengaturannya ada di Pengaturan › Printer › Jumlah salinan. Layar Transaksi tersimpan menulis jumlah salinan bila lebih dari 1.

## 8u. Fitur Versi 1.21 (bentuk Biasa/Kriwil, edelweiss per ukuran)

- **Pemilih varian** di Kasir kini berjudul dan dipisah garis: Bentuk buket › Jenis buket › Jumlah kuntum (atau Jumlah lembar uang) › Tambahan.
- **Round Bouquet Cello** punya dua bentuk: **Biasa** dan **Kriwil**. Harga Kriwil baru tersedia untuk Satin (5 sampai 50 kuntum). Menambah jenis lain: Produk › ＋ Produk › Varian = Kriwil, Pilihan lanjutan = jenisnya (mis. Bunga).
- **Edelweiss** adalah tambahan opsional khusus Satin di Round Bouquet Cello, harganya mengikuti ukuran buket: ketuk **+ Edelweiss** di pemilih varian. Mengubah harga atau modalnya: Produk › pilih varian › Biaya tambahan, sewa & katalog pelanggan › Add-on opsional. Centang **Bisa dipilih di Kasir** agar add-on lain ikut tampil.
- Di template Excel, bentuk ditulis pada kolom Varian (`Kriwil > Satin`) dan penanda add-on ditulis `Edelweiss=50000 [kasir, modal 15000]`. HPP (Harga Pokok Penjualan) yang sudah diisi ikut pindah saat impor versi baru.

## 8v. Fitur Versi 1.23 (add-on buatan sendiri, tambah varian)

- **Menambah add-on**: Produk › **Add-on** › **Tambah add-on**, isi nama, harga, dan satuan (opsional), lalu Simpan. Kasir memilihnya di Pembayaran › Add-on › **Tambah** (kelompok **Lainnya**). Jalan lain dengan hasil sama: **＋ Produk** › **Add-on**.
- Pilihan **Kartu sendiri** dihapus di v1.35 (bagian 8zl). HPP (Harga Pokok Penjualan) dan stok diisi di detail produk seperti biasa.
- **Menambah varian**: Produk › ketuk jenisnya (mis. Hand Bouquet · Cello) › **Tambah varian** › isi nama varian, harga, isi per buket, dan satuan. Ukuran berikutnya: pilih varian itu › **Tambah ukuran**.
- Di formulir varian, istilah add-on diganti: **Pembeda varian** (mis. tanpa/dengan Lace) dan **Tambahan khusus varian ini** (mis. edelweiss per ukuran). Kolom Excel tetap bernama Add-On Wajib dan Add-On Opsional.

## 8w. Fitur Versi 1.24 (foto produk dari berkas atau Instagram)

- Di Produk › pilih produk, di bawah kotak foto ada dua sumber: **Upload file** dan **Link Instagram**. Di Kasir, owner menemukannya di jendela Pilih varian › **Kelola foto**.
- **Link Instagram**: di Instagram ketuk Bagikan › Salin tautan, tempel di aplikasi, ketuk **Ambil foto**, pilih fotonya bila postingan berisi beberapa foto, lalu **Pakai foto ini**. Di halaman Produk, ketuk **Simpan** setelahnya.
- Foto dipotong otomatis ke rasio 4:5 dan disimpan di aplikasi, jadi tetap tampil walau postingannya dihapus.
- Akun Instagram harus publik. Bila Instagram menolak permintaan server, simpan fotonya lalu pakai Upload file. Pakai foto milik toko atau yang sudah diizinkan pemiliknya.

## 8x. Perbaikan Versi 1.24.1 (sinkron pertama, varian yang ditambahkan ulang)
- Perangkat baru menarik katalog, pengaturan, pelanggan, dan shift lebih dulu, jadi kasir bisa mulai berjualan dalam hitungan detik. Riwayat transaksi menyusul di latar belakang.
- Tanda di kanan atas menampilkan persentase selama riwayat ditarik, misalnya **Menyinkron 45%**.
- Bila internet mati di tengah unduhan, aplikasi mencoba lagi sendiri dan melanjutkan dari halaman terakhir. Tidak perlu memuat ulang halaman.
- Varian yang pernah dihapus tampil lagi bila ditambahkan ulang dengan isi yang sama.

## 8y. Perbaikan Versi 1.24.2 (beberapa tab Kasir di satu browser)
- Tab Kasir yang tidak terlihat berhenti membaca dan menarik data, lalu menyusul sendiri saat dibuka lagi. Sebelumnya tab latar yang dihentikan Android bisa menahan data, sehingga tab yang dipakai macet di "Menyinkron…" dengan katalog kosong.
- Bila data masih tertahan, muncul pita kuning berisi jumlah tab Kasir lain. Tutup tab itu dari daftar tab browser.
- Stasiun cetak di komputer tetap bekerja walau jendelanya tertutup jendela lain.

## 8z. Fitur Versi 1.24.3 (istilah kuntum, sakelar Uang dari toko)
- Satuan isi buket kini **kuntum** (sebelumnya tangkai) di katalog, pemilih varian, struk, tiket, template Excel, dan halaman `/pesan`. Mengetik "tangkai" di kolom cari atau di pesan pelanggan tetap dikenali. Transaksi lama tetap tertulis seperti saat dicatat.
- **Pengaturan › Toko & cabang › Buket uang: tawarkan "Uang dari toko"**. Hilangkan centang lalu Simpan untuk menonaktifkan sementara di Kasir dan halaman `/pesan`; centang lagi untuk mengaktifkan.

## 8aa. Fitur Versi 1.24.4 (tiket tertunda)
- **Sebab "tertunda"**: tablet yang tersambung Bluetooth ke printer perangkai mencetak pesanannya sendiri. HP dan komputer tidak tersambung ke printer itu, jadi tiketnya dikirim ke **stasiun cetak**. Bila tidak ada perangkat yang menjadi stasiun, tiket menunggu.
- **Solusi tetap (sekali saja)**: di tablet yang tersambung ke printer perangkai, buka Kasir, ketuk tanda **tertunda**, lalu **Jadikan stasiun cetak**. Atau: Pengaturan › Printer › Printer ruang perangkai › centang Stasiun cetak. Cukup satu tablet, agar tiket tidak tercetak dua kali. Aplikasi di tablet itu harus terbuka.
- **Dari perangkat lain**: ketuk tanda tertunda lalu pilih **Cetak di sini** atau **Hapus dari antrean**.
- Tiket milik pesanan yang sudah selesai atau batal tidak dihitung lagi. Pesanan **Ready** dari HP/komputer tidak lagi mengirim tiket produksi (sebelumnya terkirim, padahal tidak perlu dirangkai).

## 8za. Fitur Versi 1.25 (satu kartu Hand Bouquet)
- Di Kasir, lima kartu Hand Bouquet (Cello, Jute, Karton △ Butterfly, Karton ◯, Doff Texture) menjadi satu kartu **Hand Bouquet**.
- Urutan memilih: **Bahan** › **Jenis buket** › **Jumlah kuntum/lembar** › pelengkap bila ada. Tingkat dengan satu pilihan dilewati.
- Berlaku juga untuk jenis buket lain begitu punya lebih dari satu bahan. Papan Ucapan tetap terpisah (Bloombox, beli, sewa).
- Halaman pelanggan `/pesan` mengikuti: pilih Hand Bouquet, lalu bahannya.
- Halaman Produk tetap per bahan, supaya harga dan ukuran mudah dikelola.

## 8zb. Perbaikan Versi 1.25.1 (Biasa/Kriwil di awal, jarak ongkir)
- Bahan yang punya varian Kriwil menanyakan **Bentuk buket** (Biasa atau Kriwil) lebih dulu, sama seperti Round Bouquet. Varian tanpa keterangan bentuk otomatis masuk Biasa.
- Menambah varian Kriwil: Produk › pilih grup › **Tambah varian**, isi **Nama varian** `Kriwil`, lalu **Pilihan lanjutan** dengan jenis buketnya. Jangan hanya menulis "Kriwil" di nama produk.
- Jumlah kuntum/lembar tampil urut dari kecil ke besar.
- Jarak ongkir kembali memakai OpenRouteService lewat alamat barunya. Kunci lama tetap dipakai.

## 8zc. Fitur Versi 1.26 (buket uang tanpa bunga, kartu Produksi)
- Kartu di **Produksi**: nama **pelanggan** dan **perangkai** tampil paling besar, kode transaksi kecil di pojok kanan. Jumlah dan nama barang berukuran sama dan sejajar.
- Pemilih varian buket uang punya tombol **Tanpa bunga**. Bawaannya tetap dengan bunga, jadi pesanan biasa tidak bertambah langkah.
- Harga = harga daftar − potongan ukuran itu. Contoh Uang 15 lembar: 80.000 − 15.000 = Rp 65.000. Bila bunganya gratis (potongan 0), harga tetap.
- Struk menulis `Tanpa bunga -15.000`. Tiket perangkai menulis **TANPA BUNGA** sebagai pengganti `+ Bunga 3 kuntum`.
- Mengatur potongan: Produk › pilih ukuran › **Pembeda harga, sewa & katalog pelanggan** › **Bisa dipesan tanpa bunga** › isi potongan. Ukuran baru belum punya tombol ini sampai diatur.

## 8zd. Fitur Versi 1.27 (beli add-on satuan)
- Kartu **Add-on** di Kasir memuat add-on yang sakelar katalognya menyala (v1.35) sebagai pilihan. Pelanggan bisa membeli, misalnya, cutting sticker saja tanpa buket.
- Caranya: ketuk **Add-on**, ketuk barangnya, atur jumlah dengan − dan +, lalu **Tambah**. Beberapa barang bisa dipilih sekaligus. Mengetik nama barang di kolom cari juga memunculkan kartu ini.
- Pilihan yang sama tetap ada di Pembayaran › Add-on › **Tambah** untuk pembelian bersama buket.
- Harga satuan: kain tile memakai harga pertama (25.000), kupu-kupu kecil dibayar sejak pcs pertama. Add-on berharga 0 tidak dijual satuan.

## 8ze. Fitur Versi 1.28 (Print Ucapan, cetak langsung, hapus riwayat)
### Mengisi dan mencetak ucapan
- Keranjang berisi Papan Ucapan: di Pembayaran muncul **Ucapan papan**. Pilih preset (Grand Opening, Wisuda, Pernikahan, Kelahiran, Duka cita), isi **Nama yang punya acara**, **Komentar** (boleh kosong, mis. Semoga makmur sejahtera), dan **From**.
- Menu **Print Ucapan** (owner, kasir, perangkai) mencetak dari pesanan, mencetak ulang, atau mencetak bebas tanpa pesanan. Tombol **Print papan** di kartu Produksi membuka pesanan itu langsung.
- Aplikasi menyusun semua potongan di A4 sebesar mungkin, termasuk memutar yang perlu. Pilihannya: gunting per baris (1 sampai 3 lembar) atau satu lembar utuh, 3 kombinasi huruf, latar atau transparan, ukuran papan.
- Pindah baris sendiri: tekan Enter di kolom Nama, Komentar, atau From.
- Urutan besar huruf: nama, jenis acara, ucapan, komentar dan pemesan, lalu tanda toko. Kata "Atas" sebesar tanda toko.

### Memakai kertas sisa (v1.28.1)
1. Setelah mencetak, potong lurus di garis putus-putus panjang. Sisanya persegi panjang utuh, ukurannya tercetak kecil di tepinya.
2. Ukuran sisa tercatat otomatis di perangkat itu. Bila ucapan berikutnya muat, muncul tombol **Pakai sisa**. Bisa juga dipilih di **Kertas** › **Kertas sisa** atau diketik sendiri, minimal 5,5 × 8,9 cm.
3. Masukkan kertas sisa ke printer dari sisi pendeknya, lalu **Print di kertas sisa**.
4. Bila cetakan batal atau kertasnya dibuang, ketuk ukurannya lalu **Hapus dari catatan**.

### Menyambungkan Canon G570 ke WiFi toko (sekali saja)
1. Pastikan router memancarkan WiFi 2,4 GHz. G570 tidak mendukung 5 GHz. Tablet memakai jaringan yang sama.
2. Di printer: tahan tombol **Wireless connect** ± 3 detik, lalu ikuti petunjuk aplikasi **Canon PRINT** di HP. Bila router punya tombol WPS: **Setup** › **Wi-Fi setup** › **OK** › pilih **WPS (Push button)** › **OK**, tahan tombol WPS di router, lalu tekan **OK** di printer dalam 2 menit.
3. Di tablet: **Print Ucapan** › **Printer** › **Cari printer di WiFi toko** › ketuk nama printer. Bila tidak muncul, cetak alamatnya (**Setup** › **Device settings** › **LAN settings** › **Print LAN details**), lalu ketik IP address-nya.
4. Pilih jenis kertas untuk stiker A4 dan kartu.

Setelah itu tombol Print mengirim tugas langsung tanpa dialog. Bila printer tidak bisa dihubungi, dialog cetak Android terbuka sebagai cadangan. Di komputer selalu memakai dialog browser: kertas A4, margin tidak ada, skala 100%.

### Tujuan sewa dengan harga tetap
- Pengaturan › **Promo, poin & ongkir** › **Tujuan sewa papan, harga tetap**. Nama tujuan, harga sewa tiap varian, dan antar-jemput bisa diketik langsung. Tujuan bisa ditambah atau dihapus. Tekan **Simpan pengaturan**.
- Nilai awal papan Biasa: Almaksum, Akbid, Unipal, Stabat Kota = 50.000 + 30.000 = Rp 80.000.
- Tujuan lain atau ambil sendiri memakai Harga dasar varian, diubah di Produk.

### Transaksi yang dihapus dari Riwayat
Transaksi itu ikut hilang dari Produksi, peringatan, dan antrean tiket di semua perangkat. Nilainya tetap dihitung di Laporan. Bila penjualannya memang batal, pakai **Batalkan transaksi**.

## 8zf. Fitur Versi 1.29 (Beban perangkai khusus owner, email tugas)
- Di atas papan **Produksi** tampil tabel **Beban perangkai**: jumlah buket tiap perangkai untuk hari ini, minggu ini (Senin sampai Minggu), dan tahun ini. Akun kasir dan perangkai tidak melihatnya.
- Yang dihitung adalah buket menurut **jadwal ambil/antar**. Plastik, kartu ucapan, dan add-on lain tidak dihitung.
- Angka **belum** = buket yang masih Antri atau Dirangkai. Kolom **Belum ditunjuk** muncul bila ada pesanan tanpa perangkai. Kolom **Semua** = jumlah semua kolom.
- Pesanan Ready tidak ikut karena tidak mencatat perangkai. Pesanan batal dan yang dihapus dari Riwayat juga tidak ikut.
- Ketuk judulnya untuk menutup atau membuka. Pilihan itu diingat di perangkat tersebut.

### Tab Perangkai dilebur ke Staff
- Pengaturan › **Staff** › **Email tugas perangkai** berisi alamat tiap perangkai, tombol Uji, sakelar kirim otomatis, durasi, dan riwayat kirim.
- Email tugas selalu dikirim ke **email akun**. Sebelumnya ada daftar kedua di tab Perangkai, sehingga email yang diganti di Staff tidak berpengaruh.
- Begitu email akun diganti, undangan yang masih berjalan dibatalkan di alamat lama dan dikirim ke alamat baru. Pesanan yang sudah Siap tidak dikirim sebagai tugas baru.

## 8zg. Fitur Versi 1.30 (Hierarki produk)
- Halaman **Produk** punya dua tampilan: **Simple** (seperti biasa) dan **Hierarki**. Pilihan terakhir diingat di perangkat itu.
- Susunan Hierarki sama dengan urutan pilihan di Kasir: Jenis › Bahan › Bentuk (Biasa/Kriwil) › Jenis buket › Ukuran. Produk satuan dan add-on ada di bawah, dikelompokkan menurut kategori.
- **Ubah di baris**: ketuk harga, modal, jumlah, atau nama, ketik, lalu Enter. Enter pada harga atau modal langsung pindah ke ukuran berikutnya; Escape membatalkan ketikan. Boleh mengetik `85rb`.
- **Ikon pensil** mengganti nama cabang. Tanda `>` menambah tingkat, mis. `Kriwil > Satin`. Nama "Biasa" dan "Kriwil" tetap karena dikenali khusus oleh Kasir.
- **Titik tiga** di ujung baris: tambah ukuran, varian, atau bahan; pindahkan ke cabang lain; geser urutan; nonaktifkan; hapus; dan rincian lengkap (foto, add-on, deskripsi).
- Setiap perubahan langsung tersimpan dan sampai ke tablet. Notifikasi **Tersimpan** muncul di atas layar beserta tombol **Urungkan**, lalu hilang sendiri setelah 7 detik. Tombol **Urungkan** di sebelah Tutup semua tetap bisa mengembalikan sampai 30 langkah terakhir selama aplikasi belum ditutup. Bila data itu sudah diubah lagi setelahnya, langkah tersebut tidak bisa diurungkan.
- Memindah atau mengganti nama cabang tidak mengubah harga, modal, foto, maupun riwayat transaksi. Ukuran yang akan menjadi kembar ditolak.

## 8zh. Fitur Versi 1.31 (Pengaturan DP)
- Pengaturan › **Toko & cabang** › **Uang muka (DP)**, hanya untuk owner. DP minimal bisa berupa **Nominal tetap** (mis. Rp 100.000 per transaksi), **Persen** dari nilai buket, atau **Tidak wajib**.
- **Berlaku untuk buket mulai harga**: buket di bawah harga ini boleh DP berapa pun atau bayar nanti. Isi 0 bila berlaku untuk semua buket.
- Pada Nominal tetap, Kasir menampilkan dua pilihan cepat: **Minimal** dan **50%**. Kasir tetap boleh mengetik jumlah lain asal tidak kurang dari minimal. Owner boleh menyimpan di bawah minimal sebagai pengecualian.
- Gambar rincian dan halaman pelanggan `/pesan` menulis DP minimal yang sama.

## 8zi. Fitur Versi 1.32 (antrean per toko, papan akrilik, pemutihan denda, total penjualan harian)
Semua setelan ada di Pengaturan › **Produksi & sewa** (owner).
1. **Antrean per toko**: di atas papan Produksi ada pilihan toko beserta jumlah pesanannya. Kasir mulai dari toko sesuai cabang akunnya (Pengaturan › Staff › Cabang), perangkai dan owner mulai dari Semua. Semua akun bisa berpindah untuk mengecek toko lain; saat halaman dibuka lagi, tampilan kembali ke awal. Tampilan awal tiap akun bisa diganti owner.
2. **Pengingat papan akrilik**: tab Kasir menampilkan papan yang terlambat dan yang harus kembali hari ini, dengan angka merah di menu. Ketuk untuk melihat penyewa, nomor HP, lama terlambat, dan denda berjalan, lalu **Pengembalian**.
3. **Pemutihan denda oleh owner**: saat pengembalian pilih **Putihkan denda**, atau tekan **Putihkan denda** pada kartu DENDA SEWA di Produksi. Alasan wajib diisi dan tersimpan di Riwayat (status Batal).
4. **Pengajuan oleh kasir**: saat pengembalian pilih **Ajukan pemutihan** dan isi alasan. Papan langsung tercatat kembali; denda menunggu keputusan owner di Produksi (juga dikirim ke email owner). Bila ditolak, kartu denda memuat alasan owner dan denda ditagih seperti biasa. Kasir tidak bisa menghapus denda sendiri.
5. **Tarif denda**: bunga hilang, tripod, papan, dan persen denda terlambat diatur owner. Isi 0 untuk denda yang tidak ditagih.
6. **Total penjualan harian**: di atas halaman Shift dan Riwayat (Hari ini) tampil total penjualan, sisa yang belum dibayar, uang diterima tunai, dan non-tunai. Tanggalnya bisa digeser. Kasir melihat tokonya sendiri, owner melihat semua toko beserta rinciannya. Angkanya sama dengan Penjualan bersih di Laporan. **Kas seharusnya di laci kasir** berbeda: itu kas awal ditambah penjualan tunai.

**Versi 1.32.1 (Print Ucapan):** pratinjau tetap di layar saat isian, template, atau daftar pesanan digulir, baik di jendela kartu ucapan maupun halaman papan akrilik. Papan dan semua lembar A4 tampil sekaligus dalam satu baris, dan tombol Print selalu terlihat. Berlaku di tablet (mendatar dan tegak) dan browser PC.

## 8zj. Fitur Versi 1.33 (letak From dan pilihan huruf)
Di Print Ucapan › Papan akrilik:
1. **Letak From**: *Di atas nama pemesan* (tulisan From: kecil di atasnya) atau *Satu baris* (From: Bang Dedi kak Vicke). Pada Satu baris, tekan Enter di isian From bila namanya panjang.
2. **Huruf**: Meriah, Elegan, dan Tegas tetap tersedia. **Pilih sendiri** menampilkan pilihan huruf untuk ucapan, jenis acara, nama, From, dan komentar. From mengikuti huruf nama, komentar mengikuti jenis acara, kecuali dipilih lain.
3. Pilihan ikut tersimpan ke pesanan, dan kombinasi terakhir diingat di perangkat itu.

## 8zk. Fitur Versi 1.34 (ukuran huruf ucapan papan)
Di Print Ucapan › Papan akrilik › **Ukuran huruf**:
1. **Otomatis**: huruf sebesar mungkin untuk 1 sampai 3 lembar A4. Di papan 50 × 80 dan 80 × 50 cm, baris yang lebih panjang dari A4 dicetak beberapa potong lalu disambung di antara kata, sehingga tulisan bisa selebar papan.
2. **Atur sendiri**: tinggi huruf kapital tiap bagian dalam cm (tombol − dan +, atau ketik angkanya). **Semua −10% / +10%** mengubah semuanya bersama, **Sebesar mungkin** membesarkan sampai batas papan atau kata terpanjang selebar A4. Jumlah kertas mengikuti ukuran.
3. Bagian yang sudah sebesar mungkin diberi keterangan. Ganti ukuran papan menyesuaikan ukuran hurufnya.

## 8zl. Fitur Versi 1.35 (sakelar katalog, satu daftar add-on, hapus akun)
- **Sakelar Katalog** ada di samping setiap produk di halaman Produk, di tampilan Simple maupun Hierarki. Mati = tidak tampil di layar Kasir dan halaman pelanggan `/pesan`. Produknya tetap ada di daftar owner dengan tanda "tidak di katalog".
- Sakelar di baris jenis (mis. Hand Bouquet · Cello) berlaku untuk semua ukurannya sekaligus. Tombol **Urungkan** muncul 7 detik sesudahnya.
- **Satu daftar add-on**: Produk › **Add-on** memuat add-on buatan sendiri dan bawaan. Semuanya ditawarkan saat pembayaran; sakelarnya menentukan apakah add-on juga dijual satuan di kartu Add-on Kasir. Harga add-on buatan sendiri diubah dengan mengetuk namanya, harga bawaan langsung di kolomnya lalu **Simpan harga bawaan**.
- Tambahan khusus varian (mis. edelweiss Rp 50.000 atau Rp 100.000 menurut ukuran) tetap diatur di variannya.
- **Hapus akun**: Pengaturan › **Staff** › **Hapus**. Email, sandi, dan data pribadinya hilang permanen dan perangkatnya keluar. Transaksi, shift, dan laporan tetap menyebut namanya. Akun owner yang sedang masuk tidak bisa dihapus. Untuk menghentikan sementara, pakai **Nonaktifkan**.
- Gaji pegawai yang keluar tetap dihitung di Laporan › Perhitungan HPP › Gaji & biaya sampai diatur owner di sana.

## 9. Lupa Kata Sandi
1. **Lewat email (disarankan).** Owner mengatur sekali: Pengaturan › Reset Password › Email Reset › isi **Akun GMAIL Toko** dan **Pass Email Toko** (*app password*: Akun Google › Keamanan › Verifikasi 2 Langkah aktif › myaccount.google.com/apppasswords) › Simpan › **Tes Email**. Lalu isi email tiap pengguna di Pengaturan › Pengguna. Di halaman masuk, ketuk **Lupa kata sandi?**, masukkan username atau email, masukkan kode 6 digit dari email (berlaku 15 menit), lalu buat sandi baru.
2. **Staf lupa sandi**: owner cukup menekan tombol **Sandi** di Pengaturan › Pengguna.
3. **Darurat (owner lupa, email belum diatur)**: di komputer server, dalam folder proyek:
   ```bash
   node server/src/reset-password.js                      # daftar pengguna & jumlah transaksi
   node server/src/reset-password.js <username> '<sandi-baru>'
   ```

## 10. Pindah Server atau Basis Data
Setiap basis data punya ID unik. Bila perangkat masuk ke server dengan ID berbeda (misalnya pindah dari PC ke VPS dengan basis data baru), data lokal di perangkat dikosongkan lalu ditarik ulang dari server baru, supaya data dua server tidak tercampur. Bila ada perubahan yang belum terkirim, aplikasi meminta konfirmasi dulu. Untuk memindahkan data lama ke server baru, salin berkas `data/kasir.db` dan `data/kasir.db-wal` saat server **mati**.

## 11. Keamanan
1. Gunakan HTTPS untuk server publik. HTTP hanya untuk uji di jaringan lokal.
2. Satu akun per orang; nonaktifkan akun karyawan yang keluar (Pengaturan › Pengguna).
3. Token login berlaku 180 hari per perangkat. Kehilangan HP: nonaktifkan akun, lalu aktifkan lagi dengan kata sandi baru.
4. Simpan salinan cadangan di luar VPS.

## Istilah
- **Caddy**: server web yang otomatis memasang sertifikat HTTPS.
- **systemd**: pengelola layanan Linux; menjalankan server otomatis saat VPS menyala dan memulai ulang bila berhenti.
- **Artifact (GitHub Actions)**: berkas hasil build yang bisa diunduh dari halaman run.
- **GitHub Release**: halaman unduhan versi aplikasi di repositori (tab Releases), berisi catatan rilis dan berkas (Assets) seperti APK.
- **Variabel repositori (Actions variable)**: nilai konfigurasi yang dibaca workflow saat build, diatur di Settings tanpa mengubah kode.
- **SSE (Server-Sent Events)**: satu sambungan HTTP yang dibiarkan terbuka; server mengirim pemberitahuan "ada data baru" lewat sambungan itu.
- **SKU (Stock Keeping Unit)**: satu baris harga yang bisa dijual, mis. Round Bouquet Cello Bunga 20 kuntum.
- **Harga dasar**: kolom Harga di Excel, sebelum add-on dan plastik; patokan aturan plastik gratis dan DP 50%.
- **Arsip produk**: produk yang tidak dijual lagi mulai tanggal tertentu, tetap tercatat untuk histori dan laporan.
- **Stasiun cetak**: perangkat (HP perangkai) yang otomatis mencetak tiket kiriman kasir dari semua cabang ke printer yang tersambung padanya.
- **Tiket REVISI**: salinan tiket produksi setelah kartu ucapan/catatan diubah, bertanda `*** REVISI ***`.
- **DP wajib**: uang muka minimal yang harus dibayar sebelum pesanan disimpan.
- **ERR_NGROK_6024**: halaman peringatan ngrok gratis untuk permintaan dari peramban tanpa header `ngrok-skip-browser-warning` atau cookie ngrok.
- **Stasiun cetak**: perangkat yang otomatis mencetak tugas cetak kiriman perangkat lain.
- **Event rutin**: event yang diproyeksikan ke setiap tahun pada tanggal dan bulan yang sama tanpa perlu disalin manual.
- **Budget diskon ulasan**: batas total nominal diskon ulasan dalam satu bulan kalender; sisa = budget − Σ diskon ulasan transaksi tidak void bulan itu.
- **Kolom diskon**: satu pilihan diskon di pop-up kasir, berupa nominal tetap atau persen dari belanja dengan batas maksimal.
- **Shift**: periode kerja satu kasir dari buka sampai tutup laci, dipakai untuk merekap uang tunai.
- **Kurangi gerak (prefers-reduced-motion)**: pengaturan aksesibilitas perangkat; bila aktif, animasi aplikasi dimatikan.
- **Port 9100**: port standar pencetakan mentah (raw) pada printer jaringan.
- **DHCP reservation**: pengaturan router agar perangkat tertentu selalu mendapat IP yang sama.
- **OpenRouteService (ORS)**: layanan rute gratis berbasis OpenStreetMap dari HeiGIT (Universitas Heidelberg); dipakai untuk jarak rute jalan kendaraan.
- **OSRM (Open Source Routing Machine)**: mesin rute OpenStreetMap; server demonya dipakai sebagai cadangan.
- **Tugas kalender / undangan iCalendar (ICS)**: format standar acara kalender. Email berisi REQUEST membuat atau memperbarui acara; CANCEL dengan ID acara yang sama menghapusnya.
- **RRULE:FREQ=YEARLY**: aturan pengulangan iCalendar; acara muncul setiap tahun pada tanggal yang sama.
- **VALARM**: alarm di dalam acara iCalendar; dipakai Apple Calendar/Outlook, diabaikan Google Calendar untuk undangan email.
- **HPP penuh per buket**: (HPP bahan + tenaga kerja + overhead) ÷ buket terjual; harga minimal agar tidak rugi.
- **Overhead**: biaya tidak langsung (listrik, servis, lampu, jajan, dll) yang ditanggung semua buket.
- **Titik impas (BEP)**: ⌈biaya tetap per bulan ÷ (harga rata-rata − bahan per buket)⌉; jumlah buket per bulan agar laba = 0.
- **Akrual**: biaya tahunan dibagi rata per bulan sejak terjadi, bukan dicatat penuh di bulan bayar.
- **THR (Tunjangan Hari Raya)**: pendapatan non-upah wajib menjelang hari raya keagamaan (Permenaker 6/2016).
- **Modal kerja**: uang yang berputar untuk operasi harian (mis. uang kembalian di laci); bukan beban.
- **HPP (harga pokok penjualan)**: modal per unit produk.
- **Median ±14 hari**: nilai tengah omzet harian 14 hari sebelum dan sesudah suatu tanggal; dipakai sebagai pembanding agar hari ramai terlihat sebagai rasio (mis. 21,4× = 21,4 kali hari biasa).
- **Metode periodik**: HPP dihitung dari total pembelian bahan pada periode, bukan dari modal per produk.
- **H-1**: satu hari sebelum jadwal ambil/antar.
- **DP (down payment)**: uang muka; sisa tagihan = total − Σ pembayaran tidak void.
- **Pelunasan**: pembayaran yang menutup sisa tagihan DP; tercatat sebagai pembayaran jenis `pelunasan` dengan tanggalnya sendiri.
- **Tunnel (ngrok)**: perantara yang meneruskan alamat publik HTTPS ke server di PC toko. Bila agen ngrok di PC berhenti, alamat publik menjawab halaman galat ngrok.
- **ERR_NGROK_3200**: kode ngrok untuk endpoint offline (agen ngrok tidak berjalan, berhenti, atau alamat salah).
- **ERR_NGROK_8012**: kode ngrok saat agen berjalan tetapi gagal menyambung ke aplikasi lokal (server mati atau port salah).
- **SSE (Server-Sent Events)**: saluran satu arah dari server ke perangkat yang tetap terbuka; dipakai untuk memberi tahu ada data baru tanpa menunggu polling.
- **Polling**: perangkat bertanya ke server secara berkala apakah ada data baru.
- **Denyut (heartbeat)**: pesan kecil berkala lewat SSE sebagai tanda saluran masih hidup.
- **Hari-perangkat**: satuan pemakaian = 1 perangkat aktif selama 1 hari; 3 perangkat selama 30 hari = 90 hari-perangkat.
- **User-Agent**: keterangan browser dan sistem yang dikirim perangkat pada setiap permintaan; dipakai untuk mengisi kolom info di daftar perangkat.
- **Peran utama**: peran yang dipakai server untuk izin data. Akun Admin + Perangkai memakai izin Admin (yang sudah mencakup izin perangkai).
- **Kas kecil (sistem imprest)**: dana tunai dengan jumlah tetap untuk pengeluaran kecil; setelah dipakai, diisi ulang sebesar yang terpakai sehingga kembali ke jumlah tetap.
- **Modal kembalian (float)**: uang tunai awal di laci kasir untuk memberi kembalian; bukan untuk biaya.
- **Selisih kas**: kas aktual − kas seharusnya; positif = lebih, negatif = kurang.
- **Build**: mengubah kode sumber aplikasi menjadi berkas siap pakai di `app/dist` yang disajikan server.
- **Commit / push**: commit menyimpan perubahan ke riwayat Git di PC; push mengirim riwayat itu ke GitHub.
- **ID deterministik**: ID yang dihitung dari isi data, sehingga impor ulang berkas yang sama menghasilkan ID yang sama dan tidak menggandakan data.
- **Log**: catatan kejadian berurutan waktu yang ditulis program; dipakai melacak penyebab galat.
- **Level log**: tingkat kejadian; ERROR = gagal, WARN = perlu diperhatikan, INFO = catatan normal.
- **Stack trace**: daftar urutan fungsi yang sedang berjalan saat galat terjadi; menunjukkan berkas dan baris penyebab.
- **Retensi**: lama berkas log disimpan sebelum dihapus otomatis (30 hari).
- **Thumbnail**: gambar kecil pada kartu grup di Kasir.
- **Format datar**: tabel satu baris per SKU tanpa sel gabungan; kebalikan tabel bertingkat yang mengandalkan sel kosong mengikuti baris atas.
- **Portal (React)**: teknik menampilkan komponen di luar elemen induknya (langsung di `body`) agar posisi tetapnya tidak terganggu animasi halaman.
- **DPI (dots per inch)**: jumlah titik per inci; 300 DPI × (55 mm ÷ 25,4 mm per inci) ≈ 650 piksel lebar kartu.
- **Rasio 4:5**: perbandingan lebar : tinggi foto potret feed Instagram (1080 × 1350 px).
- **Luminans relatif**: kecerahan warna 0–1, L = 0,2126 R + 0,7152 G + 0,0722 B (R, G, B dibagi 255); dipakai memilih warna teks gelap atau terang.
- **Layanan cetak Android**: fitur bawaan Android untuk mencetak ke printer WiFi/plugin printer atau menyimpan PDF.
- **Pemutihan denda**: penghapusan tagihan denda oleh owner; transaksinya tetap tercatat sebagai batal beserta alasannya.
