# Mode Gelap Admin dan Status Setelah Logout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tambahkan mode gelap yang mengikuti referensi dashboard dan cegah halaman admin yang sudah logout muncul kembali sebagai dashboard saat navigasi Back.

**Architecture:** Tema admin ditoggle dari navigasi samping dan disimpan sebagai preferensi browser; CSS tema meliputi seluruh permukaan panel, tabel, form, dan modal, dengan aksen oranye tetap. Logout mengganti entri dashboard di riwayat menuju halaman login admin bertanda `logout=1`; halaman terlindungi yang dipulihkan dari BFCache memvalidasi sesi lalu menuju halaman login yang menampilkan pesan logout.

**Tech Stack:** HTML, CSS, JavaScript browser, Supabase JS v2, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-09-admin-dark-mode-logout-design.md`

## Global Constraints

- Tema pertama kali tetap terang; pilihan Gelap/Terang disimpan di `localStorage` dan diterapkan sebelum dashboard tampil untuk menghindari kilatan tema.
- Toggle tema berada di bagian bawah navigasi samping admin dan memiliki label serta status aksesibel.
- Logout berhasil mengarahkan dengan `location.replace()`; sesi tidak valid pada pemulihan back-forward juga menuju halaman login bertanda logout.
- Kegagalan pengecekan sesi atau logout tetap ditampilkan eksplisit dan tidak dianggap sebagai logout berhasil.
- Tidak mengubah autentikasi Supabase atau masa berlaku token.
- Tidak mengubah hak akses peran Kasir/Super Admin, fitur offline, grafik, jam header, maupun pilihan jabatan pegawai.
- Jangan menampilkan pesan seolah logout sukses jika Supabase gagal mengakhiri sesi.
- Jangan menghilangkan tema terang atau mengubah ke tema gelap otomatis pada kunjungan pertama.
- Pertahankan perubahan lokal yang telah ada di checkout; jangan commit perubahan pengguna yang tidak terkait.

## Review Focus

- Preferensi tema lama yang tidak valid atau gagal dibaca harus berakhir pada tema terang tanpa merusak dashboard; uji nilai tersimpan tidak dikenal dan toggle.
- Tema gelap harus mempertahankan kontras isi tabel, form, modal, dan tombol oranye; uji alur tema di browser pada halaman dashboard, termasuk panel dan modal.
- Logout API gagal tidak boleh menghapus sesi atau menampilkan status sukses; uji bahwa dashboard tetap aktif dan error terlihat.
- Login admin valid tidak boleh menampilkan pesan “Anda telah logout”; uji login yang langsung diarahkan ke dashboard.
- Pemulihan BFCache setelah sesi hilang harus menyembunyikan dashboard dan menuju login admin dengan status logout; uji `pageshow` persisted dan sesi kosong.

---

### Task 1: Menambahkan tema gelap dashboard admin

**Files:**
- Create: `assets/js/admin-theme.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/css/admin.css`
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Storage key: `maxgym:admin-theme`, nilai valid `light` atau `dark`; nilai kosong/tidak valid memakai `light`.
- Elemen toggle: `[data-admin-theme-toggle]`; simpan atribut tema aktif pada `document.documentElement` sebagai `data-admin-theme="light|dark"`.
- Tombol menyediakan `aria-pressed` yang mencerminkan tema aktif dan label aksesibel untuk mengganti tema.
- `MaxGymAdminTheme.applySavedTheme(document, storage)` membaca tema, menerapkan atribut sebelum stylesheet dashboard dimuat, dan mengembalikan tema valid; `MaxGymAdminTheme.setTheme(theme, document, storage)` menerapkan dan menyimpan pilihan.

- [x] **Step 1: Tulis tes gagal untuk tema default, persistensi, dan toggle**

  Tambahkan tes `admin theme defaults to light and persists selected theme` dan `invalid stored admin theme falls back to light`. Gunakan document/storage harness `createAdminHarness`, tambahkan `document.documentElement` serta node toggle pada fixture; verifikasi nilai atribut tema, `aria-pressed`, dan perubahan storage setelah toggle.

- [x] **Step 2: Jalankan tes untuk memastikan perilaku belum ada**

  Run: `node --test --test-name-pattern='admin theme defaults|invalid stored admin theme' tests/admin.test.js`
  Expected: FAIL karena toggle tema belum terhubung.

- [x] **Step 3: Tambahkan kontrol toggle di bagian bawah sidebar**

  Tambahkan tombol `[data-admin-theme-toggle]` sesudah navigasi modul di `admin/dashboard.html`, dengan ikon dan teks “Ganti Tema”. Muat `assets/js/admin-theme.js` secara sinkron pada `<head>` sebelum `admin.css` agar tema tersimpan diterapkan sebelum style pertama dirender.

- [x] **Step 4: Implementasikan penerapan tema awal**

  Buat `assets/js/admin-theme.js` dengan `MaxGymAdminTheme.applySavedTheme(document, storage)` dan `MaxGymAdminTheme.setTheme(theme, document, storage)`. Terapkan tema valid dari storage atau `light` sebelum admin.css diproses; perubahan tema memperbarui `data-admin-theme` dan storage.

- [x] **Step 5: Hubungkan toggle tema ke panel admin**

  Di `initAdminShell()` pada `assets/js/admin.js`, baca tema aktif dan pasang listener toggle untuk mengubah atribut root melalui `MaxGymAdminTheme.setTheme`, status aksesibel, dan storage.

- [x] **Step 6: Terapkan palet gelap menyeluruh**

  Di `assets/css/admin.css`, tambahkan token tema terang/gelap dan styling `html[data-admin-theme="dark"]` untuk body, shell, sidebar, topbar, panel, chart, tabel, kontrol form, dropdown, modal Bootstrap, pesan status, dan focus state. Gunakan latar charcoal, surface abu gelap, border abu-biru, teks terang, serta pertahankan aksen utama oranye.

- [x] **Step 7: Verifikasi tes dan tampilan**

  Run: `node --test --test-name-pattern='admin theme defaults|invalid stored admin theme' tests/admin.test.js`
  Expected: PASS; uji dashboard pada browser dalam mode terang dan gelap, termasuk tabel dan modal, tanpa teks tak terbaca atau tombol utama kehilangan warna oranye.

### Task 2: Mengganti halaman dashboard pada logout dan menampilkan status

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/js/session-activity.js`
- Modify: `admin/index.html` hanya bila pesan status memerlukan markup tambahan
- Test: `tests/admin.test.js`, `tests/session-activity.test.js`

**Interfaces:**
- Login admin menerima query parameter `logout=1`; jika sesi valid tidak ditemukan, elemen `#admin-login-message` menampilkan “Anda telah logout” dan “Lakukan login terlebih dahulu”.
- Tujuan logout admin relatif terhadap halaman login adalah `index.html?logout=1`; gunakan `location.replace()` setelah Supabase mengonfirmasi logout.
- Redirect sesi admin yang dipulihkan tanpa autentikasi menggunakan `/admin/index.html?logout=1`; sesi member tetap memakai perilaku area member.

- [x] **Step 1: Tulis tes gagal untuk pesan logout dan penggantian riwayat**

  Tambahkan tes `admin login shows logout notice only when no session exists` untuk status tanpa sesi dan status sesi valid, serta `admin logout replaces dashboard history after Supabase signs out` untuk memastikan logout sukses memanggil `replace('index.html?logout=1')`, bukan `assign()`. Pastikan kegagalan sign-out menampilkan error, tidak mengganti halaman, dan tidak menampilkan status logout.

- [x] **Step 2: Jalankan tes untuk memastikan perilaku belum tersedia**

  Run: `node --test --test-name-pattern='admin login shows logout notice|admin logout replaces dashboard history' tests/admin.test.js`
  Expected: FAIL pada pesan status dan navigasi logout saat ini.

- [x] **Step 3: Buat halaman login admin menampilkan status logout**

  Pada `initAdminLogin()` di `assets/js/admin.js`, setelah pengecekan sesi menunjukkan tidak ada admin aktif, baca parameter `logout=1` dari URL dan tampilkan kedua kalimat status pada `#admin-login-message`. Jangan tampilkan pesan itu jika sesi admin valid dan harus dialihkan ke dashboard.

- [x] **Step 4: Ganti navigasi logout admin dengan replace**

  Ubah handler `[data-admin-logout]` agar sesudah `app.logout()` sukses memanggil `location.replace('index.html?logout=1')`. Jika operasi gagal, pertahankan dashboard dan tampilkan pesan error yang ada.

- [x] **Step 5: Arahkan pemulihan dashboard tanpa sesi ke login bertanda logout**

  Perbarui `loginDestination()` di `assets/js/session-activity.js` untuk halaman `admin-dashboard` agar menuju `/admin/index.html?logout=1`. Tambahkan tes `back navigation after admin logout shows logout status` yang memulihkan halaman dengan `pageshow.persisted === true`, sesi kosong, lalu memeriksa tujuan redirect bertanda logout.

- [x] **Step 6: Jalankan tes terfokus dan seluruh suite**

  Run: `node --test tests/admin.test.js tests/session-activity.test.js`
  Expected: PASS untuk logout sukses/gagal, pesan login admin, dan pemulihan Back.

  Run: `node --test`
  Expected: seluruh tes lulus.
