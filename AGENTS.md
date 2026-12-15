# Konfigurasi Proyek — Hadir.Kuy

## ⚠️ Gaya Menulis Kode — WAJIB
- **Selalu pakai skill `ponytail` saat menulis kode** (fix, refactor, fitur baru, review).
  - Muat dulu lewat Skill tool di awal tugas coding, sebelum menyentuh file.
  - Prinsip: perubahan **sekecil mungkin yang tetap benar** — "kode terbaik adalah kode yang tidak pernah ditulis".
  - Jangan menambah fitur, abstraksi, atau file baru yang tidak diminta.
  - **TIDAK BOLEH dikorbankan demi kode pendek:** validasi, keamanan, error handling, aksesibilitas, dan guard absensi (jendela 15 menit, toleransi telat 0 menit, 2 record shift malam, perpanjangan lembur).
- Sebelum push perubahan logika, jalankan `ponytail-review` pada diff.
- User bisa atur intensitas: `ponytail lite | full | ultra` (default `full`, jangan `ultra` untuk file absensi).

## Shift Kerja
4 shift dengan jadwal per hari:

### Shift Pagi
| Hari | Jam |
|------|-----|
| Senin-Kamis | 07:30 - 14:00 WITA |
| Jumat | 07:30 - 11:00 WITA |
| Sabtu | 07:30 - 12:30 WITA |

### Shift Poli Sore
| Hari | Jam |
|------|-----|
| Senin-Kamis | 14:00 - 16:30 WITA |
| Jumat | Libur |
| Sabtu | Libur |

### Shift Siang
| Hari | Jam |
|------|-----|
| Senin-Kamis | 14:00 - 20:00 WITA |
| Jumat | 11:00 - 20:00 WITA |
| Sabtu | 12:30 - 20:00 WITA |

### Shift Malam (2 kali absen)
| Hari | Jam |
|------|-----|
| Senin-Kamis | 20:00 - 07:00 WITA |
| Jumat | 20:00 - 07:00 WITA |
| Sabtu | 20:00 - 07:00 WITA |
- Check-in 20:00 (record 1), check-out 07:00 besok (record 2)
- 2 record terpisah

## Aturan Absensi
- Toleransi telat: TIDAK ADA — telat dihitung mulai menit pertama setelah start_time (latest_check_in = start_time, dipaksa trigger)
- Jendela waktu absen masuk: hanya terbuka mulai 15 menit sebelum start_time (dipaksa guard server; tombol di client terkunci + countdown)
- Terlambat berapa pun tetap bisa absen selama belum lewat jam selesai shift (blokir 1 jam sudah dihapus)
- Absen masuk lembur di hari tanpa jadwal shift: telat dihitung vs jam mulai lembur terawal hari itu (slot approved terawal), status bisa "Terlambat", potongan tier `payroll_config.late_tiers` berlaku (migration 20261129000000)
- Telat melebihi batas tier terakhir ikut nominal tier terakhir (tanpa celah bebas potongan)
- Uang lembur JUGA dikurangi potongan telat (dobel penalti, disengaja) — migration 20261129010000
- Hari lembur yang DIIKUTI dihitung hari kerja penuh di statistik kehadiran (Home, Riwayat, slip): workdays + hadir naik bersamaan sehingga alpha & potongan alpha tidak berubah — migration 20261129020000
- Pegawai absen tanpa pilih shift (jadwal otomatis terbaca)
- Admin input jadwal per bulan (manual atau upload Excel)
- Perubahan shift: admin edit manual di aplikasi

## Role
- super_admin: akses penuh + pengaturan sistem
- admin_puskesmas: kelola pegawai & jadwal
- kepala_unit: melihat data unit
- pegawai: absen & dashboard sendiri

## Database
- Gunakan WITA (UTC+8) sebagai zona waktu
- **Shift tetap (sejak 2026-11-21)**: 4 jenis bawaan sistem — PG (Pagi), SR (Sore), SI (Siang), ML (Malam) dengan `is_system=true`. Admin instansi **tidak lagi membuat kode/nama shift**; hanya menyalakan/mematikan lewat kolom `shifts.is_active` (tab Kelola Shift) dan mengatur jam kerja di `shift_schedules`. Shift nonaktif tidak bisa dipilih untuk penugasan baru (SchedulingPage, Excel upload menolak). Kode legacy (mis. SNG) sudah dimigrasi ke kanonik (SNG→SI) dan dinonaktifkan.
- Tabel shift_schedules: jadwal per hari (day_of_week 0=Senin..6=Minggu)
  - latest_check_in = start_time (tanpa toleransi; dipaksa trigger shift_schedule_time_guard)
  - crosses_midnight = true untuk shift ML (malam)
- Tabel employee_schedules: (user_id, date, shift_code) — UNIQUE(user_id, date)
- Tabel attendance: shift_code (existing), schedule_match (boolean)

## Halaman & Route
- /admin/schedules → SchedulingPage (kalender bulanan + upload Excel)
- /admin/settings → PengaturanPage (tab "Kelola Shift" untuk edit shift_schedules)
- AttendancePage → otomatis baca shift dari employee_schedules & hitung terlambat

## Preview Workflow
- Sebelum commit perubahan UI, buat preview HTML dulu, buka via `Invoke-Item`
- Tunggu approval user sebelum commit & push

### Notes
- `Fingerprint` icon tidak ada di lucide-react v1.18.0
- Ikon sidik jari di dialog biometric berasal dari sistem OS (Android/iOS), bukan dari aplikasi
- Biometric hanya untuk APK native (`isNativePlatform() === true`)
- Pendaftaran sidik jari dilakukan di Settings HP, bukan di aplikasi
- Face ID (tanpa tombol): lihat ke layar
- Touch ID (tombol home): tempel jari ke tombol bundar

## ⚠️ TARGET DEPLOYMENT — HARUS DIPAKAI
- **URL live utama:** `https://e-hadir-app.vercel.app`
- **URL lama transisi:** `https://presensiku-beige.vercel.app` — pertahankan sebagai alias/redirect sampai APK baru tersebar dan pengguna PWA pindah, baru hapus
- **Project name di Vercel:** `presensiku`
- ❌ **JANGAN deploy ke `presensiku.vercel.app`** — itu project lama yang sudah tidak dipakai
- ✅ Setelah `git push`, pastikan CI deploying ke project `presensiku` (cek via `gh run` / log CI)

## Progress & Catatan
Untuk detail progress terkini dan catatan penting, lihat:
- **AI-NOTES.md** — progress terbaru yang perlu AI tau sebelum mulai kerja
- **PLAN.md** — execution plan lengkap semua task
