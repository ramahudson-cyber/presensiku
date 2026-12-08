-- =====================================================================
-- Item 2c tindak lanjut audit (2026-12-08): hapus fungsi lama
-- public.create_pegawai_with_auth + nilai setting default_password.
--
-- Mengapa DROP (bukan REVOKE saja):
-- - Fungsi ini dead code: tidak ada pemanggil di src/, edge function,
--   maupun migrasi lain (satu-satunya kemunculan adalah reproduksi
--   definisinya di baseline C1 20261208000000). Terverifikasi live
--   2026-12-08: pg_depend kosong dan tidak ada fungsi lain yang
--   prosrc-nya menyebut nama ini — DROP tanpa CASCADE sudah cukup.
-- - Tanpa guard apa pun (SECURITY DEFINER, tanpa cek role maupun
--   organisasi) dan EXECUTE terbuka ke anon, authenticated, dan PUBLIC
--   — permukaan serangan aktif: siapa pun tanpa login bisa memanggilnya
--   lewat RPC PostgREST. Nilai default password berupa literal statis
--   di signature fungsi ikut terhapus bersama fungsi (nilai itu TIDAK
--   ditulis di file ini).
-- - Fungsi yang benar-benar dipakai aplikasi,
--   public.create_employee_with_auth, TIDAK disentuh: nama dan
--   signature berbeda, dan file ini tidak menyebut namanya kecuali di
--   komentar ini.
--
-- Hapus nilai setting default_password (kolom setting_key) untuk semua
-- organisasi. Migrasi lama yang men-seed nilai itu TIDAK diubah
-- (riwayat); yang dihapus hanya nilai live-nya. Terverifikasi live
-- 2026-12-08: 2 organisasi punya baris setting ini.
--
-- Urutan aman: kode aplikasi baru (password acak per pegawai, tampil
-- sekali ke admin + email) ter-deploy dulu; kode lama punya literal
-- fallback sehingga penghapusan setting ini tidak memutus pembuatan
-- pegawai oleh kode lama.
-- Idempotent: DROP IF EXISTS + DELETE bersyarat, aman dijalankan ulang.
-- =====================================================================

DROP FUNCTION IF EXISTS public.create_pegawai_with_auth(
  text, text, text, text, text, text, text, text
);

DELETE FROM public.system_settings
WHERE setting_key = 'default_password';
