-- Fix device binding: request 'approved' untuk perangkat yang dihapus masih
-- tersisa, sehingga login dari perangkat baru langsung diloloskan tanpa OTP
-- (checkDeviceRequestStatus menemukan approved lama). Reset device sekarang
-- ikut menghapus request approved, plus bersihkan sisa data basi.

CREATE OR REPLACE FUNCTION reset_user_device_impl(
  p_user_id UUID,
  p_visitor_id TEXT DEFAULT NULL
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT;
BEGIN
  IF p_visitor_id IS NULL THEN
    DELETE FROM user_devices WHERE user_id = p_user_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    DELETE FROM device_requests
    WHERE user_id = p_user_id AND status IN ('pending', 'approved');
  ELSE
    DELETE FROM user_devices
    WHERE user_id = p_user_id AND visitor_id = p_visitor_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    DELETE FROM device_requests
    WHERE user_id = p_user_id AND visitor_id = p_visitor_id
      AND status IN ('pending', 'approved');
  END IF;

  -- Sapu sisa request approved tanpa perangkat aktif (mis. perangkat dihapus
  -- langsung di tabel), supaya data tetap bersih setiap kali reset dijalankan.
  DELETE FROM device_requests dr
  WHERE dr.user_id = p_user_id
    AND dr.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM user_devices ud
      WHERE ud.user_id = dr.user_id
        AND ud.visitor_id = dr.visitor_id
        AND ud.is_active = true
    );

  RETURN v_count;
END;
$$;

-- Bersihkan baris basi yang sudah ada: approved tanpa perangkat aktif.
DELETE FROM device_requests dr
WHERE dr.status = 'approved'
  AND NOT EXISTS (
    SELECT 1 FROM user_devices ud
    WHERE ud.user_id = dr.user_id
      AND ud.visitor_id = dr.visitor_id
      AND ud.is_active = true
  );
