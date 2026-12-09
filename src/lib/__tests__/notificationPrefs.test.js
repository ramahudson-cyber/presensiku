// Smoke test preferensi notifikasi — node:test bawaan Node, tanpa dependency baru.
// Menguji satu-satunya logika baru yang berisiko: toggle on/off pengingat harus
// benar-benar menyembunyikan pengingat di aplikasi (bukan sekadar mengubah
// tampilan saklar). Penjadwalan native (Capacitor LocalNotifications) dan
// push FCM TIDAK dicakup: butuh APK/browser live.
// Jalankan: npm test   (atau: node --test src/lib/__tests__/)

import test from "node:test";
import assert from "node:assert/strict";

// localStorage tidak ada di Node — shim memori secukupnya.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

import {
  isReminderInEnabled, setReminderInEnabled,
  isReminderOutEnabled, setReminderOutEnabled,
  isAnnouncementPushEnabled, setAnnouncementPushEnabled,
} from "../notificationPrefs.js";
import { getShiftReminderInfo, getShiftEndReminderInfo } from "../notificationReminder.js";

// Bangun Date dari jam dinding WITA (UTC+8, tanpa DST).
const wita = (y, mo, d, h = 0, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h - 8, mi));

// Senin 2026-12-07, shift Pagi 07:30–14:00 (day_of_week 0 = Senin).
const DEFS = [{ shift_code: "PG", day_of_week: 0, start_time: "07:30", end_time: "14:00", is_working_day: true, crosses_midnight: false }];
const SCHED = { shift_code: "PG" };

test("preferensi default aktif semua", () => {
  store.clear();
  assert.equal(isReminderInEnabled(), true);
  assert.equal(isReminderOutEnabled(), true);
  assert.equal(isAnnouncementPushEnabled(), true);
});

test("mematikan pengingat masuk menyembunyikan kartu pengingat masuk", () => {
  store.clear();
  // 07:27 — 3 menit sebelum shift, dalam jendela pengingat (<= 5 menit).
  const now = wita(2026, 12, 7, 7, 27);
  assert.equal(getShiftReminderInfo(now, SCHED, DEFS, null).show, true);
  setReminderInEnabled(false);
  assert.equal(isReminderInEnabled(), false);
  assert.equal(getShiftReminderInfo(now, SCHED, DEFS, null).show, false);
  setReminderInEnabled(true);
  assert.equal(getShiftReminderInfo(now, SCHED, DEFS, null).show, true);
});

test("mematikan pengingat pulang menyembunyikan pengingat pulang", () => {
  store.clear();
  // Tepat 14:00, sudah absen masuk, belum absen pulang.
  const now = wita(2026, 12, 7, 14, 0);
  const att = { clock_in_time: "07:30", clock_out_time: null };
  assert.equal(getShiftEndReminderInfo(now, SCHED, DEFS, att).show, true);
  setReminderOutEnabled(false);
  assert.equal(isReminderOutEnabled(), false);
  assert.equal(getShiftEndReminderInfo(now, SCHED, DEFS, att).show, false);
  // Toggle masuk tidak memengaruhi pengingat pulang, dan sebaliknya.
  setReminderOutEnabled(true);
  setReminderInEnabled(false);
  assert.equal(getShiftEndReminderInfo(now, SCHED, DEFS, att).show, true);
  setReminderInEnabled(true);
});

test("toggle push pengumuman hanya menyimpan preferensi", () => {
  store.clear();
  setAnnouncementPushEnabled(false);
  assert.equal(isAnnouncementPushEnabled(), false);
  setAnnouncementPushEnabled(true);
  assert.equal(isAnnouncementPushEnabled(), true);
});
