# MaxGym Mobile

Prototype web responsif untuk pendaftaran dan pengelolaan keanggotaan Gym, layanan Personal Trainer, dan operasional front office Max Gym Performance.

> [!WARNING]
> **Status: demo, belum rilis penuh.** Aplikasi ini berjalan tanpa backend. Data disimpan di `localStorage` browser, bukan database bersama. Jangan gunakan untuk operasional nyata atau data pribadi. Login dan pembayaran demo bukan mekanisme produksi.

## Alur aplikasi

- Member masuk melalui halaman publik `/` (`index.html`). Akun member dibuat oleh Kasir melalui panel `/admin/`; tidak ada pendaftaran akun mandiri publik. Akun yang dibuat Kasir aktif dan dapat langsung login, tetapi tidak mendapat catatan keanggotaan Gym secara otomatis.
- Super Admin dan Kasir masuk terpisah melalui `/admin/`. Hak akses modul mengikuti peran: `super_admin` dapat mengelola seluruh modul, sedangkan `kasir` mengakses operasional front office.
- Tarif dan informasi layanan yang ditampilkan ke publik mengikuti sumber tarif yang sudah ada di `layanan.html`. Task dokumentasi ini tidak mengubah harga atau formula bisnis.
- Member dapat melihat status Gym/PT, menghitung biaya layanan sebelum checkout, melihat transaksi, mengelola profil, dan keluar dari akun.

## Panel admin dan kasir

Panel memakai layout responsif selebar layar. Form tambah/ubah data dibuka sebagai modal; tindakan hapus dan simpan tetap memerlukan aksi pengguna.

- **Akun dan member:** Kasir dapat membuat akun member dengan status akun aktif sehingga member dapat login. Pembuatan akun tidak membuat membership Gym atau memberi masa aktif otomatis.
- **Operasional dan data:** absensi pegawai/member, pengelolaan pegawai, member, produk, transaksi kasir, pengeluaran, payroll, dan data staf tersedia sesuai batas peran.
- **Pemindai absensi:** input scanner USB, kamera (pilih perangkat lalu mulai/hentikan), atau unggah gambar QR. Hasil pemindaian hanya mencocokkan identitas; staf harus memeriksa nama/kategori lalu menekan **Absen Masuk** atau **Absen Pulang**. Waktu absensi dicatat saat aksi disimpan. Kamera dan unggah gambar bergantung pada pustaka QR dari CDN dan izin/dukungan browser.
- **QR:** terdapat kategori stabil **Penjaga**, **Pegawai**, dan **Member**. Payload mengacu pada identitas kategori dan ID record, misalnya `MAXGYM:member:USR-...`. QR tersimpan di browser; tersedia generate ulang dan unduhan arsip ZIP per kategori (gambar PNG dan payload teks).
- **Laporan:** sembilan opsi: Absen Pegawai, Absen Member, Absen Member PT, Data Pegawai, Data Member, Transaksi, Keuangan, Keseluruhan, dan Pencairan - Laporan Akhir. Laporan berbasis tanggal menyediakan keluaran **PDF / Cetak** lewat dialog cetak browser dan **DOC** untuk diunduh. Ringkasan laporan juga dapat diunduh sebagai CSV. Baris pencairan akhir dapat ditambahkan manual.
- **Pengaturan Gym:** nama, alamat, telepon, email, dan jam operasional dapat disunting; informasi yang tersimpan digunakan pada footer halaman member dan admin.
- Struk transaksi memakai dialog Print bawaan browser; hasilnya bergantung pada browser, printer, dan pengaturan cetak.

## Tarif dan aturan layanan

Tarif pada prototipe tidak diubah: Gym reguler Rp200.000 per bulan; biaya admin daftar baru Rp50.000 (gratis untuk daftar baru 3 bulan); biaya daftar ulang setelah lebih dari 3 bulan expired Rp250.000 termasuk bulan pertama. Extend yang terlambat lebih dari 1 sampai dengan 3 bulan dikenai Rp25.000 sekali per transaksi. PT bulanan Rp800.000 per bulan, paket 3 bulan Rp2.400.000, dan paket 4 bulan Rp3.000.000 setelah diskon Rp200.000. Paket PT 3/4 bulan memberi bonus Gym 1 bulan setelah transaksi disetujui. Member harus memiliki Gym aktif untuk mengambil PT.

## Tampilan

- Ponsel: layout memenuhi lebar layar dengan navigasi bawah.
- Tablet mulai 768px: konten disusun dalam dua kolom.
- Desktop mulai 1024px: workspace memenuhi lebar layar tanpa celah samping dan dengan navigasi samping.

## Menjalankan demo

Perlu Python 3 untuk menjalankan server statis. Dari folder project, jalankan:

```bash
python3 -m http.server 8000
```

Buka [halaman login member](http://localhost:8000/) atau [login Super Admin/Kasir](http://localhost:8000/admin/). Gunakan origin dan browser yang sama untuk semua halaman karena state demo dibaca dari `localStorage`.

## Akun demo

| Peran | Email | Password | Skenario |
| --- | --- | --- | --- |
| Member aktif | `rizky@maxgym.id` | `rizky123` | Gym aktif dan akses PT |
| Member expired 1–3 bulan | `nadia@maxgym.id` | `nadia123` | Uji biaya extend Rp25.000 |
| Member expired lebih dari 3 bulan | `budi@maxgym.id` | `budi123` | Uji daftar ulang Rp250.000 |
| Super Admin (`super_admin`) | `admin@maxgym.id` | `admin123` | Akses panel `/admin/` |
| Kasir (`kasir`) | `kasir@maxgym.id` | `kasir123` | Operasional panel `/admin/` dan pembuatan akun member |

## Batas demo

- Akun, session, transaksi, keanggotaan, data panel, pengaturan, dan QR disimpan di `localStorage` perangkat/browser. Data tidak tersinkron antarperangkat atau antarprofil browser; menghapus data situs dapat mereset state demo.
- Password demo disimpan sebagai teks biasa di browser. Role guard dan akun demo bukan autentikasi aman dan tidak melindungi data dari pengguna browser.
- Bukti pembayaran hanya mencatat nama file; file tidak dikirim atau disimpan ke server.
- Tombol pembayaran hanya membuat transaksi demo. Tidak ada uang yang diproses.
- QR, kamera, arsip, dan beberapa keluaran laporan menggunakan pustaka browser/CDN; ketersediaan jaringan, izin kamera, dan dukungan browser dapat memengaruhi hasil.
- Data contoh dan informasi promo bukan data operasional MaxGym.

## Pengujian

Tes aturan tarif, akses peran, penyimpanan lokal, QR, scanner, dan laporan memakai test runner bawaan Node.js:

```bash
node --test tests/*.test.js
```

Demo ini belum mewakili kesiapan rilis. Integrasi backend, autentikasi dan otorisasi server, penyimpanan berkas, serta pembayaran sungguhan masih perlu dibangun sebelum digunakan oleh member atau staf.
