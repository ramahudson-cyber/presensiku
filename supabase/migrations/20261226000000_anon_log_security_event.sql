-- Guard lokasi palsu di layar awal (Welcome/Login) berjalan SEBELUM pengguna
-- login, jadi RPC dipanggil sebagai peran `anon`. Sebelum ini grant hanya
-- diberikan ke `authenticated`, sehingga setiap pencatatan ditolak:
--   "permission denied for function log_attendance_security_event"
-- Akibatnya percobaan Fake GPS sebelum login tidak pernah tercatat di audit.
--
-- Fungsi tetap SECURITY DEFINER dan tetap menulis user_id = auth.uid()
-- (NULL untuk anonim) serta organization_id = current_org_id() (NULL untuk
-- anonim). Client tidak pernah bisa memilih user_id/org sendiri, dan INSERT
-- langsung ke tabel tetap tidak diizinkan (tidak ada policy INSERT).

GRANT EXECUTE ON FUNCTION public.log_attendance_security_event(text, text, jsonb, text[]) TO anon;

COMMENT ON FUNCTION public.log_attendance_security_event(text, text, jsonb, text[]) IS
  'Catat event keamanan absensi (SECURITY DEFINER). Boleh dipanggil anon: guard lokasi palsu berjalan sebelum login; user_id/organization_id diisi server (NULL untuk anonim).';
