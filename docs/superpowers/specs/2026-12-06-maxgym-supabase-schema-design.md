# Desain Integrasi Backend Supabase MaxGym

## Status dan tujuan

Status: **Disetujui untuk implementasi**.

Mengganti penyimpanan aplikasi dari `localStorage` ke Supabase untuk data yang saat ini digunakan di `assets/js/app.js` dan `assets/js/admin.js`. Tester akan mengisi data sendiri; tidak ada akun demo, data dummy, transaksi contoh, atau seed operasional.

## Pendekatan

1. **Supabase Auth + browser client + RLS/RPC + Edge Functions (dipilih):** sesuai situs statis yang sudah memakai Vanilla JS. Browser menggunakan publishable key dan Supabase Auth; RLS membatasi query; RPC menjalankan perubahan multi-tabel atomik; Edge Functions menjalankan tindakan yang memerlukan hak istimewa.
2. **Server Node/Express terpisah:** kontrol backend lebih terpusat, tetapi menambah server, hosting, secrets, dan operasi yang tidak ada pada aplikasi statis sekarang.
3. **SQL saja dengan aplikasi tetap memakai `localStorage`:** cepat untuk menyiapkan tabel, tetapi tidak menyelesaikan permintaan backend atau memberi website akses ke data Supabase.

Alasan: pendekatan 1 menghindari infrastruktur server tersendiri sambil menjaga akses data di RLS dan tindakan khusus di server-side Supabase. Pengguna memilih Supabase Auth, lingkup backend penuh, dan menyetujui rancangan ini.

## Sasaran

- Tabel PostgreSQL ter-normalisasi, foreign key, constraint, index, helper role, RLS, dan RPC bisnis.
- Supabase Auth menggantikan pemeriksaan password demo. Password tidak disimpan dalam schema aplikasi.
- Login member/admin, profil, pendaftaran member oleh kasir, transaksi Gym/PT, persetujuan transaksi, membership, promosi, POS produk, stok, absensi, QR, pengeluaran, payroll, laporan, pengaturan Gym, dan footer menggunakan backend.
- Semua role awal dan tabel bisnis kosong. Tidak ada akun `auth.users` dibuat oleh migration.
- UX dan tarif tetap mengikuti fungsi/aturan yang sudah ada; server menjadi otoritas validasi transaksi.

## Data yang akan dimodelkan

- `user_profiles` terhubung ke `auth.users`, berisi profil, role (`member`, `kasir`, `super_admin`), dan status akun. `legacy_id` opsional dipakai hanya untuk pemetaan QR/impor sementara.
- `gym_memberships`, `pt_memberships`, `service_transactions`, `promotions`.
- `employees`, `staff_accounts`, `employee_attendance`, `member_attendance`, `guard_attendance`.
- `products`, `sales`, `sale_items`, `expenses`, `payroll`.
- `gym_settings` (satu profil Gym), `qr_codes` (kategori Penjaga/Pegawai/Member), dan `payout_report_rows`. Laporan dibangun dari query/view; tidak dibuat tabel duplikat untuk laporan yang dihitung.
- UUID menjadi PK database. Tidak ada password atau service-role secret pada tabel aplikasi/browser.

## Aturan aplikasi yang dipertahankan

- Satu akun Auth memiliki satu role aplikasi. `employees` adalah data pegawai terpisah dari akun login; `staff_accounts` menautkan akun Super Admin/Kasir ke daftar petugas, dan tidak menambahkan role aplikasi ketiga. QR Penjaga merujuk `staff_accounts`.
- Data Gym menyimpan satu membership terkini per member; transaksi layanan menjadi riwayat pembelian. Perpanjangan memperbarui tanggal/status membership yang sama seperti implementasi sekarang. Data PT tetap berupa record per transaksi yang disetujui.
- Transaksi layanan memakai status `menunggu`, `disetujui`, atau `ditolak`; hanya persetujuan yang mengubah membership/PT. Belum ada cancel, refund, partial payment, atau payment gateway.
- Absensi per orang per tanggal memiliki satu jam masuk dan satu jam pulang; duplikasi dan pulang tanpa masuk ditolak oleh RPC. Absensi manual juga dibuat oleh RPC agar tanggal/jam berasal dari server.
- Absensi member menyimpan jenis `gym` atau `pt` agar dua laporan terpisah yang sudah ada tetap tersedia; pemindaian QR default ke `gym`, sedangkan absensi manual dapat memilih jenisnya.
- Tanggal bisnis menggunakan timezone `Asia/Jakarta` (WIB, UTC+7), sesuai lokasi Gym di Sukabumi, Jawa Barat; ini mencegah tanggal absensi/transaksi bergantung pada timezone server/browser.
- POS menurunkan stok saat checkout dalam satu transaksi atomik. Belum ada reservasi stok, pajak, diskon kasir, void/refund, atau stok negatif.
- Payroll dicatat manual per pegawai/periode dengan gaji pokok, bonus, dan status bayar; belum ada formula komisi, potongan, atau kalkulasi dari jam absensi.
- Promosi saat ini bersifat informasi: rentang tanggal/status aktif ditampilkan, tetapi belum diterapkan sebagai potongan transaksi. `nilai_diskon` tidak mengubah harga.
- Harga Gym/PT dan kebijakan daftar/extend/bonus mengikuti `assets/js/tarif.js`; implementasi backend menyediakan penghitungan/validasi transaksinya dengan hasil yang sama, bukan menetapkan aturan baru.

## Batas akses

- RLS aktif di semua tabel yang dapat diakses dari client; gunakan `auth.uid()` dan fungsi helper `SECURITY DEFINER` dengan `search_path` yang aman.
- Member hanya membaca/mengubah data profilnya pada kolom yang diperbolehkan dan membaca membership, paket PT, transaksi, serta absensinya.
- Kasir dapat membuat akun member melalui Edge Function yang memvalidasi JWT/role sebelum memakai service-role secret; kasir tidak dapat membuat role admin atau mengakses pegawai, akun petugas, maupun payroll.
- Super Admin mengelola semua modul dan role staf.
- Perubahan transaksi yang berdampak pada membership, absensi masuk/pulang, dan checkout stok dilakukan atomik lewat RPC dengan validasi status/duplikasi.
- Role tidak dapat diubah lewat update profil mandiri. Super Admin pertama diberikan secara manual melalui SQL Editor/dashboard tepercaya setelah Auth user dibuat.

## Frontend dan tindakan backend

- Tambah modul client Supabase dan ganti fungsi baca/tulis `localStorage` dengan query/RPC per domain; localStorage hanya dipakai Supabase Auth untuk sesi sesuai konfigurasi SDK.
- Buat Edge Function untuk pendaftaran member oleh kasir (Auth user + profile dalam satu alur terkontrol) dan pengelolaan akun staf yang hanya boleh dipanggil Super Admin.
- Buat RPC untuk membuat/menyetujui transaksi layanan, mencatat absensi scan, dan menyelesaikan penjualan produk beserta stok secara atomik.
- Login member publik tetap tersedia; pendaftaran mandiri tetap dihapus. Admin dan Kasir login terpisah di `/admin/`.
- File bukti bayar saat ini hanya nama file; penyimpanan objek tidak ditambahkan tanpa kebutuhan terpisah. Pembayaran tetap simulasi, bukan gateway sungguhan.

## Penghapusan data demo

- Hapus seed data dan akun contoh dari aplikasi; keadaan awal semua tabel kosong dan UI menampilkan empty state.
- Jangan mengimpor nilai `localStorage` demo. Tester mengisi data melalui UI/backend.
- Pertahankan definisi tarif dan perhitungan bisnis; hanya data contoh yang dihilangkan.

## Dependensi dan hal yang perlu disiapkan

- Supabase project, Project URL, dan publishable/anon key lokal. Key tersebut tidak perlu ditempel ke chat.
- Supabase Auth diaktifkan, public signup dimatikan, URL redirect login dikonfigurasi.
- Deploy Edge Functions; `SUPABASE_SERVICE_ROLE_KEY` disetel sebagai secret fungsi saja, tidak pernah menjadi file frontend atau SQL publik.
- Akun Auth pertama dibuat melalui dashboard/invite; setelah itu role `super_admin` dipasang lewat langkah bootstrap manual yang akan didokumentasikan.
- Tanpa akses ke project Supabase milik pengguna, saya dapat memvalidasi SQL lokal dan test aplikasi, tetapi tidak dapat menjalankan migration/deploy function ke project atau melakukan smoke test autentikasi nyata.

## Bukan sasaran

- Payment gateway dan pemrosesan uang.
- Penyimpanan upload bukti bayar atau berkas QR ke Supabase Storage.
- Memindahkan data demo/localStorage lama.
- Mengubah formula harga atau menambah paket/biaya baru.

## Hasil akhir yang direncanakan

- Migration SQL untuk schema, constraint, helper functions, RLS, views/RPC, dan tanpa data awal.
- Supabase Edge Functions untuk tindakan akun privileged.
- Frontend Vanilla JS menggunakan Supabase untuk seluruh alur aplikasi dan tanpa seeded demo data.
- Dokumentasi langkah konfigurasi lokal/deploy; secrets tidak dikomit.

## Keputusan implementasi sementara

Pertanyaan builder tentang lifecycle membership, transaksi, scan, stok/POS, payroll, dan promosi diselesaikan dengan mempertahankan perilaku yang sudah ada pada fungsi website saat ini sebagaimana dirinci di atas; karena itu tidak memerlukan aturan bisnis baru dari pengguna. Rincian implementasi yang tidak mengubah perilaku tersebut (nama indeks, struktur internal Edge Function, dan bentuk query read-only) diserahkan kepada builder.
