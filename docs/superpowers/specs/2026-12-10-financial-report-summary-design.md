# Desain: Ringkasan Kinerja Keuangan

## Tujuan

Menambahkan ringkasan cepat pada laporan keuangan agar admin dapat membaca
pendapatan, transaksi, metode pembayaran, pengeluaran, dan laba untuk periode
yang sedang dipilih tanpa kehilangan rincian statement yang sudah ada.

## Desain

Tambahkan blok setelah tabel pengeluaran dan sebelum tabel gaji, berisi:

- Judul laporan menyesuaikan periode: harian, mingguan, atau bulanan.
- Total pendapatan, jumlah transaksi unik, dan rata-rata pendapatan per transaksi.
- Jumlah transaksi dan total nominal untuk Tunai, Kartu, Transfer, QRIS, serta
  Gesek Tunai. QRIS dan Gesek Tunai tetap menjadi baris terpisah.
- Total pengeluaran operasional, jumlah catatan pengeluaran, dan rata-rata per
  catatan.
- Laba bersih mengikuti definisi laporan saat ini: pendapatan dikurangi
  pengeluaran operasional dan gaji lunas.

Ringkasan dicetak pada preview, PDF/cetak, DOC, dan CSV memakai periode serta
data yang sama dengan laporan. Hitungan transaksi memakai ID transaksi unik,
bukan jumlah item transaksi. Bila suatu metode atau bagian kosong, tampilkan
nilai nol. Data tahun berdiri tidak ditambahkan karena belum tersedia di
pengaturan gym, sehingga tidak ada fakta yang dikarang.

## Cakupan dan batasan

- Tidak mengganti atau menghapus tabel pemasukan, pengeluaran, gaji, dan
  ringkasan laporan yang sudah ada.
- Tidak mengubah sumber transaksi, metode pembayaran, atau perhitungan
  akuntansi yang sudah disepakati.
- Tidak menambah kolom atau tabel database.
- Ringkasan memakai metode pembayaran asli; tidak mengelompokkan QRIS atau
  Gesek Tunai ke Kartu.

## Pendekatan

1. **Menambah blok ringkasan pada statement yang ada (dipilih):** mempertahankan
   detail yang sudah diminta dan menambahkan metrik dari periode aktif.
2. **Mengganti statement dengan tampilan ringkas seperti gambar:** lebih pendek,
   tetapi menghilangkan rincian pengeluaran dan gaji yang sudah tersedia.

Pendekatan pertama dipilih karena permintaan adalah tambahan kecil dan laporan
detail sebelumnya tetap dibutuhkan. Identitas visual menggunakan judul yang
mengikuti periode, tabel berbaris agar nilai transaksi mudah dibandingkan, dan
hierarki section yang konsisten dengan statement 3D Gym.
