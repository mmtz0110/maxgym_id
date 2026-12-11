# Logout Otomatis Saat Tab Tidak Aktif Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Logout sesi Supabase ketika tidak ada tab aplikasi 3DGYM yang terlihat selama 60 menit.

**Architecture:** Tambahkan monitor aktivitas sisi browser yang memakai heartbeat `localStorage` bersama untuk mendeteksi tab aplikasi terlihat di seluruh tab. Monitor memeriksa kedaluwarsa saat heartbeat, tab kembali terlihat, dan sesi awal dimuat; sesi berakhir dengan `auth.signOut()` dan navigasi ke login yang sesuai. Halaman terlindungi yang dipulihkan dari back-forward cache memvalidasi ulang sesi sebelum dapat digunakan.

**Tech Stack:** JavaScript browser, Supabase JS v2, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-09-idle-session-logout-design.md`

## Global Constraints

- Satu tab aplikasi 3DGYM yang terlihat menjaga sesi aktif; aktivitas input pengguna tidak diwajibkan.
- Jika semua tab aplikasi tersembunyi atau browser ditutup, hitung satu jam dari heartbeat terakhir tab terlihat.
- Terapkan ke halaman aplikasi member dan admin; login tetap memakai alur Supabase yang sudah ada.
- Gunakan pengujian dengan waktu/heartbeat yang dikontrol agar batas 60 menit dan koordinasi lintas-tab terverifikasi tanpa menunggu satu jam sungguhan.
- Jangan mengubah akses/menu Kasir dan Super Admin atau menambahkan antrean penyimpanan offline.
- Jangan mengubah masa berlaku token atau menambahkan pelacakan sesi di server/database.
- Pertahankan perubahan yang sudah ada di worktree; jangan commit file HTML yang juga memiliki perubahan pengguna yang belum di-commit.

## Review Focus

- Tab yang terlihat tetapi tanpa input selama lebih dari satu jam tidak boleh logout; uji sesi tetap aktif dengan heartbeat tab terlihat.
- Tab latar belakang tidak boleh logout selama tab aplikasi lain terlihat; uji heartbeat lintas-tab mencegah kedaluwarsa.
- Setelah semua tab tersembunyi selama tepat 60 menit atau lebih, sesi harus logout saat timer berjalan atau tab kembali terlihat; uji batas waktu.
- Sesi yang tersimpan setelah browser ditutup lebih dari satu jam harus logout pada pemuatan berikutnya; uji pemeriksaan sesi awal.
- Halaman terlindungi yang kembali dari back-forward cache setelah logout harus memeriksa sesi dan mengarahkan ke login; uji `pageshow` terpulihkan dengan sesi kosong.
- Tidak ada sesi, pergantian pengguna, atau kegagalan `signOut()` tidak boleh menghasilkan logout palsu atau kegagalan senyap; uji setiap kondisi dan pastikan error terlihat.

---

### Task 1: Membuat monitor sesi lintas-tab

**Files:**
- Create: `assets/js/session-activity.js`
- Modify: `index.html`, `dashboard.html`, `layanan.html`, `profil.html`, `riwayat.html`, `produk.html`
- Modify: `admin/index.html`, `admin/dashboard.html`
- Test: `tests/session-activity.test.js`

**Interfaces:**
- Produces: `MaxGymSessionActivity.start(client, options)` yang mengembalikan fungsi `stop()`. `options` mengizinkan injeksi `document`, `window`, `storage`, jam, dan timer untuk pengujian; saat dimuat di browser, modul otomatis memulai monitor dengan `root.maxGymSupabase`.
- Storage: satu record `maxgym:last-visible-session-activity` berbentuk `{ userId, lastVisibleAt }`; heartbeat berjalan tiap 30 detik hanya saat tab terlihat. Batas sesi adalah `60 * 60 * 1000` ms.
- Logout terlindungi: panggil `client.auth.signOut()`; arahkan halaman admin terlindungi ke `admin/index.html` dan halaman member terlindungi ke `index.html`. Halaman login dan halaman publik tetap pada halamannya.

- [x] **Step 1: Tulis tes gagal untuk lifecycle monitor**

  Buat tes bernama `visible tab heartbeat prevents idle logout`, `background tab remains signed in while another app tab is visible`, `background tab can return after an hour while another visible tab kept the session alive`, `expires after all app tabs are hidden for one hour`, `checks a persisted session when the app reopens`, `resets activity for a newly signed-in user`, `does not start without a session`, `reports sign-out errors without claiming logout`, dan `back navigation revalidates a restored protected page after logout`. Gunakan jam dan timer palsu; pastikan tes menegaskan panggilan `signOut`, perubahan heartbeat, validasi sesi pada `pageshow` terpulihkan, serta navigasi login yang sesuai. Timer heartbeat 30 detik memeriksa idle threshold setelah kedaluwarsa, dan `pageshow` memeriksa segera saat tab kembali terlihat.

- [x] **Step 2: Jalankan tes untuk memastikan perilaku belum tersedia**

  Run: `node --test tests/session-activity.test.js`
  Expected: FAIL karena monitor belum diekspor/diimplementasikan.

- [x] **Step 3: Implementasikan `MaxGymSessionActivity.start(client, options)`**

  Buat modul browser/CommonJS yang mengecek status sesi Supabase saat mulai, pada perubahan autentikasi, dan pada `pageshow` dengan `event.persisted === true` untuk halaman terlindungi, lalu otomatis memulai monitor browser dengan `root.maxGymSupabase`. Saat sesi ada, tab terlihat memperbarui timestamp bersama; tab tersembunyi hanya memeriksa timestamp. Periksa kedaluwarsa sebelum memperbarui heartbeat ketika sesi dimuat atau tab kembali terlihat. Timestamp pengguna yang berbeda memulai catatan baru; reset juga pada `SIGNED_IN`, tetapi jangan pada `INITIAL_SESSION` atau `TOKEN_REFRESHED`. Dengarkan `SIGNED_OUT` agar halaman terlindungi di tab lain ikut diarahkan ke login. Jika pemanggilan logout gagal, tampilkan error yang dapat dilihat dan jangan menghapus record seolah logout berhasil.

- [x] **Step 4: Hubungkan monitor ke seluruh halaman yang memuat klien Supabase**

  Tambahkan `assets/js/session-activity.js` setelah `supabase-client.js` dan sebelum kode aplikasi pada delapan file HTML yang tercantum di atas. Monitor harus aman saat belum ada sesi dan tidak mengubah alur login yang sudah ada.

- [x] **Step 5: Jalankan tes monitor**

  Run: `node --test tests/session-activity.test.js`
  Expected: PASS; tes mengontrol waktu tanpa menunggu satu jam sungguhan, mencakup validasi back-navigation, dan memeriksa kedelapan halaman memuat modul pada urutan yang benar.

- [x] **Step 6: Jalankan regresi autentikasi dan admin**

  Run: `node --test tests/app.test.js tests/admin.test.js tests/session-activity.test.js`
  Expected: PASS; login, logout manual, guard halaman admin, koordinasi tab, dan batas idle berfungsi bersama.
