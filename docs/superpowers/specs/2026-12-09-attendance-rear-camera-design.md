# Rancangan: Prioritas Kamera Belakang untuk Scanner Absensi

## Tujuan

Memudahkan pemindaian QR dengan mengutamakan kamera belakang perangkat saat tersedia.

## Cakupan dan batasan

- Urutkan kamera yang labelnya menunjukkan kamera belakang sebelum perangkat lain dan pilih opsi pertama sebagai default.
- Pertahankan dropdown untuk pemilihan manual, termasuk kamera depan.
- Jika label tidak menunjukkan kamera belakang, pertahankan kamera pertama dari daftar sebagai fallback.
- Tambahkan toggle mirror preview yang default mati dan hanya mengubah tampilan video.
- Jangan mengubah stream input decoder, alur QR/absensi, atau menambah dependensi.

## Pendekatan

Gunakan metadata kamera dari `Html5Qrcode.getCameras()` dan deteksi istilah `back`, `rear`, `environment`, atau `belakang` tanpa membedakan kapitalisasi. Pindahkan perangkat yang cocok ke awal pilihan; kode scanner tetap memakai ID kamera yang dipilih. Kontrol mirror berupa checkbox berlabel dengan status awal mati yang mengaktifkan kelas CSS pada preview video saja; decoding QR tetap berjalan terhadap stream asli.

## Validasi

Tes prioritas kamera belakang, fallback urutan asli bila tidak ada label belakang, kondisi daftar kosong, serta toggle kelas mirror yang tidak mengubah kamera ID yang dipakai scanner. Jalankan suite admin dan seluruh suite. Pemindaian kamera fisik perlu diverifikasi pada perangkat yang memiliki kamera dan izin aktif.
