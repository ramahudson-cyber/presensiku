// Pesan error ramah untuk toast — pesan mentah Supabase/Postgres jangan
// sampai ke pengguna (membingungkan + membocorkan detail internal).
// Detail teknis tetap dicatat ke console agar bisa dilacak (lihat H5).
const NETWORK = /failed to fetch|network ?error|network request failed|fetch failed|load failed|timed? ?out|abort/i;
const PERMISSION = /row-level security|permission denied|not authorized|unauthorized|42501|PGRST301|JWT expired|invalid JWT/i;
// Pesan server yang sudah ramah (pendek, tanpa istilah teknis) boleh lolos apa adanya.
const TECHNICAL = /violates|column|table|relation|constraint|duplicate key|foreign key|syntax|postgres|supabase|PGRST|42501|row-level|JWT|schema|function .* does not exist/i;

export function toUserMessage(err, fallback) {
  const msg = String(err?.message || err || "");
  if (err) console.error("[e-Hadir]", err);
  if (NETWORK.test(msg) || err?.name === "AbortError") return "Tidak ada internet, coba lagi";
  if (PERMISSION.test(msg) || err?.status === 401 || err?.status === 403)
    return "Anda tidak punya akses, hubungi admin";
  if (fallback) return fallback;
  if (msg && msg.length <= 120 && !TECHNICAL.test(msg)) return msg;
  return "Terjadi kesalahan, coba lagi";
}
