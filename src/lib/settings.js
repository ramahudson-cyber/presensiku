import { supabase } from './supabase';

// Cache nilai setting per key di memori (TTL 10 menit).
// Latar belakang: getSetting dipanggil berulang di halaman yang sama —
// getOvertimeConfig() membaca 3 key, payroll_enabled dibaca Sidebar + BottomNav
// + Dashboard tiap mount. Tanpa cache, tiap pembacaan menembak RPC Supabase
// dan menambah egress tanpa manfaat karena setting jarang berubah.
const TTL_MS = 10 * 60 * 1000;
const cache = new Map(); // key -> { value, expiresAt }

export async function getSetting(key, fallback = '') {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const store = (value) => {
    cache.set(key, { value, expiresAt: Date.now() + TTL_MS });
    return value;
  };

  // Baca via RPC: nilai selalu dari instansi aktif (ikut switch super_admin) —
  // memperbaiki nilai "acak" saat platform admin melihat settings semua org.
  try {
    const { data: viaRpc, error: rpcError } = await supabase
      .rpc('get_org_setting', { p_key: key });
    if (!rpcError) return store(viaRpc ?? fallback);
  } catch { /* fallback ke query langsung */ }
  try {
    const { data } = await supabase
      .from('system_settings')
      .select('value')
      .eq('setting_key', key)
      .maybeSingle();
    return store(data?.value ?? fallback);
  } catch {
    return fallback;
  }
}

// Simpan setting instansi aktif (org dihitung server via current_org_id —
// ikut instansi target saat super_admin switch). RPC menolak non-admin.
export async function setSettingValue(key, value, category = 'general') {
  // Buang cache supaya pembacaan berikutnya tidak mengembalikan nilai lama.
  cache.delete(key);
  const { data, error } = await supabase.rpc('set_system_setting', {
    p_setting_key: key,
    p_value: value,
    p_category: category,
  });
  if (error) throw error;
  return data;
}
