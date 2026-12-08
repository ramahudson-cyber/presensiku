// Pembungkus panggilan Supabase kritis: timeout + retry 1x khusus error jaringan.
//
// Pakai: runSupabaseRequest((signal) => supabase.from("t").select().abortSignal(signal))
// supabase-js v2 mendukung .abortSignal(signal) pada query builder (from/rpc).
//
// Retry HANYA untuk error jaringan (fetch gagal / timeout / abort) — bukan
// error data/validasi/RLS. Retry tulis hanya aman bila ada UNIQUE constraint
// yang mencegah ganda (mis. attendance UNIQUE(user_id, date)); tulis tanpa
// pelindung itu (mis. leave_requests) JANGAN di-retry — pakai { retries: 0 }.
const NETWORK_ERROR = /failed to fetch|network ?error|network request failed|fetch failed|load failed|timed? ?out|abort/i;

export function isNetworkError(err) {
  if (!err) return false;
  if (err.name === "AbortError") return true;
  return NETWORK_ERROR.test(String(err.message || err));
}

export async function runSupabaseRequest(run, { timeoutMs = 15000, retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await run(controller.signal);
    } catch (err) {
      lastErr = err;
      if (!isNetworkError(err) || attempt >= retries) throw err;
      // error jaringan → coba sekali lagi dengan controller baru
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}
