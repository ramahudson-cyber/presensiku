# Rencana Eksekusi — SIAP Puskesmas Ampenan

> Dibuat: 2 Juli 2026
> Status: **Sedang dikerjakan**

---

## ⏭️ PEKERJAAN TERTUNDA (per 26 Des 2026) — lanjutkan di rumah

Repo sudah sinkron: cukup `git pull` di laptop rumah. Release terakhir **v1.9.3** (versionCode 43, webVersionCode 181).

### T1. Uji guard mock location di Android yang belum diuji
Sudah terbukti jalan: Android 9 (API 28), 11 (API 30, HP fisik), 14 (API 34).
**Belum pernah dijalankan sama sekali**: Android 7 (API 24), 8 (API 26), 10 (API 29), 12 (API 31), 13 (API 33).

Risiko utama di Android 7-8: polyfill di `index.html` saat ini **hanya `globalThis`**. WebView lama yang belum ter-update via Play Store bisa kekurangan API runtime lain (`Object.fromEntries`, `Array.flat`, `String.padStart`). Kalau layar putih lagi, baca `adb logcat | grep Capacitor/Console` lalu tambahkan polyfill yang kurang.

Langkah:
```bash
# JAVA_HOME & ANDROID_HOME wajib (lihat AI-NOTES.md bagian Emulator)
sdkmanager "system-images;android-24;google_apis;x86_64" "system-images;android-31;google_apis;x86_64"
avdmanager create avd -n a24 -k "system-images;android-24;google_apis;x86_64" -d pixel_5
emulator -avd a24
# ubah abiFilters ke x86_64 sementara, build, KEMBALIKAN ke arm64-v8a
```

### T2. Buktikan jalur BLOKIR (`fixMocked=true`) di emulator
**`adb emu geo fix` TIDAK menandai lokasi sebagai mock** → `Location.isMock()` tetap `false`, jadi overlay blokir tidak pernah terpicu di emulator. Yang teruji di emulator baru "lolos saat app cuma terpilih", belum "blokir saat aktif". Blokir hanya terbukti di HP fisik Samsung Android 11.

Perlu APK mock kecil yang memanggil `LocationManager.setTestProviderLocation()`:
1. `adb shell appops set <pkg-mock> MOCK_LOCATION allow`
2. `adb shell settings put secure mock_location_app <pkg-mock>`
3. Jalankan aplikasinya → ia memancarkan lokasi palsu
4. Buka e-Hadir → harus muncul overlay "Lokasi Palsu Terdeteksi"

### T3. Uji penuh di HP setelah v1.9.3
v1.9.3 sudah terpasang di SM-A207F dan Welcome tampil normal (26 Des). Belum diuji login + absen penuh.

---

## Task 1: ~~Face Recognition (Pencocokan Wajah di Absensi)~~ — **DIHAPUS**

Tidak jadi pakai face recognition. Cukup device binding + Android ID.

---

## Task 2: Android APK (Capacitor + Android ID Device Binding) — **SELESAI**

**Tujuan:** Pegawai Android pakai APK, device binding pake Android ID (bukan fingerprint browser)

### Files to Create/Modify

| File | Action | Keterangan |
|------|--------|------------|
| `capacitor.config.ts` | **Baru** | Konfigurasi Capacitor |
| `src/services/deviceService.js` | **Ubah** | Platform-aware getDeviceInfo: Android → Device.getId(), iOS → WebAuthn, Web → fingerprint fallback |
| `src/lib/devicePlatform.js` | **Baru** | Helper: `isAndroidCapacitor()`, `isiOS()` |
| `supabase/migrations/xxx_device_type.sql` | **Baru** | Tambah kolom `device_type` (`android`/`ios`/`web`) di `device_requests` & `user_devices` |
| `src/pages/admin/PengaturanPage.jsx` | **Ubah** | Tampilkan device_type badge di device list & approval |
| `src/pages/auth/LoginPage.jsx` | **Ubah** | Hapus FingerprintJS preload, panggil deviceService baru |

### Command Sequence
```bash
# Install dependencies (sudah ada di package.json)
npm install @capacitor/device

# Init Capacitor
npx cap init SIAP Puskesmas com.puskesmas.siap

# Add Android platform
npx cap add android

# Build web app
npm run build

# Sync ke Android
npx cap sync android

# Build APK (via Android Studio)
npx cap open android
# → Android Studio → Build → Build Bundle(s) / APK(s) → Build APK

# Atau command line:
cd android
./gradlew assembleDebug
# Hasil: android/app/build/outputs/apk/debug/app-debug.apk
```

### Distribusi APK
1. Upload `app-debug.apk` atau `app-release.apk` ke Google Drive
2. Set "Anyone with link can view"
3. Share link ke pegawai via WhatsApp/Telegram
4. Atau taruh di folder `public/apk/` dan buat halaman `/download-apk`

### Device Binding Logic
```js
// Output: { deviceId, deviceName, deviceOs, deviceBrowser, deviceType }
if (Capacitor.isNativePlatform()) {
  // Android: Device.getId().uuid
  // deviceType = "android"
} else if (isiOS()) {
  // WebAuthn + device UUID
  // deviceType = "ios"
} else {
  // FingerprintJS (existing)
  // deviceType = "web"
}
```

---

## Task 3: iOS PWA + WebAuthn (Face ID Device Binding)

**Tujuan:** Pegawai iPhone pakai PWA, device binding pake Face ID / Touch ID via WebAuthn

### Files to Create/Modify

| File | Action | Keterangan |
|------|--------|------------|
| `src/services/deviceService.js` | **Ubah** | Tambah `registerWebAuthn()`, `authenticateWebAuthn()` |
| `src/pages/auth/LoginPage.jsx` | **Ubah** | Tambah step webauthn + prompt Face ID |
| `api/webauthn-register.js` | **Baru** | Serverless function: generate WebAuthn registration options + verify |
| `api/webauthn-login.js` | **Baru** | Serverless function: generate WebAuthn authentication options + verify |
| `supabase/migrations/xxx_passkeys.sql` | **Baru** | Tabel `passkeys` (user_id, public_key, credential_id, device_name) |
| `package.json` | **Ubah** | Tambah `@simplewebauthn/browser`, `@simplewebauthn/server` |

### Logic
1. Login pertama dari iPhone → setelah OTP berhasil → registrasi WebAuthn → prompt Face ID → simpan public key
2. Login berikutnya → prompt Face ID → verify signature → cocok → langsung masuk
3. Coba dari iPhone lain → gak punya private key → gagal → harus OTP lagi

---

## Task 4: Update Admin Panel

| File | Perubahan |
|------|-----------|
| `src/pages/admin/PengaturanPage.jsx` | Tambah kolom `device_type` di device list + approval tab |
| `src/pages/admin/EmployeesPage.jsx` | Tambah status "Sudah Registrasi Wajah" / "Belum" |

---

## Urutan Pengerjaan

```
~~1. Task 1: Face Recognition — DIHAPUS~~

1. Task 2: Android APK + Device Binding — ✓ SELESAI

2. Task 3: iOS WebAuthn
   - Buat migration SQL (passkeys)
   - Buat serverless functions (webauthn-register, webauthn-login)
   - Update deviceService.js + LoginPage.jsx

3. Task 4: Admin panel updates
   - Update PengaturanPage.jsx
   - Update EmployeesPage.jsx

4. Testing + Deploy
   - Build APK + upload
   - Push ke GitHub
   - Vercel auto-deploy
```

---

## ⚠️ CATATAN PENGEMBANGAN (STATUS PROTEKSI)
- [x] Proteksi Rute `/employee` (ProtectedRoute & PlatformGuard) saat ini **DIMATIKAN** untuk testing.
- [ ] **HARUS DI-AKTIFKAN KEMBALI** sebelum aplikasi siap untuk produksi.

---

## Cara Lanjut Besok

Buka folder project lalu bilang ke AI:

> **"Lanjut rencana, mulai dari task 3"**

---

## Task Baru: Izin/Sakit (Cuti & Sakit) — **SELESAI**

**Tujuan:** Pegawai bisa buat permohonan izin/sakit, admin bisa approve/reject

### Files Created/Modified
| File | Action | Keterangan |
|------|--------|------------|
| `src/pages/employee/LeaveRequestPage.jsx` | **Baru** | Form permohonan izin/sakit (start_date, end_date, leave_type, notes) |
| `src/pages/admin/LeaveManagementPage.jsx` | **Baru** | Admin approval list + approve/reject action |
| `src/services/leaveService.js` | **Baru** | CRUD leave requests: create, getMy, get, approve, reject |
| `src/components/BottomNav.jsx` | **Ubah** | Tambah menu "Izin/Sakit" (ClipboardList icon) |
| `supabase/migrations/20260731000000_create_leave_requests.sql` | **Baru** | Tabel leave_requests + RPC approve/reject + function auto-insert attendance |
| `supabase/migrations/20260731000002_add_izin_to_leave_type_enum.sql` | **Baru** | ALTER TYPE leave_type ADD VALUE 'izin' |

### Status
- ✅ UI selesai (form + admin page)
- ✅ Service layer selesai
- ✅ Migration selesai
- ⏳ Tinggal run SQL di Supabase Dashboard: `ALTER TYPE leave_type ADD VALUE IF NOT EXISTS 'izin';`

---

## Task Baru: Halaman Keamanan Absensi (Pantauan Fake GPS) — **SELESAI**

**Tujuan:** Admin instansi & super_admin bisa melihat jejak kecurangan absensi (fake GPS, akurasi mencurigakan, emulator/rooted, kecepatan tidak wajar) — termasuk percobaan yang DITOLAK, yang sebelumnya tidak meninggalkan jejak yang bisa dibaca.

### Latar belakang audit
- `attendance_security_events` + RPC `log_attendance_security_event` sudah ada dan RLS-nya sudah mengizinkan admin, tetapi **tidak ada satu pun pembaca di `src/`**.
- Penolakan `suspicious_accuracy` (mis. "Akurasi GPS mencurigakan 1.0m"), heuristik lokal `accuracy<3 && altitude null/0`, dan plugin hilang hanya menampilkan error di HP — tidak dicatat.
- `attendance.mock_flag`, `client_integrity`, `integrity_verdict`, velocity tersimpan tapi tidak dirender/difilter/diekspor.

### Files Created/Modified
| File | Action | Keterangan |
|------|--------|------------|
| `src/pages/admin/SecurityAttendancePage.jsx` | **Baru** | Ringkasan 4 kartu + Panel Pelanggaran + Panel Absen Berflag + filter + detail BottomSheet + export Excel |
| `src/routes/AppRoutes.jsx` | Ubah | Route `keamanan-absensi`, guard `super_admin`/`admin`/`admin_puskesmas` |
| `src/components/Sidebar.jsx` | Ubah | Menu "Keamanan Absensi" (ikon `ShieldAlert`), hanya role di atas |
| `src/pages/attendance/AttendancePage.jsx` | Ubah | Catat `SUSPICIOUS_ACCURACY`, `FAKE_LOCATION_REJECTED`, `APP_INTEGRITY_MISSING` (best-effort, throttle 5 menit) + sertakan koordinat di payload event |
| `public/version.json` | Ubah | `webVersionCode` 25 → 26 |
| `src/services/updateService.js` | Ubah | `CURRENT_WEB_VERSION_CODE` 26 |

### Tidak diubah
Logika blokir absen, RLS, migrasi DB, `api/*`, email/OTP, data lokasi.

### Status
- ✅ Halaman + route + menu
- ✅ Pencatatan event penolakan
- ✅ Build hijau
- ✅ Deploy web (CI ke `presensiku-beige`)
