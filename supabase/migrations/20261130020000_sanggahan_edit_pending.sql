-- ============================================================
-- MIGRATION: Pegawai bisa mengedit pengajuan koreksi yang masih pending
-- ============================================================
-- Tabel sanggahan tidak punya policy UPDATE (lihat 20261003000000_sanggahan.sql:
-- "Insert/Update HANYA lewat RPC SECURITY DEFINER"), jadi edit wajib lewat RPC.
--
-- Aturan:
--   - Hanya pemilik baris (user_id = auth.uid()) dan hanya status 'pending'.
--     Pengajuan yang sudah diputuskan admin tidak bisa diubah.
--   - Jenis & tanggal TIDAK bisa diubah: keduanya menentukan apa yang diubah
--     review_sanggahan saat disetujui. Mengubahnya setelah terkirim akan
--     membuat keputusan admin tidak nyambung dengan isi pengajuan.
--   - Yang bisa diubah: alasan dan lampiran.
--   - Lampiran tidak bisa dihapus (p_keep_attachment=false + URL kosong ditolak)
--     supaya bukti yang sudah diunggah tidak hilang tanpa sengaja.
-- ============================================================

CREATE OR REPLACE FUNCTION public.update_sanggahan(
  p_sanggahan_id uuid,
  p_reason text,
  p_attachment_url text DEFAULT NULL::text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_row RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Sesi tidak valid');
  END IF;

  IF p_sanggahan_id IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi tidak ditemukan');
  END IF;

  IF COALESCE(TRIM(p_reason), '') = '' THEN
    RETURN json_build_object('success', false, 'error', 'Alasan wajib diisi');
  END IF;

  SELECT id, user_id, status, attachment_url
    INTO v_row
  FROM sanggahan
  WHERE id = p_sanggahan_id;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi tidak ditemukan');
  END IF;

  IF v_row.user_id <> v_uid THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi ini bukan milik Anda');
  END IF;

  IF v_row.status::text <> 'pending' THEN
    RETURN json_build_object('success', false, 'error', 'Hanya koreksi yang masih menunggu review yang bisa diedit');
  END IF;

  -- Lampiran: pakai URL baru bila diberikan, kalau tidak pertahankan yang lama.
  UPDATE sanggahan
  SET reason = TRIM(p_reason),
      attachment_url = COALESCE(NULLIF(TRIM(p_attachment_url), ''), v_row.attachment_url)
  WHERE id = p_sanggahan_id;

  RETURN json_build_object('success', true, 'message', 'Koreksi diperbarui');
END;
$function$;

REVOKE ALL ON FUNCTION public.update_sanggahan(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sanggahan(uuid, text, text) TO authenticated;
