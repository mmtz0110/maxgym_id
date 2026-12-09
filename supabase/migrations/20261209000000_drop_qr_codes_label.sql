-- Migration: hapus kolom legacy qr_codes.label
-- Error yang diperbaiki: column qr_codes.label does not exist
-- Konteks: frontend (assets/js/admin.js, assets/js/data-access.js, admin.js)
-- sudah tidak memakai kolom label sejak refactor identitas QR.
-- Nama QR sekarang diambil dari tabel identitas:
--   employees.full_name / user_profiles.full_name / staff_accounts.full_name
-- Kolom label di tabel qr_codes sudah tidak dibaca/ditulis siapa pun,
-- jadi aman di-drop. Dibuat IF NOT EXISTS / IF EXISTS agar idempotent.

ALTER TABLE public.qr_codes DROP COLUMN IF EXISTS label;

-- Insert QR baru memakai created_by (lihat ensureQrRecord di admin.js).
-- Tambahkan kolom ini bila belum ada agar insert tidak gagal berikutnya.
ALTER TABLE public.qr_codes ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id);

-- Refresh PostgREST schema cache (umumnya otomatis, tapi aman dijalankan)
NOTIFY pgrst, 'reload schema';
