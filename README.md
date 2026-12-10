# MaxGym Mobile

Aplikasi web responsif untuk pengelolaan keanggotaan Max Gym Performance. Aplikasi menggunakan Supabase Auth dan database Supabase untuk data operasional, dengan API serverless Vercel untuk tindakan administratif yang membutuhkan hak akses khusus.

> [!IMPORTANT]
> Aplikasi sudah terhubung ke backend untuk autentikasi dan pencatatan transaksi operasional, tetapi **belum terhubung ke payment gateway**. Pembayaran transfer masih diverifikasi petugas, dan bukti transfer belum diunggah atau disimpan sebagai file: aplikasi hanya mencatat nama file yang dipilih. Jangan menganggap transaksi berstatus disetujui sebagai konfirmasi pembayaran otomatis dari bank atau penyedia pembayaran.

## Fitur

**Member**

- Login dengan Supabase Auth dan melihat profil serta status keanggotaan Gym dan Personal Trainer.
- Membeli atau memperpanjang layanan Gym dan Personal Trainer, dengan tarif dihitung oleh operasi database.
- Melihat status dan riwayat transaksi, memperbarui profil, mengganti password, dan keluar dari akun.

**Admin dan operasional**

- Mengelola member dan petugas dengan peran `kasir` dan `super_admin`.
- Meninjau transaksi member dan memproses transaksi di kasir.
- Mengelola pegawai, absensi, produk dan penjualan, pengeluaran, payroll, pengaturan gym, QR, dan laporan.

Data akun dan operasional pada alur aplikasi tersimpan di Supabase, bukan di penyimpanan demo `localStorage`. Transaksi layanan dibuat dan diberi harga oleh fungsi database; transaksi transfer menunggu pemeriksaan petugas sebelum layanan atau keanggotaan diperbarui.

Tarif yang diterapkan mencakup Gym Rp200.000 per bulan, biaya pendaftaran Rp50.000 (gratis untuk pendaftaran 3 bulan), biaya perpanjangan Rp25.000 sesuai masa keterlambatan, daftar ulang Rp250.000, dan Personal Trainer Rp800.000 per bulan. Paket PT 4 bulan mendapat diskon Rp200.000; bonus masa Gym mengikuti aturan paket yang diterapkan database.

## Teknologi

- HTML, CSS, JavaScript, Bootstrap 5
- Supabase Auth dan PostgreSQL
- Supabase JavaScript client
- Vercel Functions pada direktori `api/`
- Node.js built-in test runner

## Konfigurasi dan deployment

1. Buat proyek Supabase dan siapkan tabel, kebijakan akses database, serta fungsi/RPC bisnis yang digunakan aplikasi, termasuk pembuatan transaksi, persetujuan transaksi, absensi, kasir, dan manajemen petugas.
2. Atur URL dan publishable key Supabase di `assets/js/supabase-config.js`. Publishable key memang digunakan oleh browser; jangan masukkan secret key ke berkas frontend.
3. Tambahkan environment variables berikut pada Vercel untuk API server:

   | Variable | Kegunaan |
   | --- | --- |
   | `SUPABASE_URL` | URL proyek Supabase |
   | `SUPABASE_PUBLISHABLE_KEY` | Kunci publishable Supabase |
   | `SUPABASE_SECRET_KEY` | Kunci rahasia server untuk operasi administratif |
   | `RESEND_API_KEY` | Kunci API Resend untuk mengirim struk pesanan tamu |
   | `RECEIPT_EMAIL_FROM` | Alamat pengirim terverifikasi untuk email struk |

   Simpan `SUPABASE_SECRET_KEY` dan `RESEND_API_KEY` sebagai secret environment variables di Vercel; jangan publikasikan nilainya atau masukkan ke konfigurasi browser. Pastikan domain/alamat pada `RECEIPT_EMAIL_FROM` telah diverifikasi di Resend.
4. Sebelum menerima pembayaran QRIS, ganti `assets/images/3dgym-payment-qr-placeholder.svg` di `produk.html` dengan gambar QRIS merchant resmi 3DGYM dan perbarui teks alternatif/catatan placeholder sesuai. Kasir tetap harus memeriksa pembayaran pada catatan merchant sebelum menyetujui pesanan.
5. Deploy repositori ke Vercel. Endpoint server tersedia di `/api/create-member`, `/api/manage-member`, `/api/manage-staff`, dan `/api/send-product-receipt`. Struk email pesanan tamu dikirim ke alamat yang tersimpan pada pesanan setelah kasir menyetujuinya; kegagalan email tidak membatalkan persetujuan penjualan. Untuk menjalankan aplikasi dan API routes secara lokal, gunakan `npx vercel dev` setelah environment variables tersedia. Siapkan akun awal `super_admin` melalui proses provisioning yang aman sebelum memberikan akses operasional.

**Catatan setup:** migration SQL dan skrip provisioning database harus diterapkan ke proyek Supabase yang dituju sebelum seluruh fitur backend dapat berjalan. Repository ini menyediakan berkas migration pada `supabase/migrations/`; jalankan migration tersebut melalui alur migration Supabase CLI atau dashboard SQL editor proyek yang tepat, secara berurutan. Setelah migration foto member diterapkan, pastikan bucket pribadi `profile_images` tetap bersifat private dan migration `20261210004000_member_profile_images.sql` serta forward migration `20261210005000_member_profile_image_upsert.sql` telah diterapkan. Migration foto hanya mengatur bucket dan policy; hak akses tabel `storage.objects` serta RLS dikelola Supabase dan tidak perlu diubah dengan `GRANT` atau `ALTER TABLE`. Jangan menganggap migration sudah berjalan pada proyek remote hanya karena berkasnya ada di repository.

## Bukti dan pemrosesan pembayaran

- Metode yang tersedia di checkout adalah transfer bank dan tunai di kasir.
- Transaksi layanan disimpan di database dan dapat menunggu validasi, disetujui, atau ditolak oleh petugas sesuai alur aplikasi.
- Pesanan produk tamu dapat dibayar tunai atau QRIS; kasir memverifikasi QRIS secara manual. Struk email dikirim setelah pesanan disetujui, menggunakan alamat email dan rincian produk yang tersimpan di database.
- Untuk transfer, aplikasi hanya menyimpan nama file bukti pada catatan transaksi. Berkas gambar/PDF tidak dikirim ke Supabase Storage maupun backend.
- Tidak ada integrasi Midtrans, Xendit, Stripe, atau payment gateway lain; aplikasi tidak menagih atau memverifikasi uang secara otomatis.

## Struktur proyek

| Path | Keterangan |
| --- | --- |
| `index.html`, `dashboard.html`, `layanan.html`, `riwayat.html`, `profil.html` | Halaman member |
| `admin/` | Halaman dashboard dan login admin |
| `assets/js/` dan `assets/css/` | Logika frontend, akses Supabase, tarif, dan tampilan |
| `api/` | Vercel Functions dan pemeriksaan autentikasi/otorisasi server |
| `tests/` | Pengujian unit dan integrasi logika aplikasi |

## Pengujian

Jalankan pengujian tingkat atas dengan Node.js:

```bash
node --test tests/*.test.js
```

Kredensial backend dan data operasional tidak disediakan sebagai akun demo di repository ini. Gunakan proyek Supabase dan akun yang dikelola secara aman untuk pengujian.
