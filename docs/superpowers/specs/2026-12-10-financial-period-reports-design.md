# Desain: Periode dan Laporan Keuangan

## Tujuan

Memudahkan admin membuat dan meninjau semua jenis laporan untuk periode harian,
mingguan, atau bulanan, serta menyediakan laporan keuangan yang mudah dibaca
dan dicetak seperti contoh pengguna.

## Cakupan

- Masing-masing dari 10 kartu laporan memiliki kontrol periode sendiri:
  harian, mingguan, atau bulanan, beserta tanggal/bulan acuan.
- Mingguan berarti Senin sampai Minggu. Periode yang sama digunakan pada
  preview dan semua format ekspor.
- Laporan aktivitas/transaksi memakai tanggal aktivitas/transaksi; laporan
  pegawai dan member memakai tanggal bergabung; laporan pencairan memakai
  tanggal pencairan.
- Untuk laporan gaji, pilihan harian/mingguan memakai tanggal dibayar dan hanya
  menampilkan gaji yang telah dibayar; pilihan bulanan memakai periode gaji
  dan menampilkan semua catatan termasuk yang belum dibayar.
- Laporan keuangan menampilkan periode terpilih dan waktu cetak, kemudian
  bagian pemasukan penjualan lunas, pengeluaran operasional, gaji pegawai,
  dan ringkasan pemasukan/pengeluaran/gaji/laba bersih. Bagian tanpa data
  menampilkan “Tidak ada data” dan total nol.
- Ekspor PDF/cetak, DOC, dan CSV tetap tersedia dan menggunakan periode
  terpilih.

## Bukan Cakupan

- Tidak mengubah alur pencatatan transaksi, pengeluaran, maupun penggajian.
- Tidak mengubah perhitungan pajak/diskon atau membuat kategori akuntansi baru
  bila data tersebut belum tersedia.
- Tidak menggabungkan kontrol periode semua kartu menjadi filter global.

## Pendekatan

1. **Kontrol periode per kartu (dipilih):** setiap laporan dapat ditinjau dan
   diekspor secara independen; paling sesuai dengan UI kartu laporan yang ada.
2. **Kontrol global:** satu pilihan mengubah semua laporan sekaligus, tetapi
   mengikat laporan yang berbeda kebutuhan tanggalnya dan mengurangi
   independensi tiap ekspor.

## Keputusan dan asumsi

- Periode bawaan adalah bulanan untuk laporan keuangan dan harian untuk
  laporan lain, mengikuti bentuk kontrol yang saat ini sudah tersedia.
- Tanggal acuan mingguan berada di dalam minggu Senin–Minggu yang dipilih.
- Pemasukan mencakup hanya penjualan/transaksi lunas. Gaji pada ringkasan
  keuangan hanya menghitung penggajian yang dibayar di dalam periode.
- Bagian “PPN / Pajak / Diskon” menampilkan nol jika sumber data tidak
  menyediakan nilai yang dapat diandalkan.
- Waktu cetak menggunakan waktu lokal Indonesia dan nama pengguna admin yang
  sedang masuk.
- Desain visual mengikuti komponen admin yang sudah ada; preview dan ekspor
  harus tetap aman terhadap teks dari data.

## Implementasi

Bangun dari report builder, renderer preview/ekspor, dan kartu laporan yang
telah ada di `assets/js/admin.js`, tambahkan styling seperlunya di
`assets/css/admin.css`, dan perluas tes laporan di `tests/admin.test.js`.
Validasi dengan suite tes Node yang relevan. Tidak ada perubahan skema database
yang direncanakan.

Alasan visual: hierarki judul dan bagian mengikuti urutan isi laporan resmi,
tabel beraturan menjaga angka mudah dibandingkan, dan pembungkus preview tetap
membatasi tabel multi-kolom pada layar kecil tanpa mengubah struktur cetak.
