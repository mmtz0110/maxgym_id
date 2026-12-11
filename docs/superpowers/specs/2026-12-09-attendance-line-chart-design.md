# Rancangan: Grafik Garis Kehadiran

## Tujuan

Membuat tren kehadiran pegawai dan member selama tujuh hari lebih mudah dibaca sebagai diagram garis.

## Cakupan dan batasan

- Ganti batang kehadiran pada dashboard dengan diagram garis SVG yang responsif.
- Tampilkan tujuh titik data harian serta label hari dan jumlah kehadiran yang tetap terbaca di layar kecil, dengan nama aksesibel dari grafik.
- Pertahankan data, rentang tujuh hari, ringkasan total, tema terang/gelap, dan tanpa dependensi baru.
- Tidak mengubah grafik atau visualisasi lain.

## Pendekatan

Gunakan SVG inline yang dibangun dari seri kehadiran mingguan yang sudah ada. SVG tidak menambah dependensi; label HTML dalam grid responsif menjaga informasi terbaca tanpa ikut mengecil bersama viewBox SVG, dan teks aksesibel menjaga data tersedia tanpa mengandalkan bentuk garis saja. Pilih shade oranye yang lebih gelap untuk garis dan titik agar kontras grafik tetap minimal 3:1 pada tema terang maupun gelap.

## Validasi

Tes markup grafik untuk seri tujuh hari termasuk nilai nol dan nilai sama. Jalankan suite admin dan seluruh suite; verifikasi styling tema terang/gelap dan tata letak mobile dari CSS.
