# ORCHESTRATOR: MAXGYM MOBILE (`orchestrator.md`)

## 1. Konteks & Sumber Kebenaran (Single Source of Truth)
Dokumen ini mengatur alur kerja eksekusi AI coding agent untuk membangun **MaxGym Mobile** (Aplikasi Web-Mobile Pendaftaran dan Perpanjangan Keanggotaan Gym & Personal Trainer)[cite: 1, 3].
- **Dokumen Rujukan Wajib:** `system_prompt_guardrails_maxgym_mobile.md` dan `BLUEPRINT MAXGYM SABRINA A1.pdf`[cite: 1, 31].
- **Tech Stack Mutlak:** HTML5, CSS3, Vanilla JavaScript (ES6+), dan Bootstrap 5 (CDN)[cite: 31]. Dilarang menggunakan React, Vue, Tailwind, atau backend server sungguhan[cite: 31].
- **Mode Penyimpanan:** State simulasi berjalan di `localStorage`. Data inti mencakup `users`, `member_gym`, `paket_pt`, `transaksi`, dan `promo`; modul admin juga memakai key lokal untuk absensi, pegawai, produk, transaksi kasir, pengeluaran, payroll, pengaturan, QR, dan laporan. Tidak ada database server[cite: 16, 31].

### Routing, Akun Demo, dan Tampilan
- `index.html` adalah halaman publik untuk login member. Akun member dibuat Kasir dari `/admin/`; jangan sediakan pendaftaran akun mandiri publik atau login Admin/Kasir di halaman member. Akun hasil pembuatan Kasir aktif dan dapat login, tetapi tidak otomatis memiliki catatan/masa aktif Gym.
- Super Admin dengan role `super_admin` dan Kasir dengan role `kasir` login melalui `/admin/`: `admin@maxgym.id` / `admin123` dan `kasir@maxgym.id` / `kasir123`. Pertahankan pemeriksaan hak akses modul sesuai role.
- Semua halaman menggunakan layout responsif selebar layar penuh (`width: 100%`), tanpa shell terbatasi atau celah di sisi layar.
- Pencetakan struk menggunakan dialog Print bawaan browser; hasil cetak bergantung pada dukungan printer dan pengaturan browser.

---

## 2. Routing Matrix Aktivasi Skill per Fase

| Fase Kerja | Target Deliverable | Skill Aktif (Maksimal 3) | Larangan / Batasan Fase |
| :--- | :--- | :--- | :--- |
| **Fase 1: Fondasi Logika & Data** | `assets/js/tarif.js`<br>`assets/js/app.js` | `obra/superpowers@writing-plans`<br>`obra/superpowers@test-driven-development` | Dilarang menyentuh HTML/CSS sebelum fungsi hitung tarif & seeder `localStorage` teruji[cite: 31]. |
| **Fase 2: Design System & Shell UI** | `assets/css/style.css`<br>`index.html` (Login Member) | `design-taste-frontend`<br>`anti-slop`<br>`web-design-guidelines` | Wajib memakai layout responsif penuh tanpa celah samping dan palet `#F97316` / `#111827` (jangan diganti warna lain)[cite: 23, 24, 31]. |
| **Fase 3: Halaman Member (Core Flow)** | `dashboard.html`<br>`layanan.html`<br>`riwayat.html`<br>`profil.html` | `design-taste-frontend`<br>`anti-slop`<br>`web-design-guidelines` | Wajib menampilkan rincian biaya real-time dan memblokir PT jika status gym tidak aktif[cite: 27, 31]. |
| **Fase 4: Panel Admin (Back-Office)** | `/admin/` (modul operasional sesuai role: absensi, member, pegawai, produk, kasir, transaksi, QR, laporan, pengeluaran, pengaturan, payroll, staf) | `obra/superpowers@test-driven-development`<br>`anti-slop` | Validasi transaksi wajib memperbarui masa aktif gym & otomatis menambah bonus +1 bulan gym untuk Paket PT 3/4 bulan[cite: 9, 31]. |
| **Fase 5: E2E Testing & Audit** | Verifikasi 8 Skenario Uji Blueprint & Audit Aturan Bisnis | `webapp-testing`<br>`ponytail`<br>`obra/superpowers@verification-before-completion` | Dilarang menyatakan selesai sebelum 8 skenario uji lulus tanpa console error[cite: 27]. |
| **Fase 6: Dokumentasi & Commit** | `README.md` (Panduan Demo & Akun Uji) & Git Commit | `humanizer`<br>`caveman` | `caveman` hanya untuk ringkasan progres/commit; `humanizer` untuk `README.md`. |

---

## 3. Aturan Eksekusi Bertahap (Sequential Build Protocol)
Jangan men-generate seluruh file proyek sekaligus dalam satu respons[cite: 31]. Eksekusi secara berurutan per fase dan minta konfirmasi pengguna sebelum berpindah fase:

1. **Langkah 1 — `assets/js/tarif.js` & Unit Test Logika:**
   - Implementasikan konstanta `TARIF` dan fungsi murni: `hitungDaftarBaru(n)`, `hitungExtendGym(n, tglExpired, hariIni)`, dan `hitungPT(opsi, n)`[cite: 27, 31].
   - Jalankan pengujian via Node (`node -e ...`) untuk memverifikasi ke-8 simulasi biaya pada Tabel 2.6 Blueprint (termasuk batas tepat 1 bulan, >1 s.d. tepat 3 bulan `+Rp25.000`, dan >3 bulan daftar ulang `Rp250.000`)[cite: 8, 9, 31].
2. **Langkah 2 — `assets/js/app.js` & `assets/css/style.css`:**
   - Bangun inisialisasi `localStorage` dengan akun demo siap pakai:
     1. **Member Aktif** (misal: Rizky Pratama — gym aktif, bisa ambil PT)[cite: 22, 31].
     2. **Member Expired > 1 s.d. 3 Bulan** (untuk uji denda extend `Rp25.000`)[cite: 31].
     3. **Member Expired > 3 Bulan** (misal: Budi Santoso — untuk uji wajib daftar ulang `Rp250.000`)[cite: 23, 31].
     4. **Super Admin** (`admin@maxgym.id` / `admin123`) dengan role `super_admin`.
     5. **Kasir** (`kasir@maxgym.id` / `kasir123`) dengan role `kasir`.
   - Akun member baru dibuat oleh Kasir melalui panel `/admin/`; akun aktif dan dapat login, tetapi proses ini tidak otomatis membuat membership Gym. Jangan menyediakan self-registration publik.
   - Bangun *session/role guard* agar member tidak bisa mengakses `/admin/` dan tamu belum login diarahkan ke halaman yang sesuai.
   - Terapkan CSS mobile-first (lebar penuh tanpa celah samping, bottom navigation responsif, tombol sentuh tinggi `44px`–`46px`, dan palet warna wajib)[cite: 23, 24, 25, 26, 31].
3. **Langkah 3 — `index.html` & `dashboard.html`:**
   - `index.html`: halaman publik khusus login member; jangan menambahkan form daftar mandiri atau menggabungkan login Admin/Kasir ke halaman publik. Informasi harga publik menggunakan sumber tarif yang sudah ada di `layanan.html`; jangan mengubah harga atau formula bisnis[cite: 17, 22, 31].
   - `dashboard.html`: Kartu status Member Gym (`#111827`) dengan sisa hari & progress bar, kartu status PT, carousel banner promo aktif dari tabel `promo`, layanan cepat, dan bottom navigation 4 menu[cite: 22, 24, 26, 31].
4. **Langkah 4 — `layanan.html`, `riwayat.html`, & `profil.html`:**
   - `layanan.html`: Tab **Gym** (sub-tab Daftar Baru / Perpanjang dengan stepper durasi bebas mulai 1 bulan, tanpa memaksa paket) & Tab **Personal Trainer** (pengecekan otomatis status gym aktif; jika tidak aktif tampilkan peringatan dan arahkan ke perpanjang gym)[cite: 22, 27, 31]. Kotak rincian biaya wajib ter-update secara *real-time* sebelum checkout & unggah bukti bayar[cite: 22, 31].
   - `riwayat.html`: Filter `Semua`, `Gym`, `PT`, daftar kode transaksi (`TRX-YYYYMMDD-XXX`), badge status (`Menunggu`, `Disetujui`, `Ditolak`), dan modal detail bukti transaksi[cite: 18, 20, 22, 26, 31].
   - `profil.html`: Tampilan data diri, form ubah password, daftar promo aktif, dan tombol keluar (`Logout`)[cite: 23, 26, 31].
5. **Langkah 5 — `/admin/`:**
   - Halaman login privat untuk Super Admin (`super_admin`) dan Kasir (`kasir`), terpisah dari login Member di `index.html`.
   - Gunakan role `super_admin` dan `kasir`. Hak akses modul mengikuti guard aplikasi; jangan memberi Kasir akses ke modul eksklusif Super Admin.
   - Modul data memakai modal untuk tambah/ubah/hapus. Kasir dapat membuat akun member dengan akses login aktif; akun tersebut tidak otomatis mendapat membership Gym.
   - Panel operasional mencakup absensi pegawai/member, scanner absensi, member, pegawai, produk, kasir, transaksi, QR, laporan, pengeluaran, pengaturan Gym, payroll, dan staf sesuai hak role.
   - Scanner mendukung input USB, kamera, dan unggah gambar. Hasil hanya mencocokkan identitas; staf harus memeriksa lalu memilih **Absen Masuk** atau **Absen Pulang** untuk menyimpan waktu absensi.
   - Pertahankan tiga kategori QR **Penjaga**, **Pegawai**, **Member**, dengan payload berbasis kategori dan ID record (`MAXGYM:<kategori>:<id>`); record QR berada di `localStorage` dan dapat diarsipkan per kategori sebagai ZIP.
   - Sediakan sembilan laporan: Absen Pegawai, Absen Member, Absen Member PT, Data Pegawai, Data Member, Transaksi, Keuangan, Keseluruhan, dan Pencairan - Laporan Akhir. Setiap kartu menyediakan kontrol tanggal; data bertanggal difilter berdasarkan hari yang dipilih, sementara laporan data pegawai/member menampilkan daftar saat ini. Keluaran berupa PDF melalui dialog cetak browser, DOC unduhan, serta CSV ringkasan. Baris pencairan akhir dapat dimasukkan manual.
   - Pengaturan nama Gym, alamat, telepon, email, dan jam operasional dipakai bersama pada footer halaman member dan admin. Struk transaksi dicetak melalui dialog Print bawaan browser.
   - State operasional termasuk akun, session, transaksi, QR, dan pengaturan tersimpan lokal di browser; ini bukan autentikasi, database, atau proses pembayaran produksi.

---

## 4. Checklist Verifikasi Wajib (`verification-before-completion`)
Sebelum menutup setiap fase atau menyatakan proyek selesai, verifikasi seluruh poin berikut:
- [ ] **Akurasi Tarif:** Daftar baru 3 bulan = `Rp600.000` (gratis admin); daftar baru 1 bulan = `Rp250.000`; extend $\le 1$ bln = `Rp200.000/bln`; extend $>1$ s.d. $3$ bln = `+Rp25.000` sekali per transaksi; extend $>3$ bln = `Rp250.000` daftar ulang[cite: 7, 8, 9, 31].
- [ ] **Aturan PT:** PT bulanan = `Rp800.000/bln` (bonus 0); Paket PT 3 bln = `Rp2.400.000` (+1 bln gym); Paket PT 4 bln = `Rp3.000.000` (diskon `Rp200.000` + 1 bln gym)[cite: 8, 31]. Bonus gym baru bertambah setelah Admin menyetujui transaksi[cite: 9, 31].
- [ ] **Ergonomi Responsif:** Tampilan selebar layar penuh (`width: 100%`) dari mobile hingga desktop tanpa horizontal scroll atau celah atas/bawah/samping, bottom bar tidak menutupi tombol aksi terbawah (`padding-bottom` memadai), dan tombol aksi memiliki tinggi $\ge 44\text{px}$[cite: 10, 25, 26, 31].
- [ ] **8 Skenario Uji (Tabel 4.5 Blueprint):** Seluruh 8 alur dari daftar mandiri, login, extend 1 bulan, blokir PT saat gym nonaktif, paket PT 4 bulan, modal bukti transaksi, logout, hingga validasi admin berjalan mulus di browser[cite: 27].

---

## 5. Format Respons Eksekusi AI
Setiap kali AI memulai atau menyelesaikan tugas dalam proyek ini, gunakan format header:
- **Fase Aktif:** `[Fase X - Nama Fase]`
- **Skill Digunakan:** `[Maksimal 3 skill dari matriks]`
- **Status Guardrail:** `[Terkonfirmasi patuh terhadap system_prompt_guardrails_maxgym_mobile.md]`