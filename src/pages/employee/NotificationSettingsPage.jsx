import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { getServerTime, getMySchedules, getShiftSchedules } from "../../services/attendanceService";
import { getAttendanceByDate } from "../../services/sanggahService";
import { getUnreadAnnouncementCount } from "../../services/announcementService";
import {
  isNative, scheduleShiftReminders, cancelShiftReminders,
  registerWebPush, registerPushNotifications, requestNotificationPermission,
  unregisterAnnouncementPush,
} from "../../services/pushNotificationService";
import {
  isReminderInEnabled, setReminderInEnabled,
  isReminderOutEnabled, setReminderOutEnabled,
  isReminderSoundEnabled, setReminderSoundEnabled,
  isAnnouncementPushEnabled, setAnnouncementPushEnabled,
} from "../../lib/notificationPrefs";
import { getWitaDateKey } from "../../lib/shiftTime";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import EmployeeAppBar from "../../components/EmployeeAppBar";
import { BellRing, Sunset, Volume2, Megaphone, Bell, ChevronRight, Loader2 } from "lucide-react";

const T = {
  bg: "#F4F2FB", surface: "#FFFFFF", border: "rgba(31,41,55,0.08)",
  text: "#0F172A", textSec: "#475569", textMuted: "#94A3B8",
  accent: "#2F8BF8",
};

/** Saklar on/off gaya iOS — trek 44x22, tombol 18px. Area sentuh tetap
    48x44; status terbaca screen reader. */
function ToggleRow({ icon, title, checked, busy, disabled, onToggle, label, hint }) {
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="shrink-0 grid place-items-center" style={{ color: T.text }} aria-hidden="true">{icon}</span>
        <span className="flex-1 min-w-0 text-sm font-semibold truncate" style={{ color: T.text }}>{title}</span>
        {busy ? (
          <span className="w-12 h-11 grid place-items-center shrink-0" aria-label="Memproses">
            <Loader2 size={20} className="animate-spin" style={{ color: T.accent }} />
          </span>
        ) : (
          <button type="button" role="switch" aria-checked={checked} aria-label={label}
            disabled={disabled}
            onClick={onToggle}
            className="relative w-12 h-11 shrink-0 outline-none rounded-full focus-visible:ring-2 focus-visible:ring-[#2F8BF8]"
            style={{ opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer" }}>
            <span className="absolute left-[2px] top-1/2 -translate-y-1/2 w-11 h-[22px] rounded-full transition-colors"
              style={{ background: checked ? T.accent : "#CBD5E1" }}>
              <span className="absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all"
                style={{ left: checked ? 24 : 2 }} />
            </span>
          </button>
        )}
      </div>
      {hint && (
        <p className="mt-2 text-xs leading-relaxed" style={{ color: "#B45309" }}>{hint}</p>
      )}
    </div>
  );
}

export default function NotificationSettingsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isPegawai = user?.role === "pegawai";
  const inboxPath = isPegawai ? "/employee/notifications" : "/admin/notifications";
  const profilePath = isPegawai ? "/employee/profile" : "/admin/profile";
  const native = isNative();

  const [prefs, setPrefs] = useState(() => ({
    in: isReminderInEnabled(),
    out: isReminderOutEnabled(),
    sound: isReminderSoundEnabled(),
    push: isAnnouncementPushEnabled(),
  }));
  const [busy, setBusy] = useState(null);
  const [permission, setPermission] = useState(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const [unreadCount, setUnreadCount] = useState(0);
  // Data jadwal hari ini — hanya diambil saat dibutuhkan (perangkat native),
  // supaya halaman ini tidak menambah 4 query di setiap buka.
  const dataRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    getUnreadAnnouncementCount(user.id)
      .then((n) => { if (!cancelled) setUnreadCount(n); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleBack = () => {
    if (location.key && location.key !== "default") return navigate(-1);
    navigate(profilePath);
  };

  const ensureScheduleData = () => {
    if (!dataRef.current) {
      dataRef.current = (async () => {
        const todayKey = getWitaDateKey();
        const [serverNow, schedRows, defs, att] = await Promise.all([
          getServerTime(),
          getMySchedules(user.id, todayKey, todayKey),
          getShiftSchedules(),
          getAttendanceByDate(user.id, todayKey),
        ]);
        return { serverNow, schedule: schedRows[0] || null, defs, attendance: att };
      })();
    }
    return dataRef.current;
  };

  // Pengingat disimpan dulu (selalu berhasil), lalu pengingat native hari ini
  // dibatalkan dan dijadwalkan ulang sesuai pengaturan baru. Bila penjadwalan
  // ulang gagal, pengaturan tetap tersimpan — dashboard akan menjadwalkan
  // ulang saat dibuka berikutnya.
  const applyReminderChange = async (key, next) => {
    const setters = { in: setReminderInEnabled, out: setReminderOutEnabled, sound: setReminderSoundEnabled };
    setters[key](next);
    setPrefs((p) => ({ ...p, [key]: next }));
    if (!native) return;
    setBusy(key);
    try {
      const data = await ensureScheduleData();
      await cancelShiftReminders();
      await scheduleShiftReminders(data.serverNow, data.schedule, data.defs, data.attendance);
    } catch (err) {
      toast.warning("Pengaturan tersimpan, tapi pengingat hari ini gagal diperbarui. Buka dashboard untuk menjadwalkan ulang.");
    } finally {
      setBusy(null);
    }
  };

  const applyPushChange = async (next) => {
    setBusy("push");
    try {
      if (next) {
        // Buka dulu agar guard di dalam register tidak menolak (pref masih off).
        setAnnouncementPushEnabled(true);
        let ok = false;
        try {
          if (native) {
            const granted = await requestNotificationPermission();
            if (granted) ok = await registerPushNotifications(user.id);
          } else {
            ok = await registerWebPush(user.id);
          }
        } catch {
          ok = false;
        }
        setPermission(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
        if (!ok) {
          setAnnouncementPushEnabled(false);
          toast.warning(
            !native && typeof Notification !== "undefined" && Notification.permission === "denied"
              ? "Izin notifikasi ditolak di browser — aktifkan di pengaturan situs browser."
              : "Notifikasi push tidak dapat diaktifkan di perangkat ini."
          );
          return;
        }
        setPrefs((p) => ({ ...p, push: true }));
      } else {
        await unregisterAnnouncementPush(user.id);
        setAnnouncementPushEnabled(false);
        setPrefs((p) => ({ ...p, push: false }));
      }
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal mengubah pengaturan"));
    } finally {
      setBusy(null);
    }
  };

  const pushDenied = !native && permission === "denied";

  return (
    <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-24" style={{ background: T.bg }}>
      <EmployeeAppBar title="Notifikasi" size="compact" onBack={handleBack} />
      <div className="max-w-md mx-auto px-4 mt-4 space-y-5">

        {/* Pengingat Absensi — judul di luar kartu, tanpa tagline */}
        <section aria-label="Pengingat absensi">
          <h2 className="px-1 pb-2 text-sm font-bold" style={{ color: T.text }}>Pengingat Absensi</h2>
          <div className="rounded-3xl bg-white divide-y divide-slate-100" style={{ border: `1px solid ${T.border}` }}>
            <ToggleRow icon={<BellRing size={20} />} title="Pengingat absen masuk"
              label="Pengingat absen masuk"
              checked={prefs.in} busy={busy === "in"}
              onToggle={() => applyReminderChange("in", !prefs.in)} />
            <ToggleRow icon={<Sunset size={20} />} title="Pengingat absen pulang"
              label="Pengingat absen pulang"
              checked={prefs.out} busy={busy === "out"}
              onToggle={() => applyReminderChange("out", !prefs.out)} />
            <ToggleRow icon={<Volume2 size={20} />} title="Suara & getar"
              label="Suara dan getar pengingat"
              checked={prefs.sound} busy={busy === "sound"}
              onToggle={() => applyReminderChange("sound", !prefs.sound)} />
          </div>
        </section>

        {/* Pengumuman — judul di luar kartu, tanpa tagline */}
        <section aria-label="Pengumuman">
          <h2 className="px-1 pb-2 text-sm font-bold" style={{ color: T.text }}>Pengumuman</h2>
          <div className="rounded-3xl bg-white divide-y divide-slate-100" style={{ border: `1px solid ${T.border}` }}>
            <ToggleRow icon={<Megaphone size={20} />} title="Pengumuman baru"
              label="Pengumuman baru"
              checked={prefs.push} busy={busy === "push"}
              disabled={pushDenied}
              hint={pushDenied ? "Izin notifikasi ditolak di browser — aktifkan di pengaturan situs browser." : null}
              onToggle={() => applyPushChange(!prefs.push)} />
            <button type="button" onClick={() => navigate(inboxPath)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left rounded-b-3xl hover:bg-slate-50 active:bg-slate-100 transition-colors">
              <span className="shrink-0 grid place-items-center" style={{ color: T.text }} aria-hidden="true"><Bell size={20} /></span>
              <span className="flex-1 min-w-0 text-sm font-semibold truncate" style={{ color: T.text }}>Lihat semua pengumuman</span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-bold bg-rose-500 text-white rounded-full px-2 py-0.5 min-w-[20px] text-center">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
              <ChevronRight size={18} style={{ color: T.textMuted }} />
            </button>
          </div>
        </section>

        {!native && (
          <p className="text-xs leading-relaxed px-1" style={{ color: T.textSec }}>
            Di browser, pengingat tampil sebagai kartu di dalam aplikasi. Notifikasi sistem
            di luar aplikasi hanya aktif di aplikasi Android (APK).
          </p>
        )}
      </div>
    </div>
  );
}
