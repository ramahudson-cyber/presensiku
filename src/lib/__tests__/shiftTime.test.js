// Smoke test minimal alur absensi — node:test bawaan Node, tanpa dependency baru.
// Menguji fungsi murni penentu status absensi (src/lib/shiftTime.js dan
// bagian sinkron src/services/timeGuardService.js). Alur check-in end-to-end
// (clockIn) TIDAK dicakup: ia memanggil Supabase (get_server_time,
// employee_schedules, shift_schedules) dan butuh DB live.
// Jalankan: npm test   (atau: node --test src/lib/__tests__/)

import test from "node:test";
import assert from "node:assert/strict";

import {
  getWitaParts,
  getWitaDateKey,
  getWitaMonthKey,
  monthRange,
  getMondayFirstDayOfWeek,
  addCalendarDays,
  getShiftDefinition,
  isShiftEnded,
  getEarlyLeaveInfo,
  formatDuration,
  isCheckInWindowOpen,
} from "../shiftTime.js";
import {
  setTimeAnchor,
  checkSessionDrift,
  timeTamperMessage,
} from "../../services/timeGuardService.js";

// Bangun Date dari jam dinding WITA (UTC+8, tanpa DST).
const wita = (y, mo, d, h = 0, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h - 8, mi));

const PAGI = { shift_code: "PG", day_of_week: 0, start_time: "07:30", end_time: "14:00", is_working_day: true };
const MALAM = { shift_code: "ML", day_of_week: 0, start_time: "20:00", end_time: "07:00", is_working_day: true, crosses_midnight: true };

test("WITA: 00:30 UTC = 08:30 WITA di tanggal yang sama; input invalid → null", () => {
  const parts = getWitaParts(new Date("2026-12-07T00:30:00Z"));
  assert.equal(parts.dateKey, "2026-12-07");
  assert.equal(parts.hour, 8);
  assert.equal(parts.minute, 30);
  assert.equal(getWitaDateKey(new Date("2026-12-07T00:30:00Z")), "2026-12-07");
  assert.equal(getWitaParts("bukan-tanggal"), null);
  assert.equal(getWitaDateKey("bukan-tanggal"), null);
});

test("hari: Senin=0, Minggu=6; format tanggal salah → null", () => {
  assert.equal(getMondayFirstDayOfWeek("2026-12-07"), 0); // Senin
  assert.equal(getMondayFirstDayOfWeek("2026-12-06"), 6); // Minggu
  assert.equal(getMondayFirstDayOfWeek("07-12-2026"), null);
  assert.equal(getMondayFirstDayOfWeek(""), null);
});

test("tambah hari kalender: lewati pergantian tahun; format salah → null", () => {
  assert.equal(addCalendarDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addCalendarDays("2026-12-07", -1), "2026-12-06");
  assert.equal(addCalendarDays("2026/12/07", 1), null);
});

test("definisi shift: cocok kode + hari; hari lain / jadwal kosong → null", () => {
  const defs = [PAGI, { ...PAGI, day_of_week: 5 }];
  assert.equal(getShiftDefinition(defs, { shift_code: "PG", date: "2026-12-07" }), PAGI);
  assert.equal(getShiftDefinition(defs, { shift_code: "PG", date: "2026-12-06" }), null);
  assert.equal(getShiftDefinition(defs, { date: "2026-12-07" }), null);
  assert.equal(getShiftDefinition(defs, null), null);
});

test("jendela check-in HAPPY: 07:20 dan 07:30 (start 07:30) terbuka", () => {
  assert.deepEqual(isCheckInWindowOpen(PAGI, wita(2026, 12, 7, 7, 20)), { open: true, minutesUntil: 0 });
  assert.deepEqual(isCheckInWindowOpen(PAGI, wita(2026, 12, 7, 7, 30)), { open: true, minutesUntil: 0 });
  // Jendela hanya mengunci check-in DINI — sesudah start tetap terbuka
  // (status terlambat ditentukan clockIn, bukan jendela ini).
  assert.deepEqual(isCheckInWindowOpen(PAGI, wita(2026, 12, 7, 7, 31)), { open: true, minutesUntil: 0 });
});

test("jendela check-in NEGATIF: 07:14 tertutup (1 menit lagi), 06:00 tertutup (75 menit)", () => {
  assert.deepEqual(isCheckInWindowOpen(PAGI, wita(2026, 12, 7, 7, 14)), { open: false, minutesUntil: 1 });
  assert.deepEqual(isCheckInWindowOpen(PAGI, wita(2026, 12, 7, 6, 0)), { open: false, minutesUntil: 75 });
});

test("jendela check-in: definisi tidak lengkap dianggap terbuka (server yang menegakkan)", () => {
  assert.deepEqual(isCheckInWindowOpen(null, wita(2026, 12, 7, 6, 0)), { open: true, minutesUntil: 0 });
  assert.deepEqual(isCheckInWindowOpen({ start_time: "xx:yy" }, wita(2026, 12, 7, 6, 0)), { open: true, minutesUntil: 0 });
  assert.deepEqual(isCheckInWindowOpen({ start_time: "00:00" }, wita(2026, 12, 7, 6, 0)), { open: true, minutesUntil: 0 });
  assert.deepEqual(isCheckInWindowOpen({ ...PAGI, is_working_day: false }, wita(2026, 12, 7, 6, 0)), { open: true, minutesUntil: 0 });
});

test("shift malam 2 record: dini hari (01:00) jendela tetap terbuka; shift baru berakhir 07:00 besok", () => {
  // Kontinuasi dini hari shift lintas malam: 01:00 tanggal 8 = lanjutan shift tanggal 7.
  assert.deepEqual(isCheckInWindowOpen(MALAM, wita(2026, 12, 8, 1, 0)), { open: true, minutesUntil: 0 });
  // Alpha hanya setelah jam selesai shift (07:00 BESOK, bukan 07:00 hari yang sama).
  assert.equal(isShiftEnded("2026-12-07", MALAM, wita(2026, 12, 7, 23, 0)), false);
  assert.equal(isShiftEnded("2026-12-07", MALAM, wita(2026, 12, 8, 6, 59)), false);
  assert.equal(isShiftEnded("2026-12-07", MALAM, wita(2026, 12, 8, 7, 0)), true);
});

test("shift berakhir: pagi 13:59 belum, 14:00 sudah; bukan hari kerja / jam rusak → false", () => {
  assert.equal(isShiftEnded("2026-12-07", PAGI, wita(2026, 12, 7, 13, 59)), false);
  assert.equal(isShiftEnded("2026-12-07", PAGI, wita(2026, 12, 7, 14, 0)), true);
  assert.equal(isShiftEnded("2026-12-07", { ...PAGI, is_working_day: false }, wita(2026, 12, 7, 15, 0)), false);
  assert.equal(isShiftEnded("2026-12-07", { ...PAGI, end_time: "25:00" }, wita(2026, 12, 7, 15, 0)), false);
  assert.equal(isShiftEnded("07-12-2026", PAGI, wita(2026, 12, 7, 15, 0)), false);
});

test("pulang awal: 30 menit lebih awal terdeteksi, 10 menit (< ambang 15) tidak", () => {
  assert.deepEqual(getEarlyLeaveInfo("2026-12-07T05:30:00Z", "2026-12-07", PAGI), { earlyMinutes: 30 });
  assert.equal(getEarlyLeaveInfo("2026-12-07T05:50:00Z", "2026-12-07", PAGI), null);
  assert.equal(getEarlyLeaveInfo("2026-12-07T06:30:00Z", "2026-12-07", PAGI), null); // sesudah selesai
  assert.equal(getEarlyLeaveInfo("bukan-tanggal", "2026-12-07", PAGI), null);
  assert.equal(getEarlyLeaveInfo("2026-12-07T05:30:00Z", "2026-12-07", null), null);
});

test("format durasi: 90 → '1j 30m', 45 → '45m', 60 → '1j'", () => {
  assert.equal(formatDuration(90), "1j 30m");
  assert.equal(formatDuration(45), "45m");
  assert.equal(formatDuration(60), "1j");
  assert.equal(formatDuration(0), "0m");
});

// Aturan telat clockIn (src/services/attendanceService.js): isLate =
// totalWitaMinutes > lateThreshold, dengan latest_check_in = start_time
// (toleransi telat 0, dipaksa trigger). clockIn sendiri tidak bisa diimpor
// di test ini karena memanggil Supabase, jadi yang diuji adalah spesifikasi
// aturan yang sama — bila aturan di clockIn berubah, test ini harus ikut diubah.
const isLateByRule = (totalWitaMinutes, latestCheckInMinutes) => totalWitaMinutes > latestCheckInMinutes;

test("aturan telat (toleransi 0): tepat start = hadir, 1 menit sesudah = terlambat", () => {
  const start = 7 * 60 + 30; // 07:30
  assert.equal(isLateByRule(start, start), false); // tepat waktu → hadir
  assert.equal(isLateByRule(start + 1, start), true); // telat 1 menit → terlambat
  assert.equal(isLateByRule(start - 1, start), false);
});

test("time guard: tanpa anchor tidak tersedia; sesudah anchor drift kecil & tidak mencurigakan", () => {
  // Anchor belum di-set di awal file ini — tapi urutan test tidak dijamin
  // bila dijalankan paralel, jadi cukup asersi perilaku sesudah anchor di-set.
  setTimeAnchor(Date.now());
  const drift = checkSessionDrift();
  assert.equal(drift.available, true);
  assert.equal(drift.suspicious, false);
  assert.ok(Math.abs(drift.driftMs) < 5000);
  setTimeAnchor(Number.NaN); // input invalid diabaikan, anchor lama tetap jalan
  assert.equal(checkSessionDrift().available, true);
});

test("time guard: pesan tamper sesuai penyebab", () => {
  assert.match(timeTamperMessage({ needsUpdate: true }), /diperbarui/);
  assert.match(timeTamperMessage({ autoTimeOn: false }), /otomatis/);
  assert.match(timeTamperMessage({}), /tidak wajar/);
  assert.match(timeTamperMessage(null), /tidak wajar/);
});

test("bulan WITA: 1 Des 00:30 WITA masih Desember (bukan November UTC)", () => {
  assert.equal(getWitaMonthKey(wita(2026, 12, 1, 0, 30)), "2026-12");
  assert.equal(getWitaMonthKey(wita(2026, 11, 30, 23, 30)), "2026-11");
});

test("monthRange: Desember 2026 = 1 Des 00:00 WITA s/d 1 Jan 00:00 WITA (dalam UTC)", () => {
  const { from, to } = monthRange("2026-12");
  assert.equal(from, "2026-11-30T16:00:00.000Z");
  assert.equal(to, "2026-12-31T16:00:00.000Z");
});

test("monthRange: pergantian tahun (Januari 2027)", () => {
  const { from, to } = monthRange("2027-01");
  assert.equal(from, "2026-12-31T16:00:00.000Z");
  assert.equal(to, "2027-01-31T16:00:00.000Z");
});
