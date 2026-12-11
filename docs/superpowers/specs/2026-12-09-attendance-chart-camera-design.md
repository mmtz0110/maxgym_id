# Rancangan: Grafik Kehadiran Garis dan Kamera Scanner

## Tujuan

Memudahkan admin membaca tren kehadiran mingguan dan memindai QR dengan kamera belakang perangkat, tanpa menambah dependensi.

## Cakupan

- Ganti grafik batang kehadiran pegawai dan member dengan diagram garis SVG; tampilkan titik data serta label hari dan jumlah di grid HTML responsif agar tetap terbaca di layar kecil.
- Pilih kamera belakang sebagai pilihan awal bila tersedia; pertahankan dropdown agar admin dapat memilih kamera lain.
- Tambahkan toggle mirror preview kamera, default mati; mirror hanya mengubah tampilan video dan tidak mengubah aliran yang dipakai decoder QR.
- Pertahankan format data kehadiran, tindakan scan, dan alur penyimpanan absensi yang ada.

## Bukan tujuan

- Tidak menambah pustaka grafik atau scanner.
- Tidak mengubah alur QR/absensi atau menduplikasi pemrosesan video untuk mirror.
- Tidak mengubah aturan pencatatan absensi atau memilih kamera depan sebagai fallback bila tidak ada kamera belakang.

## Pendekatan

SVG inline dipilih untuk garis grafik karena proyek telah merender visual tanpa dependensi tambahan dan kedua seri berbagi struktur data mingguan yang sama. Label hari dan jumlah memakai grid HTML agar ukuran teks tidak ikut mengecil bersama viewBox SVG di layar kecil; shade oranye garis dipilih agar kontras grafik tetap minimal 3:1 pada tema terang dan gelap. Kamera belakang diprioritaskan dengan mendeteksi label perangkat; jika label tidak mengungkapkan kamera belakang, urutan dan pilihan kamera tetap aman dengan mempertahankan kamera pertama sebagai fallback. Admin tetap dapat memilih perangkat secara manual. Toggle mirror default mati hanya mengubah transformasi visual video pratinjau; decoder QR tetap menerima sumber kamera tanpa transformasi.

## Validasi

Tambahkan tes untuk markup diagram garis, pemilihan kamera belakang/fallback, dan toggle mirror preview; jalankan tes admin terfokus dan suite penuh. Verifikasi layout chart di tema terang/gelap serta lebar mobile bila browser tersedia. Kamera fisik perlu diuji pada perangkat pengguna karena lingkungan ini tidak menyediakan kamera admin yang terautentikasi.
