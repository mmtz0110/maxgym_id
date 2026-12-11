# Mode Gelap Admin dan Status Setelah Logout

## Intent
Membuat panel admin mendukung mode gelap sesuai referensi 3DGYM dan memastikan admin yang sudah logout tidak kembali melihat dashboard seolah masih login saat menekan tombol Back browser.

## Goals
- Sediakan toggle tema Gelap/Terang di panel admin, dengan mode gelap bernuansa charcoal, garis batas abu-biru, dan aksen oranye mengikuti screenshot referensi.
- Simpan pilihan tema di browser agar tetap konsisten saat halaman admin dibuka lagi.
- Setelah logout, arahkan admin ke halaman login admin dan tampilkan pesan “Anda telah logout” serta “Lakukan login terlebih dahulu”.
- Gunakan navigasi pengganti riwayat untuk logout agar entri dashboard tidak tertinggal sebagai halaman sebelumnya.
- Pada halaman dashboard terlindungi yang dipulihkan dari browser history/cache, validasi sesi sebelum membiarkan kontennya digunakan; jika sesi tidak ada, arahkan ke login dengan pesan logout.

## Non-goals dan anti-goals
- Tidak mengubah autentikasi Supabase atau masa berlaku token.
- Tidak mengubah hak akses peran Kasir/Super Admin, fitur offline, grafik, jam header, maupun pilihan jabatan pegawai.
- Jangan menampilkan pesan seolah logout sukses jika Supabase gagal mengakhiri sesi.
- Jangan menghilangkan tema terang atau mengubah ke tema gelap otomatis pada kunjungan pertama.

## Constraints
- Panel admin memakai `assets/css/admin.css`; sebagian besar warna permukaan dan teks saat ini ditulis langsung, sehingga tema gelap harus mencakup navigasi, panel dashboard, tabel/form, modal, dan status interaktif.
- Logout manual dijalankan dari `assets/js/admin.js`; redirect untuk sesi Supabase berakhir ditangani `assets/js/session-activity.js`.
- Halaman login admin menggunakan `initAdminLogin()` dan menampilkan pesan melalui elemen `#admin-login-message`.
- Status logout dapat dibawa melalui query parameter `logout=1`; halaman login hanya menampilkan pesan jika sesi admin yang valid tidak ditemukan.

## Approaches
1. **Login admin dengan pesan dan replace riwayat (dipilih):** logout mengganti entri dashboard ke `admin/index.html?logout=1`, halaman login memvalidasi sesi dan menampilkan pesan pada formulir. Ini sesuai permintaan dan menjaga alur login satu langkah.
2. **Halaman status logout terpisah:** tampilkan pesan di halaman khusus lalu minta klik tambahan menuju login. Lebih eksplisit, tetapi menambah halaman dan langkah yang tidak diperlukan.

## Calls untuk implementasi
- Tema pertama kali tetap terang; pilihan Gelap/Terang disimpan di `localStorage` dan diterapkan sebelum dashboard tampil untuk menghindari kilatan tema.
- Toggle tema berada di bagian bawah navigasi samping admin dan memiliki label serta status aksesibel.
- Logout berhasil mengarahkan dengan `location.replace()`; sesi tidak valid pada pemulihan back-forward juga menuju halaman login bertanda logout.
- Kegagalan pengecekan sesi atau logout tetap ditampilkan eksplisit dan tidak dianggap sebagai logout berhasil.
