// Preferensi notifikasi per perangkat (localStorage).
// Default semua AKTIF — sama seperti perilaku aplikasi sebelum halaman
// pengaturan ini ada; mematikan bersifat opt-out, bukan opt-in.
const KEYS = {
  reminderIn: "ehadir_notif_reminder_in",
  reminderOut: "ehadir_notif_reminder_out",
  reminderSound: "ehadir_notif_reminder_sound",
  announcementPush: "ehadir_notif_announcement_push",
};

function readPref(key) {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function writePref(key, on) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // Penyimpanan diblokir/penuh — preferensi tidak tersimpan, perilaku tetap aktif.
  }
}

export function isReminderInEnabled() { return readPref(KEYS.reminderIn); }
export function setReminderInEnabled(on) { writePref(KEYS.reminderIn, on); }
export function isReminderOutEnabled() { return readPref(KEYS.reminderOut); }
export function setReminderOutEnabled(on) { writePref(KEYS.reminderOut, on); }
export function isReminderSoundEnabled() { return readPref(KEYS.reminderSound); }
export function setReminderSoundEnabled(on) { writePref(KEYS.reminderSound, on); }
export function isAnnouncementPushEnabled() { return readPref(KEYS.announcementPush); }
export function setAnnouncementPushEnabled(on) { writePref(KEYS.announcementPush, on); }
