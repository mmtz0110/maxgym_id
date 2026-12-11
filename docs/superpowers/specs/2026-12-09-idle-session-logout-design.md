# Logout Otomatis Saat Tab Tidak Aktif

## Intent
Logout akun setelah tidak ada tab aplikasi 3DGYM yang terlihat selama satu jam, agar sesi tidak tertinggal terbuka. Tab aplikasi yang tetap terlihat dianggap aktif walaupun tidak ada klik atau ketikan.

## Goals
- Terapkan perilaku yang sama pada halaman member dan admin yang memakai sesi Supabase.
- Pertahankan sesi selama setidaknya satu tab aplikasi terlihat, termasuk saat pengguna berpindah antar-tab aplikasi.
- Logout melalui Supabase setelah semua tab aplikasi tersembunyi selama 60 menit; saat browser ditutup, periksa batas waktu saat aplikasi dibuka kembali.
- Arahkan halaman terlindungi ke halaman login sesuai area member atau admin setelah sesi berakhir.
- Saat halaman terlindungi dipulihkan melalui tombol Back/forward browser, validasi ulang sesi Supabase dan arahkan ke login jika pengguna sudah logout.

## Non-goals dan anti-goals
- Tidak mengubah akses/menu Kasir dan Super Admin.
- Tidak menambahkan antrean penyimpanan offline.
- Tidak menganggap tab yang terlihat sebagai tidak aktif hanya karena mouse/keyboard diam.
- Tidak mengubah masa berlaku token atau menambahkan pelacakan sesi di server/database.

## Constraints
- Supabase saat ini menyimpan sesi dan memperbarui token otomatis.
- Aktivitas visibilitas perlu disinkronkan antar-tab agar tab latar belakang tidak memutus sesi ketika tab aplikasi lain tetap terlihat.
- Halaman dari back-forward cache dapat menampilkan DOM lama; periksa ulang sesi pada `pageshow` yang dipulihkan sebelum mengizinkan pengguna melanjutkan.
- Browser yang ditutup tidak dapat menjalankan permintaan logout pada saat itu; sesi dibersihkan ketika aplikasi dibuka lagi setelah satu jam berlalu. Ini adalah perilaku sisi browser, bukan pencabutan token server secara langsung.

## Approaches
1. **Pelacakan sisi browser yang dibagi antar-tab (dipilih):** simpan waktu heartbeat tab aplikasi yang terlihat, cek batas satu jam saat timer berjalan dan saat tab kembali terlihat, lalu panggil logout Supabase. Ini memenuhi aturan tab utama tetap aktif tanpa mengubah backend.
2. **Kedaluwarsa idle yang ditegakkan server:** catat aktivitas dan tolak sesi idle pada setiap jalur API/database. Ini lebih kuat, tetapi jauh lebih luas dan tidak diperlukan untuk perilaku logout browser yang diminta sekarang.

## Calls untuk implementasi
- Satu tab aplikasi 3DGYM yang terlihat menjaga sesi aktif; aktivitas input pengguna tidak diwajibkan.
- Jika semua tab aplikasi tersembunyi atau browser ditutup, hitung satu jam dari heartbeat terakhir tab terlihat.
- Terapkan ke halaman aplikasi member dan admin; login tetap memakai alur Supabase yang sudah ada. Halaman terlindungi yang dipulihkan melalui browser history wajib memeriksa sesi sebelum dipakai kembali.
- Gunakan pengujian dengan waktu/heartbeat yang dikontrol agar batas 60 menit dan koordinasi lintas-tab terverifikasi tanpa menunggu satu jam sungguhan.
