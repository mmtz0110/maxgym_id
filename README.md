# MaxGym Mobile

Prototype web responsif untuk pendaftaran member, pengelolaan keanggotaan gym, layanan Personal Trainer, dan validasi front office Max Gym Performance.

> [!WARNING]
> **Status: demo, belum rilis penuh.** Aplikasi ini dibuat untuk mencoba alur dan tampilan di browser. Belum ada backend, database, autentikasi aman, penyimpanan bukti pembayaran, atau pemrosesan pembayaran sungguhan. Jangan gunakan untuk operasional maupun data pribadi.

## Tentang aplikasi

MaxGym Mobile menggambarkan alur mandiri member dan kasir dalam satu antarmuka. Semua halaman menggunakan HTML, CSS, JavaScript, dan Bootstrap 5.

Member dapat:

- Mendaftar dan melihat status keanggotaan Gym serta Personal Trainer.
- Menghitung biaya pendaftaran, perpanjangan Gym, dan layanan PT sebelum checkout.
- Mengirim transaksi demo dan melihat status serta rincian di riwayat.
- Memperbarui profil, mengganti password demo, dan keluar dari akun.

Admin atau kasir dapat:

- Menyetujui atau menolak pendaftaran dan transaksi.
- Memproses perpanjangan member di kasir.
- Mencari member serta mengelola informasi yang tampil di beranda.

Syarat PT dan harga mengikuti aturan pada prototype: gym harus aktif untuk memilih PT; PT bulanan Rp800.000 per bulan; paket 3 bulan Rp2.400.000; paket 4 bulan Rp3.000.000 setelah diskon Rp200.000. Bonus gym paket PT baru diberikan setelah admin menyetujui transaksi.

## Tampilan

- Ponsel: shell memenuhi lebar layar dengan navigasi bawah.
- Tablet mulai 768px: konten disusun dalam dua kolom.
- Desktop mulai 1024px: workspace memenuhi lebar layar tanpa celah samping dan dengan navigasi samping.

## Menjalankan demo

Perlu Python 3 untuk menjalankan server statis. Dari folder project, jalankan:

```bash
python3 -m http.server 8000
```

Buka [halaman member](http://localhost:8000/index.html) untuk login atau pendaftaran publik. Buka [halaman login admin](http://localhost:8000/admin/) secara terpisah untuk operasional admin atau kasir. Gunakan origin dan browser yang sama untuk semua halaman karena state demo disimpan di `localStorage`.

## Akun demo

| Peran | Email | Password | Skenario |
| --- | --- | --- | --- |
| Member aktif | `rizky@maxgym.id` | `rizky123` | Gym aktif dan akses PT |
| Member expired 1-3 bulan | `nadia@maxgym.id` | `nadia123` | Uji biaya extend Rp25.000 |
| Member expired lebih dari 3 bulan | `budi@maxgym.id` | `budi123` | Uji daftar ulang Rp250.000 |
| Admin | `admin@maxgym.id` | `admin123` | Validasi dan kelola data melalui `/admin/` |
| Kasir | `kasir@maxgym.id` | `kasir123` | Operasional kasir melalui `/admin/` |

Struk transaksi dapat dicetak dari panel admin dengan tombol cetak. Cetak menggunakan dialog Print bawaan browser; hasil bergantung pada dukungan printer dan pengaturan browser.

## Batas demo

- Data akun, transaksi, keanggotaan, dan informasi disimpan di `localStorage` perangkat. Menghapus data situs akan mereset state demo.
- Password demo disimpan sebagai teks biasa di browser. Mekanisme ini bukan autentikasi produksi.
- Bukti pembayaran hanya mencatat nama file; file tidak dikirim atau disimpan ke server.
- Tombol pembayaran hanya membuat transaksi demo. Tidak ada uang yang diproses.
- Data contoh dan informasi promo bukan data operasional MaxGym.

## Pengujian

Tes aturan tarif dan alur data lokal memakai test runner bawaan Node.js:

```bash
node --test tests/*.test.js
```

Demo ini belum mewakili kesiapan rilis. Integrasi backend, keamanan akun, penyimpanan berkas, dan pembayaran masih perlu dibangun sebelum digunakan oleh member atau staf.# maxgym_id
