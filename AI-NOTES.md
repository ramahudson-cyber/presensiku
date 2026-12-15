# AI Notes — Hadir.Kuy (PresensiKU)

> File ini di-update otomatis. Setiap selesai tugas → bilang **"catat progress"** untuk update.

## 🛡️ Halaman Keamanan Absensi (12 Okt 2026) — SIAP DEPLOY
Pantauan kecurangan fake GPS untuk `super_admin` + `admin_puskesmas` di **`/admin/keamanan-absensi`**.
- **Panel A** membaca `attendance_security_events` (jejak percobaan yang DITOLAK) — sebelumnya tabel ini hanya ditulis, tidak pernah dibaca UI.
- **Panel B** membaca `attendance` dengan `mock_flag = true` (absen lolos tapi ditandai): mock/emulator/rooted/velocity, `integrity_verdict`, lokasi cocok, jarak, akurasi.
- **Pencatatan baru** di `AttendancePage.jsx` (best-effort, tidak mengubah logika blokir): `SUSPICIOUS_ACCURACY` (kasus "Akurasi GPS mencurigakan 1.0m"), `FAKE_LOCATION_REJECTED` (heuristik `accuracy<3 && altitude null/0`), `APP_INTEGRITY_MISSING` (plugin hilang/perlu update). `getLocation` di-throttle 5 menit per jenis agar tabel tidak dibanjiri (interval GPS 5 detik).
- Payload event kini menyertakan koordinat + akurasi agar kolom `latitude/longitude/accuracy` terisi (sebelumnya hanya `integritySignal` tanpa koordinat).
- **Tidak ada migrasi DB**: RLS `attendance_security_events` sudah mengizinkan `super_admin` (semua) + `admin_puskesmas` (instansinya). `kepala_unit` sengaja tidak diberi akses.
- Export Excel 2 sheet terpisah (Pelanggaran & Absen Berflag) memakai `exportExcelWorkbook`.
- `webVersionCode` 25 → **26** (wajib karena deploy UI web).

## 🔔 Push Reminder Shift Server-Side (2 Okt 2026) — ✅ LIVE
Reminder shift kini dikirim dari SERVER → muncul saat aplikasi PWA/APK **tertutup** (bukan hanya saat dibuka). Infrastruktur yang sudah ada sebelumnya (device_tokens, token Android+web, firebase-messaging-sw.js, send-push utk pengumuman) tidak diubah.
- **Alur**: pg_cron `shift-reminder-push` (*/5 menit) → POST Edge Function `send-shift-reminder` (header `Authorization: Bearer <service_role dari Vault>` + `x-cron-secret`) → hitung jadwal mulai/berakhir ≤20 menit (WITA, dukung malam lintas tengah malam via jadwal kemarin) → dedupe `shift_notification_log` (unique user+shift+date+kind) → FCM HTTP v1 ke semua token user.
- **Pengumuman juga server-side**: trigger `trg_announcement_push` (pg_net) memanggil `send-push` pada INSERT aktif & aktivasi draft (false→true). Dedupe atomik `announcements.push_sent_at` — trigger + invoke browser admin (dipertahankan sbg safety net) tidak akan dobel push. Edit konten pengumuman aktif = tidak push ulang.
- **Secrets**: `CRON_SECRET` (supabase secrets) = `shift_cron_secret` (Vault); `service_role_key` (Vault) utk header transport cron/trigger. `FIREBASE_SERVICE_ACCOUNT` (lama) dipakai ulang.
- **⚠️ GOTCHA Edge Function**: deploy baru WAJIB `Deno.serve(handler)` eksplisit + JANGAN `verify_jwt=false` (keduanya terbukti bikin function menggantung → IDLE_TIMEOUT/WORKER_RESOURCE_LIMIT). Deploy tanpa Docker perlu flag `--use-api`. Send-push SUDAH di-redeploy dengan pattern baru (2 Okt) — aman.
- **⚠️ GOTCHA supabase-js di Edge**: builder `.isNull()` tidak ada di versi bundled — pakai `.filter('kolom','is',null)`.
- **Verifikasi**: `SELECT * FROM net._http_response ORDER BY id DESC;` (cron tiap 5 menit, harus 200), `SELECT * FROM shift_notification_log;` (baris muncul saat ada shift ±20 menit), `SELECT push_sent_at FROM announcements;`, log function di Dashboard. Uji end-to-end 2 Okt: pengumuman tes terkirim `{"sent":4,"stale_removed":2,"targets":6}` ke org f868ea5a.
- Tidak ada perubahan client bundle (webVersionCode tidak dinaikkan).

## 🩹 FIX Approval Cuti/Izin 400 (27 Sep 2026) — ✅ LIVE DI DB + pushed
**Gejala:** klik Setuju di Cuti & Izin → 400 `column "attendance_status" is of type attendance_status but expression is of type leave_type`.
**Akar masalah:** `approve_leave_request_impl` meng-insert `v_request.leave_type` (enum `leave_type`) langsung ke kolom `attendance.attendance_status` (enum `attendance_status`) — dua enum berbeda, Postgres tidak cast implisit.
**Fix:** migration `supabase/migrations/20260927130000_fix_approve_leave_request_enum_cast.sql` — hanya replace `approve_leave_request_impl`; mapping `izin→izin, sakit→sakit, lainnya(tahunan/bersalin/alasan_penting)→cuti`. Wrapper `approve_leave_request` (guard per org) tidak diubah.
- Sudah dieksekusi ke DB live via Management API (token dari keyring CLI, script `.tmp/sb_query.ps1`)
- Uji end-to-end dalam transaksi ROLLBACK: RPC sukses, 2 record attendance `izin` dibuat utk permohonan dani (0f1ea318), data produksi tetap utuh
- ⚠️ Migration history remote tertinggal: 11 migration lokal (20260926000003–20260927120000, payroll dll) tidak tercatat di `schema_migrations` — diterapkan manual via SQL editor. JANGAN asal `supabase db push` (akan re-run 11 migration itu). Kalau mau sinkron: `supabase migration repair --status applied` dulu.
- Nilai enum live: `attendance_status` = hadir/terlambat/izin/sakit/alpha/cuti; `leave_type` = izin/sakit/tahunan/bersalin/alasan_penting

## 🏢 MULTI-TENANT (Fase 1, Sept 2026) — ✅ SUDAH LIVE DI DB + frontend siap deploy
Aplikasi multi-tenant SaaS. **Semua migration SUDAH dieksekusi ke DB live** (`muhxylbcgvwxjzrbkgdc`) + terverifikasi uji isolasi end-to-end (admin instansi uji TIDAK bisa melihat data instansi lain). File migration (urutan eksekusi historis):
1. `supabase/migrations/20260913000001_multi_tenant_organizations.sql`
2. `supabase/migrations/20260913000002_multi_tenant_rls_policies.sql`
3. `supabase/migrations/20260913000003_multi_tenant_rpc_security.sql`
4. `supabase/migrations/20260913000004_create_organization_rpc.sql`
5. `supabase/migrations/20260913000005_shifts_per_org_constraints.sql` (shifts/shift_schedules per instansi, composite key)
- Baseline policy lama: `supabase/migrations/archive/live_policies_baseline_2026-09-13.json`

Yang berubah:
- Tabel `organizations` baru; semua tabel diberi `organization_id` (+trigger auto-fill dari profiles)
- RLS semua tabel ter-scope instansi; `super_admin` = platform admin (lihat semua), `admin_puskesmas` = admin instansi
- Login: `username` (instansi tunggal) atau `username@kode-instansi` (multi) via RPC `resolve_login_identity`
- Pegawai baru dibuat admin: auth email sintetis `<slug>__<username>@users.presensiku.app` (email asli tetap di `profiles.email`)
- RPC security fix: create/delete_employee, device RPC, settings, lokasi — semua ada guard tenant
- Halaman **Kelola Instansi** (`/admin/organizations`, super_admin saja) + RPC `create_organization_with_admin`
- ⚠️ Deploy web HARUS setelah SQL dijalankan; app lama di APK tetap aman (trigger isi org otomatis)

## ⚠️ Kebijakan Update PWA/Web (WAJIB DIBACA SEBELUM DEPLOY UI)
- **`public/version.json` punya 2 channel terpisah:**
  - `versionCode` → khusus update **APK/native**. JANGAN di-bump untuk perubahan web saja.
  - `webVersionCode` → khusus deploy **web/PWA**. **Bump +1 setiap deploy yang mengubah UI/logika web** — semua halaman lama yang terbuka akan auto-reload dalam ±30 detik (mekanisme di `UpdateDialog` + `checkWebUpdate` di `updateService.js`).
- Registrasi SW manual di `main.jsx` (`injectRegister: null`, `updateViaCache: 'none'`).
- Auto-reload SW `controllerchange` ada di `index.html` (guard sessionStorage).

## Izin/Sakit (Cuti & Sakit)
✅ Form permohonan: LeaveRequestPage selesai
✅ Admin approval: LeaveManagementPage selesai
✅ leaveService.js: create, getMy, get, approve, reject — selesai
✅ Migration DB: `20260731000000_create_leave_requests.sql`
✅ Enum migration: `20260731000002_add_izin_to_leave_type_enum.sql`
✅ Code commit & push ke GitHub

✅ **ENUM `leave_type` SUDAH ada `izin`** — live DB: izin/sakit/tahunan/bersalin/alasan_penting
✅ **RPC approve/reject berfungsi** — fix enum cast 27 Sep 2026 (lihat bagian atas)
❌ **Service role key sudah expired** — run SQL via Management API pakai token CLI (lihat `.tmp/sb_query.ps1`)

📝 **SQL untuk dijalankan di Supabase Dashboard → SQL Editor:**
```sql
ALTER TYPE leave_type ADD VALUE IF NOT EXISTS 'izin';
```

## Dashboard
✅ Dark-glass design (Robinhood style) selesai
⏳ Testing APK — belum

## Update Dialog
✅ Fix React error #310 — useEffect cleanup sebelum early return di `UpdateDialog.jsx`
✅ Fix OOM Gradle — `android/gradle.properties` → `org.gradle.jvmargs=-Xmx2048m`
✅ Bump version: `CURRENT_VERSION="1.6.6"`, `CURRENT_VERSION_CODE=18`
✅ Deploy Vercel: https://presensiku.vercel.app

## Remember Me & Biometric
✅ Strategy: localStorage (web) + `@capacitor/preferences` (APK native)
✅ Dynamic import dengan fallback localStorage
✅ UI checkbox "Ingat Saya" + "Gunakan Sidik Jari"

## WebAuthn (Rencana)
⏳ Belum dimulai — butuh Vercel Functions + DB table + kriptografi

---

## ⚠️ TARGET DEPLOYMENT — HARUS DIPAKAI
- **URL live utama:** `https://e-hadir-app.vercel.app` ← gunakan ini
- **Project Vercel:** `presensiku` (domain utama `e-hadir-app.vercel.app`; `presensiku-beige.vercel.app` alias transisi, jangan dihapus sebelum APK baru tersebar)
- **CI deploy otomatis** via GitHub Actions → Vercel `npx vercel --prod`
- ❌ **JANGAN deploy ke `presensiku.vercel.app`** — project lama, sudah tidak dipakai
- ✅ Commit `5b9db92` sudah berhasil deploy ke `presensiku-beige.vercel.app`

## Gradient Header (Standardisasi)
- ✅ Semua halaman employee sudah pakai gradient hero card header yang konsisten
- **Gradient:** `linear-gradient(160deg, #BF40FF 0%, #6600CC 35%, #2B0066 65%, #000000 100%)`
- **Border:** `rounded-b-[40px]`
- File yang diupdate:
  - `src/pages/employee/LeaveRequestPage.jsx` — diganti dari inline flex header → gradient card
  - `src/pages/employee/EmployeeSchedule.jsx` — diganti dari fixed top bar → gradient card
  - `src/pages/employee/EmployeeHistory.jsx` — sudah benar dari awal (tetap tidak diubah)
- Commit: `5b9db92` "feat(ui): standardize gradient hero card header on all employee menu pages"

---

## Cara Pakai
- Chat baru → ZCode baca file ini → langsung paham progress
- Selesai kerja → bilang **"catat progress"** → saya update file ini
- Tidak perlu ngetik manual

---

## 💾 Backup Database (8 Des 2026) — ✅ TERVERIFIKASI SEBAGIAN

**Status proyek (terverifikasi 2026-12-08 via Management API, read-only):** project `muhxylbcgvwxjzrbkgdc` ("ramahudson-cyber's Project"), region `ap-northeast-1`, status `ACTIVE_HEALTHY`, Postgres 17.6.1.127, dibuat 2026-06-10. `schema_migrations` remote: **121 versi** = 121 file lokal (terverifikasi via `SELECT count(*)`).

**⚠️ Plan Supabase: BELUM TERVERIFIKASI.** Endpoint Management API `project` tidak mengembalikan info plan/billing — plan proyek ini (Free/Pro/Team) dan status PITR **tidak bisa dipastikan dari sini**. Cek di Dashboard → Settings → Billing (plan) dan Database → Backups (jadwal backup/PITR yang aktif).
- Sebagai acuan umum (dokumentasi Supabase, bukan status proyek ini): Free = **tanpa backup otomatis dan tanpa PITR**; Pro = backup harian, retensi 7 hari, PITR add-on berbayar (~$100/bulan per 7 hari); Team = 14 hari; Enterprise = sampai 30 hari. **Artinya: kalau proyek ini ternyata Free, satu-satunya salinan data adalah backup manual di bawah.**
- Backup otomatis Supabase (bila ada) hanya mencakup database — bukan file Storage.

**Backup manual C1 (sudah dilakukan 2026-12-08, sudah diuji baca):**
- Lokasi: `~/workspace/e-hadir/backup-C1-2026-12-08/` — 28 file JSON (satu per tabel public) + `manifest.json`. Total **347 baris**; jumlah per tabel diverifikasi sama dengan `count(*)` live (assert di skrip, lolos semua).
- Metode: `SELECT *` semua 28 tabel public via Management API query endpoint (read-only), paginasi LIMIT 500 ORDER BY ctid. Skrip (bisa diulang): `~/workspace/e-hadir/backup_data.py`. Skema live tersimpan terpisah di `draft-baseline-migrasi/live-schema/` (14 file JSON).
- ⚠️ Backup berisi data sensitif (kode OTP di `otp_codes.json`, face encoding di `face_enrollments.json`, email/nama pegawai) — simpan lokal saja, jangan diunggah/dibagikan.

**Prosedur restore — ❌ BELUM PERNAH DIUJI.**
- Restore via platform (Dashboard → Database → Backups / PITR) belum pernah dilakukan dan belum bisa dipastikan tersedia (tergantung plan, lihat di atas).
- Restore manual dari JSON C1 (re-import ke DB) belum pernah dilakukan; belum ada skrip re-import.
- RTO/RPO tidak didefinisikan dan tidak teruji. Snapshot C1 adalah titik waktu 2026-12-08 — makin lama makin basi; data sesudah tanggal itu hanya ada di live (+ backup otomatis Supabase, bila ada).

**Yang belum dilakukan / tindak lanjut:**
1. Cek plan + jadwal backup/PITR di Dashboard, lalu catat hasilnya di sini.
2. Kalau Free: putuskan upgrade ke Pro (backup harian 7 hari) atau jadwalkan backup manual berkala (mis. bulanan / sebelum perubahan besar).
3. Uji restore sekali di proyek Supabase kosong terpisah sebelum mengandalkan backup apa pun.

---

## 🔁 Replay Penuh 119 Migrasi — Opsi C Disetujui (8 Des 2026)

**Keputusan (Rama, 2026-12-08): Opsi C — biarkan seperti sekarang + dokumentasikan.** Tidak ada perubahan kode/migrasi.

**Repo TIDAK bisa membangun ulang DB dari nol dengan satu `db push` berurutan.** Alasannya (terverifikasi empiris, probe Postgres lokal kosong — detail di `~/workspace/e-hadir/analisis-replay-penuh-119-migrasi.md`):
- Tabel inti dibuat lewat Dashboard/SQL Editor di awal proyek, bukan lewat migrasi — migrasi awal ditulis sebagai patch terhadap DB yang sudah berisi tabel itu.
- Replay berurutan gagal di file PERTAMA: `20260701004658_password_changed.sql` (ALTER TABLE `profiles` — `relation "profiles" does not exist`).
- `20260913000002_multi_tenant_rls_policies.sql` abort di baris 14 (helper `current_org_id()` merujuk `profiles` yang belum ada); dalam mode lanjut-tanpa-berhenti, blok DO-nya membentuk 18 policy dan **melewati diam-diam 26 policy** pada 10 tabel (`profiles` 5, `attendance` 3, `employee_schedules` 3, `announcements` 2, `system_settings` 2, `shifts` 2, `shift_schedules` 2, `positions` 2, `employment_statuses` 2, `audit_logs` 3). Total file: 45 `CREATE POLICY` = 44 di blok DO + 1 policy Storage.

**Yang C1 capai tetap berlaku:** semua objek inti tercatat di repo via baseline `20261208000000` + follow-up `20261208010000`, tervalidasi rebuild di `test_rebuild.py` (13 tabel, 142 kolom = live, 52 index = live, 12 tabel RLS aktif, 7 fungsi); riwayat remote 121 = 121 file lokal.

**Prosedur yang didukung bila suatu hari perlu DB baru (BUKAN `db push` berurutan):** bootstrap manual "baseline dulu" — jalankan baseline + follow-up (+ dependensi helper `20260913000001/02`) secara berurutan di proyek kosong, lalu terapkan migrasi-migrasi lain yang masih relevan; verifikasi objek vs dump live. Prosedur ini belum ditulis/diuji — ditulis saat dibutuhkan, bukan sekarang.

**Pemicu pengerjaan ulang:** butuh proyek staging/kedua; rencana disaster recovery yang mensyaratkan rebuild dari repo; atau dukungan squash/rebase migrasi resmi dari Supabase CLI. Bila terjadi, kerjakan sebagai proyek tersendiri dengan target `db push` berurutan lulus di proyek Supabase kosong — dan ukur dari nol, bukan dari asumsi.

**Yang TIDAK dipilih (dan kenapa):** Opsi A (baseline ber-version awal) menulis ulang riwayat tercatat 121=121 dan tidak menjamin replay lulus; Opsi B (duplikasi 26 policy ke migrasi baru) menduplikasi definisi keamanan paling sensitif dan tidak cukup sendirian — file pertama tetap gagal.
