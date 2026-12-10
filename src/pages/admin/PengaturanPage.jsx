import { useState, useEffect } from "react";
import { supabase } from "../../lib/supabase";
import { getSetting, setSettingValue } from "../../lib/settings";
import { getOvertimeConfig, saveOvertimeConfig } from "../../services/overtimeService";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import { useAuth } from "../../context/AuthContext";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import {
  MapPin, Clock, Users, Save, RefreshCw,
  Plus, Pencil, Trash2, Search, Key, Shield,
  CheckCircle2, AlertTriangle, Activity, Eye, Smartphone,
  Mail, Clock as ClockIcon, XCircle, Inbox, MapPinned,
  Briefcase, User, IdCard, Calendar, Bell, Sun,
  Package, Wallet, ScanFace,
} from "lucide-react";
import TabShift from "./ShiftManagement";
import MasterDataManagementPage from "../MasterDataManagementPage";
import BottomSheet from "../../components/BottomSheet";
import ConfirmSheet from "../../components/ConfirmSheet";
import LocationPicker from "../../components/LocationPicker";
import Skeleton from "../../components/Skeleton";

/* ──────────────────────────────────────────────────────────────────────────
   SHARED THEME TOKENS
   ────────────────────────────────────────────────────────────────────────── */
const cardBase = "design-card";

const inputBase = "design-input";

const labelBase = "design-label";

// Skeleton seragam untuk body tiap tab pengaturan (permukaan gelap admin).
function TabSkeleton({ rows = 4 }) {
  return (
    <div className="space-y-5">
      <div style={{ display: "grid", gap: 8 }}>
        <Skeleton dark width={190} height={16} />
        <Skeleton dark width={250} height={10} />
      </div>
      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] p-4" style={{ display: "grid", gap: 14 }}>
        {[...Array(rows)].map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton dark width={36} height={36} radius={12} />
            <div className="flex-1 min-w-0" style={{ display: "grid", gap: 7 }}>
              <Skeleton dark width="44%" height={10} />
              <Skeleton dark width="30%" height={8} />
            </div>
            <Skeleton dark width={64} height={26} radius={8} />
          </div>
        ))}
      </div>
    </div>
  );
}

const sectionTitle = "design-section-title";

const sectionSub = "design-section-sub";

const btnPrimary = "inline-flex items-center justify-center gap-2.5 px-4 py-2.5 bg-electric-violet text-pure-white rounded-full text-sm font-medium hover:brightness-110 active:brightness-90 transition-all duration-200";

const btnGhost = "design-btn-ghost p-2";

const avatarGradient = (name = "") => {
  const grads = [
    "from-electric-violet to-deep-indigo",
    "from-sky-500 to-blue-700",
    "from-emerald-500 to-teal-700",
    "from-green-yellow to-electric-violet",
    "from-rose-500 to-pink-700",
    "from-sky-500 to-blue-700",
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return grads[sum % grads.length];
};

const initials = (name) => {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

/* ============================================================
   TAB 1: PROFIL PUSKESMAS & LOKASI GPS
   ============================================================ */
function TabProfilPuskesmas() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "super_admin";
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locations, setLocations] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    address: "",
    latitude: "",
    longitude: "",
    radius_meter: 200,
    is_active: true,
    organization_id: "",
  });

  const [confirmDeleteLoc, setConfirmDeleteLoc] = useState(null);
  const [formView, setFormView] = useState("form");
  const [organizations, setOrganizations] = useState([]);

  const fetchLocations = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("attendance_locations")
        .select("id, name, address, latitude, longitude, radius_meter, is_active, created_at, created_by, organization_id")
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      setLocations(data || []);
    } catch (err) {
      console.error("❌ Fetch locations:", err);
      toast.error("Gagal memuat data lokasi");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchLocations(); }, []);

  useEffect(() => {
    if (!isSuperAdmin) return;
    supabase
      .from("organizations")
      .select("id, name")
      .order("name")
      .then(({ data }) => setOrganizations(data || []));
  }, [isSuperAdmin]);

  const resetForm = () => {
    setFormData({
      name: "",
      address: "",
      latitude: "",
      longitude: "",
      radius_meter: 200,
      is_active: true,
      organization_id: "",
    });
    setEditingId(null);
    setShowForm(false);
    setFormView("form");
  };

  const handleEdit = (loc) => {
    setFormData({
      name: loc.name,
      address: loc.address || "",
      latitude: loc.latitude,
      longitude: loc.longitude,
      radius_meter: loc.radius_meter,
      is_active: loc.is_active,
      organization_id: loc.organization_id || "",
    });
    setEditingId(loc.id);
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const latitude = Number(formData.latitude);
    const longitude = Number(formData.longitude);
    const radius = Number(formData.radius_meter);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      toast.error("Latitude harus berada di antara -90 dan 90");
      return;
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      toast.error("Longitude harus berada di antara -180 dan 180");
      return;
    }
    // Cegah koordinat default Puskesmas tersimpan untuk lokasi baru:
    // titik awal peta memang di Puskesmas, jadi koordinat yang sama persis
    // artinya admin belum memilih titik sebenarnya.
    if (!editingId
      && Math.abs(latitude - (-8.5697)) < 0.000001
      && Math.abs(longitude - 116.0821) < 0.000001) {
      toast.error("Titik masih di default Puskesmas — pilih titik lokasi sebenarnya di peta dulu");
      return;
    }
    if (!Number.isInteger(radius) || radius < 2 || radius > 2000) {
      toast.error("Radius harus bilangan bulat 2–2000 meter. Radius real: tanpa toleransi GPS, jarak melebihi radius langsung ditolak.");
      return;
    }
    if (isSuperAdmin && !formData.organization_id) {
      toast.error("Pilih organisasi untuk lokasi ini");
      return;
    }

    setSaving(true);

    try {
      const orgScope = isSuperAdmin && formData.organization_id
        ? { organization_id: formData.organization_id }
        : {};
      if (editingId) {
        const { error } = await supabase
          .from("attendance_locations")
          .update({
            name: formData.name,
            address: formData.address,
            latitude,
            longitude,
            radius_meter: radius,
            is_active: formData.is_active,
            ...orgScope,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingId);

        if (error) throw error;
        toast.success("✅ Lokasi berhasil diperbarui");

        await supabase.rpc("log_audit", {
          p_action: "UPDATE_LOCATION",
          p_description: `Update lokasi: ${formData.name}`,
          p_entity_type: "attendance_locations",
          p_entity_id: editingId,
        });
      } else {
        const { data, error } = await supabase
          .from("attendance_locations")
          .insert({
            name: formData.name,
            address: formData.address,
            latitude,
            longitude,
            radius_meter: radius,
            is_active: formData.is_active,
            ...orgScope,
          })
          .select()
          .single();

        if (error) throw error;
        toast.success("✅ Lokasi baru berhasil ditambahkan");

        await supabase.rpc("log_audit", {
          p_action: "CREATE_LOCATION",
          p_description: `Tambah lokasi baru: ${formData.name}`,
          p_entity_type: "attendance_locations",
          p_entity_id: data.id,
        });
      }

      resetForm();
      fetchLocations();
    } catch (err) {
      console.error("❌ Submit error:", err);
      toast.error(toUserMessage(err, "Gagal menyimpan lokasi"));
    } finally {
      setSaving(false);
    }
  };

  // Ownership-only: trigger trg_attendance_location_context (migration
  // 20260924000002) masih menolak UPDATE lokasi milik admin lain.
  const canManageLocation = (loc) => isSuperAdmin || loc.created_by === user?.id;

  const handleDelete = (id, name) => {
    setConfirmDeleteLoc({ id, name });
  };

  const confirmDeleteLocation = async () => {
    if (!confirmDeleteLoc) return;
    const { id, name } = confirmDeleteLoc;
    setConfirmDeleteLoc(null);
    try {
      const { error } = await supabase
        .from("attendance_locations")
        .delete()
        .eq("id", id);

      if (error) throw error;
      toast.success("Lokasi berhasil dihapus");

      await supabase.rpc("log_audit", {
        p_action: "DELETE_LOCATION",
        p_description: `Hapus lokasi: ${name}`,
        p_entity_type: "attendance_locations",
        p_entity_id: id,
      });

      fetchLocations();
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menghapus"));
    }
  };

  const handleSetActive = async (id, name) => {
    try {
      const { error } = await supabase
        .from("attendance_locations")
        .update({ is_active: true, updated_at: new Date().toISOString() })
        .eq("id", id);

      if (error) throw error;
      toast.success(`✅ ${name} dijadikan lokasi aktif`);

      await supabase.rpc("log_audit", {
        p_action: "SET_ACTIVE_LOCATION",
        p_description: `Set lokasi aktif: ${name}`,
        p_entity_type: "attendance_locations",
        p_entity_id: id,
      });

      fetchLocations();
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menyimpan lokasi"));
    }
  };

  const handleSetInactive = async (id, name) => {
    try {
      const { error } = await supabase
        .from("attendance_locations")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", id);

      if (error) throw error;
      toast.success(`⛔ ${name} dinonaktifkan`);

      await supabase.rpc("log_audit", {
        p_action: "SET_INACTIVE_LOCATION",
        p_description: `Nonaktifkan lokasi: ${name}`,
        p_entity_type: "attendance_locations",
        p_entity_id: id,
      });

      fetchLocations();
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menyimpan lokasi"));
    }
  };

  if (loading) {
    return <TabSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className={sectionTitle}>Lokasi Absensi</h2>
          <p className={sectionSub}>Kelola lokasi & radius absensi GPS</p>
          <p className="text-slate-mist text-xs mt-1">Pastikan tiap titik diambil di lokasi sebenarnya (berdiri di titiknya atau silang dengan Google Maps) — jangan simpan semua dari kantor.</p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true); }}
          className={btnPrimary}
        >
          <Plus size={16} /> Tambah Lokasi
        </button>
      </div>

      <BottomSheet open={showForm} onClose={resetForm}
        title={editingId ? "Edit Lokasi" : formView === "map" ? "Pilih Lokasi di Peta" : "Tambah Lokasi Baru"}>

        {formView === "map" ? (
          <LocationPicker
            onCancel={() => setFormView("form")}
            initialLat={parseFloat(formData.latitude) || -8.5697}
            initialLng={parseFloat(formData.longitude) || 116.0821}
            // Edit lokasi lama: koordinat awal sudah valid. Tambah baru:
            // kunci Konfirmasi sampai admin benar-benar memilih titik.
            initialSelected={Boolean(editingId) || (formData.latitude !== "" && formData.longitude !== "")}
            onConfirm={(lat, lng) => {
              setFormData(prev => ({ ...prev, latitude: String(lat), longitude: String(lng) }));
              setFormView("form");
            }}
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelBase}>
                <MapPin size={11} className="inline mr-1" />
                Nama Lokasi *
              </label>
              <input
                type="text" required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Contoh: Gedung Utama"
                className={inputBase}
              />
            </div>

            {isSuperAdmin && (
              <div>
                <label className={labelBase}>Organisasi *</label>
                <select
                  value={formData.organization_id}
                  onChange={(e) => setFormData({ ...formData, organization_id: e.target.value })}
                  required
                  className={inputBase}
                >
                  <option value="">Pilih organisasi…</option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>{org.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className={labelBase}>
                <MapPinned size={11} className="inline mr-1" />
                Alamat
              </label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                placeholder="Jl. ..."
                className={inputBase}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelBase}>Latitude *</label>
                <input
                  type="number" step="any" required
                  value={formData.latitude}
                  onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
                  placeholder="-8.5697"
                  className={`${inputBase} font-mono`}
                />
              </div>
              <div>
                <label className={labelBase}>Longitude *</label>
                <input
                  type="number" step="any" required
                  value={formData.longitude}
                  onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
                  placeholder="116.0821"
                  className={`${inputBase} font-mono`}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFormView("map")}
              className="w-full py-2.5 border border-gray-300 text-gray-600 rounded-full text-sm hover:bg-gray-50 hover:border-gray-400 transition-all flex items-center justify-center gap-2"
            >
              <MapPin size={14} /> Pilih dari Peta
            </button>

            <div>
              <label className={labelBase}>
                <MapPin size={11} className="inline mr-1" />
                Radius Absensi (meter) *
              </label>
              <input
                type="number" required min="2" max="2000"
                value={formData.radius_meter}
                onChange={(e) => setFormData({ ...formData, radius_meter: e.target.value })}
                className={inputBase}
              />
            </div>

            <label className="flex items-center gap-3 cursor-pointer p-3 rounded-3xl bg-gray-50 border border-gray-200 hover:bg-gray-100 transition-all">
              <input
                type="checkbox"
                checked={formData.is_active}
                onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                className="w-4 h-4 rounded accent-[#2F8BF8]"
              />
              <span className="text-sm text-gray-800">
                Jadikan lokasi aktif (untuk absensi)
              </span>
            </label>

            <div className="flex gap-3 pt-2">
              <button
                type="button" onClick={resetForm}
                className="flex-1 py-2.5 border border-gray-300 text-gray-600 rounded-full text-sm font-medium hover:bg-gray-50 transition-all"
              >
                Batal
              </button>
              <button
                type="submit" disabled={saving}
                className="flex-1 py-2.5 bg-[#2F8BF8] hover:bg-[#1F74E0] text-white rounded-full text-sm font-medium transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saving ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
                {editingId ? "Update" : "Simpan"}
              </button>
            </div>
          </form>
        )}
      </BottomSheet>

      <div className={`${cardBase} overflow-hidden`}>
        {locations.length === 0 ? (
          <div className="text-center py-12 flex flex-col items-center gap-3">
            <div className="p-4 rounded-2xl bg-white/5">
              <MapPin size={32} className="text-slate-mist" />
            </div>
            <div>
              <p className="text-pure-white/60 font-medium">Belum ada lokasi</p>
              <p className="text-slate-mist text-xs mt-1">Klik "Tambah Lokasi" untuk menambahkan</p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {locations.map((loc) => (
              <div key={loc.id} className="p-4 md:p-5 hover:bg-white/[0.03] transition-all">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className={`p-2.5 rounded-3xl shrink-0 ${loc.is_active ? "bg-green-yellow/15" : "bg-white/5"}`}>
                      <MapPin size={18} className={loc.is_active ? "text-green-yellow" : "text-slate-mist"} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h4 className="font-semibold text-pure-white">{loc.name}</h4>
                        {loc.is_active && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-yellow/15 text-green-yellow text-xs font-medium rounded-full ring-1 ring-green-yellow/30">
                            <CheckCircle2 size={10} /> AKTIF
                          </span>
                        )}
                      </div>
                      {loc.address && <p className="text-sm text-pure-white/60 mb-1 break-words">{loc.address}</p>}
                      <div className="flex flex-wrap gap-3 text-xs text-slate-mist mt-1">
                        <span className="font-mono break-all">📍 {loc.latitude}, {loc.longitude}</span>
                        <span>📏 {loc.radius_meter}m</span>
                        {isSuperAdmin && (
                          <span className="text-electric-violet">
                            {loc.created_by ? `Pemilik: ${loc.created_by.slice(0, 8)}…` : "Belum ada pemilik"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManageLocation(loc) && (
                    <div className="flex items-center gap-1 shrink-0 justify-end sm:justify-start">
                      {loc.is_active && (
                        <button
                          onClick={() => handleSetInactive(loc.id, loc.name)}
                          title="Nonaktifkan"
                          className="p-2 text-amber-300 hover:bg-amber-500/15 rounded-full transition-all hover:scale-110"
                        >
                          <XCircle size={16} />
                        </button>
                      )}
                      {!loc.is_active && (
                        <button
                          onClick={() => handleSetActive(loc.id, loc.name)}
                          title="Jadikan aktif"
                          className="p-2 text-green-yellow hover:bg-green-yellow/15 rounded-full transition-all hover:scale-110"
                        >
                          <CheckCircle2 size={16} />
                        </button>
                      )}
                      <button
                        onClick={() => handleEdit(loc)}
                        className="p-2 text-sky-300 hover:bg-sky-500/15 rounded-full transition-all hover:scale-110"
                        title="Edit"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        onClick={() => handleDelete(loc.id, loc.name)}
                        className="p-2 text-rose-300 hover:bg-rose-500/15 rounded-full transition-all hover:scale-110"
                        title="Hapus"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-sky-500/10 border border-sky-500/20 rounded-3xl p-4">
        <div className="flex gap-3">
          <AlertTriangle size={18} className="text-sky-300 shrink-0 mt-0.5" />
          <div className="text-sm text-sky-200/90">
            <p className="font-semibold mb-1">Tips Mendapatkan Koordinat GPS</p>
            <p className="text-sky-300/70 text-xs">
              Buka{" "}
              <a href="https://www.google.com/maps" target="_blank" rel="noreferrer" className="underline text-sky-300">
                Google Maps
              </a>
              , klik kanan di titik lokasi, copy koordinatnya (format: -8.569700, 116.082100).
            </p>
          </div>
        </div>
      </div>

      <ConfirmSheet
        open={!!confirmDeleteLoc}
        onClose={() => setConfirmDeleteLoc(null)}
        onConfirm={confirmDeleteLocation}
        title="Hapus Lokasi"
        message={`Yakin ingin menghapus "${confirmDeleteLoc?.name}"?`}
      />
    </div>
  );
}

/* ============================================================
   TAB 3: MANAJEMEN USER
   ============================================================ */
function TabManajemenUser() {
  const { user: currentUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState("");
  const [resettingId, setResettingId] = useState(null);
  const [resettingDeviceId, setResettingDeviceId] = useState(null);
  const [expandedUser, setExpandedUser] = useState(null);
  const [deviceSheetUser, setDeviceSheetUser] = useState(null);
  const [userDevices, setUserDevices] = useState({});
  const [confirmResetDevice, setConfirmResetDevice] = useState(null);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("profiles")
        // Kolom eksplisit: daftar user tanpa limit — auth_email,
        // password_changed, dan active_org_override tidak dipakai tabel.
        .select("id, username, full_name, email, role, avatar_url, created_at")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setUsers(data || []);
    } catch (err) {
      console.error("❌ Fetch users:", err);
      toast.error("Gagal memuat data user");
    } finally {
      setLoading(false);
    }
  };

  const fetchUserDevices = async (userId) => {
    try {
      const { data, error } = await supabase
        .from("user_devices")
        .select("*")
        .eq("user_id", userId)
        .eq("is_active", true)
        .order("last_login_at", { ascending: false });

      if (error) throw error;
      setUserDevices((prev) => ({ ...prev, [userId]: data || [] }));
    } catch (err) {
      console.error("❌ Fetch devices:", err);
      toast.error("Gagal memuat device user");
    }
  };

  useEffect(() => { fetchUsers(); }, []);

  const toggleExpand = (userId) => {
    if (expandedUser === userId) {
      setExpandedUser(null);
    } else {
      setExpandedUser(userId);
      if (!userDevices[userId]) {
        fetchUserDevices(userId);
      }
    }
  };

  const openDeviceSheet = (user) => {
    setDeviceSheetUser(user);
    if (!userDevices[user.id]) {
      fetchUserDevices(user.id);
    }
  };

  const [resetModal, setResetModal] = useState({ show: false, user: null, password: "" });

  const handleResetPassword = async (user) => {
    setResetModal({ show: true, user, password: "" });
  };

  const confirmResetPassword = async () => {
    const { user, password: newPassword } = resetModal;
    // Admin instansi tidak boleh reset password super_admin / sesama admin —
    // itu jalan pintas takeover akun. RPC server juga menolak (migrasi 1D).
    if (currentUser?.role !== 'super_admin' && !['pegawai', 'kepala_unit'].includes(user?.role)) {
      toast.error('Admin hanya dapat mereset password pegawai/kepala unit');
      return;
    }
    const minLen = Number(await getSetting('password_min_length', '6'));
    if (newPassword.length < minLen) {
      toast.error(`Password minimal ${minLen} karakter`);
      return;
    }

    setResettingId(user.id);
    try {
      const { error } = await supabase.rpc("reset_user_password", {
        p_user_id: user.id,
        p_new_password: newPassword,
      });

      if (error) throw error;
      toast.success(`✅ Password ${user.full_name} berhasil diubah`);
      setResetModal({ show: false, user: null, password: "" });

      const { error: auditError } = await supabase.rpc("log_audit", {
        p_action: "RESET_PASSWORD",
        p_description: `Reset password user: ${user.full_name} (${user.email}) oleh admin`,
        p_entity_type: "profiles",
        p_entity_id: user.id,
      });
      if (auditError) console.warn("Audit reset password gagal:", auditError);
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal reset"));
    } finally {
      setResettingId(null);
    }
  };

  const handleResetDevice = async (user, visitorId = null) => {
    setConfirmResetDevice({ user, visitorId });
  };

  const confirmResetDeviceAction = async () => {
    if (!confirmResetDevice) return;
    const { user, visitorId } = confirmResetDevice;
    setConfirmResetDevice(null);
    setResettingDeviceId(visitorId || user.id);
    try {
      const { data, error } = await supabase.rpc("reset_user_device", {
        p_user_id: user.id,
        p_visitor_id: visitorId,
      });

      if (error) throw error;

      toast.success(`✅ ${data} device berhasil direset`);

      await supabase.rpc("log_audit", {
        p_action: "RESET_DEVICE",
        p_description: `Reset device untuk: ${user.full_name} (${user.email})`,
        p_entity_type: "user_devices",
        p_entity_id: null,
        p_metadata: { visitor_id: visitorId, count: data },
      });

      fetchUserDevices(user.id);
    } catch (err) {
      console.error("❌ Reset device:", err);
      toast.error(toUserMessage(err, "Gagal reset device"));
    } finally {
      setResettingDeviceId(null);
    }
  };

  const roleBadge = (role) => {
    return "bg-transparent text-electric-violet ring-0";
  };

  const filtered = users.filter(u =>
    (u.full_name || "").toLowerCase().includes(search.toLowerCase()) ||
    (u.username || "").toLowerCase().includes(search.toLowerCase()) ||
    (u.email || "").toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return <TabSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className={sectionTitle}>Manajemen User</h2>
        <p className={sectionSub}>
          Reset password & device binding ({users.length} user)
        </p>
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist" />
        <input
          type="text"
          placeholder="Cari nama, username, atau email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`w-full pl-10 pr-4 py-2.5 ${inputBase}`}
        />
      </div>

      <BottomSheet open={resetModal.show} onClose={() => setResetModal({ show: false, user: null, password: "" })}
        title="Reset Password" subtitle={resetModal.user?.full_name}>
        <p className="text-sm text-gray-600 mb-4">Masukkan password baru</p>
        <input type="text" value={resetModal.password}
          onChange={(e) => setResetModal({ ...resetModal, password: e.target.value })}
          placeholder="Masukkan password baru..."
          className={inputBase + " mb-4"} autoFocus />
        <div className="flex gap-3">
          <button onClick={() => setResetModal({ show: false, user: null, password: "" })}
            className="flex-1 py-2.5 rounded-full border border-gray-300 text-gray-600 text-sm hover:bg-gray-50 transition-all">Batal</button>
          <button onClick={confirmResetPassword}
            className="flex-1 py-2.5 rounded-full bg-[#2F8BF8] hover:bg-[#1F74E0] text-white text-sm font-semibold transition-all">Konfirmasi</button>
        </div>
      </BottomSheet>

      <div className={`${cardBase} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="design-table-header">
              <tr>
                <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">User</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden md:table-cell">Username</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden lg:table-cell">Email</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">Role</th>
                <th className="text-center px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.map(u => (
                <>
                  <tr key={u.id} className="design-table-row transition-all">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <button
                          onClick={() => { if (window.innerWidth < 768) openDeviceSheet(u); else toggleExpand(u.id); }}
                          className={`w-9 h-9 rounded-full bg-gradient-to-br ${avatarGradient(u.full_name)} flex items-center justify-center text-pure-white text-xs font-bold shadow-lg shrink-0 hover:scale-110 transition-all overflow-hidden`}
                        >
                          {u.avatar_url ? (
                            <img src={u.avatar_url} alt={u.full_name || "User"} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : (
                            initials(u.full_name)
                          )}
                        </button>
                        <div className="min-w-0">
                          <p className="font-medium text-pure-white truncate">{u.full_name || "-"}</p>
                          <p className="text-xs text-slate-mist md:hidden truncate">{u.username || "-"} • {u.email || "-"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-pure-white/60 font-mono text-xs hidden md:table-cell">{u.username || "-"}</td>
                    <td className="px-4 py-3 text-pure-white/60 text-xs hidden lg:table-cell">{u.email || "-"}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ring-1 ${roleBadge(u.role)}`}>{u.role === "admin_puskesmas" ? "admin" : (u.role || "-")}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        <button
                          onClick={() => handleResetPassword(u)}
                          disabled={resettingId === u.id}
                          title="Reset password ke default"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-green-yellow/15 text-green-yellow hover:bg-green-yellow/25 rounded-full text-xs font-medium transition-all disabled:opacity-50"
                        >
                          {resettingId === u.id ? <RefreshCw size={11} className="animate-spin" /> : <Key size={11} />}
                          Password
                        </button>
                        <button
                          onClick={() => { if (window.innerWidth < 768) openDeviceSheet(u); else toggleExpand(u.id); }}
                          title="Lihat & kelola device"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 rounded-full text-xs font-medium transition-all"
                        >
                          <Smartphone size={11} />
                          Device
                        </button>
                      </div>
                    </td>
                  </tr>

                  {expandedUser === u.id && (
                    <tr key={u.id + "-devices"} className="bg-white/[0.03]">
                      <td colSpan={5} className="px-4 py-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                            <h4 className="text-sm font-semibold text-pure-white flex items-center gap-2">
                              <Smartphone size={14} className="text-pure-white" />
                              Device Terdaftar untuk {u.full_name}
                            </h4>
                            <button
                              onClick={() => handleResetDevice(u)}
                              disabled={resettingDeviceId === u.id}
                              className="text-xs px-3 py-1.5 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 rounded-full transition-all disabled:opacity-50 flex items-center gap-1.5"
                            >
                              {resettingDeviceId === u.id ? <RefreshCw size={11} className="animate-spin" /> : <Trash2 size={11} />}
                              Reset Semua Device
                            </button>
                          </div>

                          {!userDevices[u.id] ? (
                            <div className="py-3" style={{ display: "grid", gap: 8 }}>
                              <Skeleton dark width="62%" height={10} />
                              <Skeleton dark width="42%" height={8} />
                            </div>
                          ) : userDevices[u.id].length === 0 ? (
                            <div className="text-center py-4 text-slate-mist text-sm flex flex-col items-center gap-2">
                              <Smartphone size={28} className="opacity-40" />
                              Belum ada device terdaftar untuk user ini.
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {userDevices[u.id].map((device, idx) => (
                                <div
                                  key={device.id}
                                  className="flex items-center justify-between p-3 bg-white/5 rounded-3xl border border-white/[0.06] gap-3"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className={`p-2 rounded-3xl ${device.is_trusted ? "bg-emerald-500/15" : "bg-rose-500/15"}`}>
                                      <Smartphone size={16} className={device.is_trusted ? "text-emerald-300" : "text-rose-300"} />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-pure-white truncate">{device.device_name || "Unknown Device"}</p>
                                      <p className="text-xs text-slate-mist font-mono mt-0.5 truncate">ID: {device.visitor_id?.substring(0, 20)}…</p>
                                      {device.imei && <p className="text-xs text-emerald-300 font-mono mt-0.5">IMEI: {device.imei}</p>}
                                      {device.serial && <p className="text-xs text-sky-300 font-mono mt-0.5">Serial: {device.serial}</p>}
                                      <p className="text-xs text-slate-mist mt-0.5">Login terakhir: {new Date(device.last_login_at).toLocaleString("id-ID")}</p>
                                      {device.device_type && (
                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 mt-1.5 text-[10px] font-medium rounded-full ring-1 ${device.device_type === 'android' ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30' : device.device_type === 'ios' ? 'bg-sky-500/15 text-sky-300 ring-sky-500/30' : 'bg-slate-500/15 text-slate-mist ring-slate-500/30'}`}>
                                          {device.device_type === 'android' ? '📱 Android' : device.device_type === 'ios' ? '🍎 iOS' : '🌐 Web'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {device.is_trusted ? (
                                      <span className="text-xs px-2 py-1 bg-emerald-500/15 text-emerald-300 rounded-full font-medium">Trusted</span>
                                    ) : (
                                      <span className="text-xs px-2 py-1 bg-rose-500/15 text-rose-300 rounded-full font-medium">Blocked</span>
                                    )}
                                    <button
                                      onClick={() => handleResetDevice(u, device.visitor_id)}
                                      disabled={resettingDeviceId === device.visitor_id}
                                      className="p-1.5 text-rose-300 hover:bg-rose-500/15 rounded-full transition-all disabled:opacity-50"
                                      title="Hapus device ini"
                                    >
                                      {resettingDeviceId === device.visitor_id ? <RefreshCw size={13} className="animate-spin" /> : <Trash2 size={13} />}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="text-center py-12 flex flex-col items-center gap-3">
            <div className="p-4 rounded-2xl bg-white/5">
              <Users size={32} className="text-slate-mist" />
            </div>
            <p className="text-pure-white/60">Tidak ada user ditemukan</p>
          </div>
        )}
      </div>

      <BottomSheet open={!!deviceSheetUser} onClose={() => setDeviceSheetUser(null)}
        title="Device Terdaftar" subtitle={deviceSheetUser?.full_name}>
        <div className="space-y-3">
          <button
            onClick={() => handleResetDevice(deviceSheetUser)}
            disabled={resettingDeviceId === deviceSheetUser?.id}
            className="w-full py-2.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-full text-sm font-medium transition-all disabled:opacity-50 flex items-center justify-center gap-2 border border-rose-200"
          >
            {resettingDeviceId === deviceSheetUser?.id ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}
            Reset Semua Device
          </button>

          {!deviceSheetUser ? null : !userDevices[deviceSheetUser.id] ? (
            <div className="py-4" style={{ display: "grid", gap: 10 }}>
              <Skeleton width="64%" height={11} />
              <Skeleton width="44%" height={9} />
              <Skeleton width="52%" height={9} />
            </div>
          ) : userDevices[deviceSheetUser.id].length === 0 ? (
            <div className="text-center py-10 text-gray-400 text-sm flex flex-col items-center gap-2">
              <Smartphone size={36} className="opacity-40" />
              Belum ada device terdaftar
            </div>
          ) : (
            <div className="space-y-2">
              {userDevices[deviceSheetUser.id].map((device) => (
                <div key={device.id}
                  className="flex items-center justify-between p-3 bg-gray-50 rounded-3xl border border-gray-200 gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-2 rounded-3xl ${device.is_trusted ? "bg-emerald-50" : "bg-rose-50"}`}>
                      <Smartphone size={16} className={device.is_trusted ? "text-emerald-600" : "text-rose-500"} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{device.device_name || "Unknown Device"}</p>
                      <p className="text-xs text-gray-400 font-mono mt-0.5 truncate">ID: {device.visitor_id?.substring(0, 20)}…</p>
                      {device.imei && <p className="text-xs text-emerald-600 font-mono mt-0.5">IMEI: {device.imei}</p>}
                      {device.serial && <p className="text-xs text-sky-600 font-mono mt-0.5">Serial: {device.serial}</p>}
                      <p className="text-xs text-gray-400 mt-0.5">Login terakhir: {new Date(device.last_login_at).toLocaleString("id-ID")}</p>
                      {device.device_type && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 mt-1.5 text-[10px] font-medium rounded-full ring-1 ${device.device_type === 'android' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : device.device_type === 'ios' ? 'bg-sky-50 text-sky-700 ring-sky-200' : 'bg-gray-100 text-gray-500 ring-gray-200'}`}>
                          {device.device_type === 'android' ? '📱 Android' : device.device_type === 'ios' ? '🍎 iOS' : '🌐 Web'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {device.is_trusted ? (
                      <span className="text-xs px-2 py-1 bg-emerald-50 text-emerald-700 rounded-full font-medium">Trusted</span>
                    ) : (
                      <span className="text-xs px-2 py-1 bg-rose-50 text-rose-600 rounded-full font-medium">Blocked</span>
                    )}
                    <button
                      onClick={() => handleResetDevice(deviceSheetUser, device.visitor_id)}
                      disabled={resettingDeviceId === device.visitor_id}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-full transition-all disabled:opacity-50"
                      title="Hapus device ini"
                    >
                      {resettingDeviceId === device.visitor_id ? <RefreshCw size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>

      <ConfirmSheet open={!!confirmResetDevice} onClose={() => setConfirmResetDevice(null)}
        title="Reset Device"
        message={confirmResetDevice?.visitorId
          ? `Hapus device ini dari ${confirmResetDevice?.user?.full_name}? Pegawai perlu login ulang di device tersebut.`
          : `Hapus SEMUA device terdaftar dari ${confirmResetDevice?.user?.full_name}? Pegawai perlu login ulang di semua device.`}
        confirmText="Ya, Reset" onConfirm={confirmResetDeviceAction} />
    </div>
  );
}

/* ============================================================
   TAB 4: APPROVAL DEVICE (BARU)
   ============================================================ */
function TabApprovalDevice() {
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState([]);
  const [processingId, setProcessingId] = useState(null);
  const [showRejectModal, setShowRejectModal] = useState(null);
  const [confirmApprove, setConfirmApprove] = useState(null);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const { data: reqData, error: reqErr } = await supabase
        .from("device_requests")
        .select("*")
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      if (reqErr) throw reqErr;

      const userIds = [...new Set((reqData || []).map((r) => r.user_id))];
      let profileMap = {};
      if (userIds.length > 0) {
        const { data: profData } = await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", userIds);
        (profData || []).forEach((p) => { profileMap[p.id] = p; });
      }

      const enriched = (reqData || []).map((r) => ({
        ...r,
        user_name: profileMap[r.user_id]?.full_name || "Unknown",
        user_email: profileMap[r.user_id]?.email || "",
      }));

      setRequests(enriched);
    } catch (err) {
      console.error("❌ Fetch requests:", err);
      toast.error("Gagal memuat data request");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchRequests(); }, []);

  const handleApprove = (requestId, userName) => {
    setConfirmApprove({ requestId, userName });
  };

  const confirmApproveAction = async () => {
    if (!confirmApprove) return;
    const { requestId, userName } = confirmApprove;
    setConfirmApprove(null);
    setProcessingId(requestId);
    try {
      const { data: req, error: reqErr } = await supabase
        .from("device_requests")
        .select("*")
        .eq("id", requestId)
        .single();
      if (reqErr) throw reqErr;

      const { error: updErr } = await supabase
        .from("device_requests")
        .update({ status: "approved" })
        .eq("id", requestId);
      if (updErr) throw updErr;

      await supabase
        .from("user_devices")
        .delete()
        .eq("user_id", req.user_id)
        .eq("visitor_id", req.visitor_id);

      const { error: insErr } = await supabase.from("user_devices").insert({
        user_id: req.user_id,
        visitor_id: req.visitor_id,
        device_name: req.device_name,
        device_os: req.device_os,
        device_browser: req.device_browser,
        device_type: req.device_type,
        imei: req.imei,
        serial: req.serial,
        is_trusted: true,
        is_active: true,
        last_login_at: new Date().toISOString(),
      });
      if (insErr) throw insErr;

      toast.success(`✅ Device ${userName} berhasil di-approve`);
      fetchRequests();
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal approve"));
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (requestId, reason) => {
    setProcessingId(requestId);
    try {
      const { error } = await supabase
        .from("device_requests")
        .update({ status: "rejected", rejection_reason: reason })
        .eq("id", requestId);
      if (error) throw error;

      toast.success(`❌ Device request ditolak`);
      setShowRejectModal(null);
      fetchRequests();
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal reject"));
    } finally {
      setProcessingId(null);
    }
  };

  if (loading) {
    return <TabSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>Approval Device Baru</h2>
          <p className={sectionSub}>
            {requests.length} request menunggu approval
          </p>
        </div>
        <button
          onClick={fetchRequests}
          className={btnGhost}
          aria-label="Refresh"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {requests.length === 0 ? (
        <div className={`${cardBase} p-12 text-center flex flex-col items-center gap-3`}>
          <div className="p-4 rounded-2xl bg-emerald-500/15">
            <CheckCircle2 size={36} className="text-emerald-300" />
          </div>
          <p className="text-pure-white/60 font-medium">Tidak ada request device yang menunggu approval</p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <div
              key={req.id}
              className={`${cardBase} border-green-yellow/30 p-4 md:p-5`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="p-2.5 rounded-3xl bg-green-yellow/15 shrink-0">
                    <Smartphone size={20} className="text-green-yellow" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <p className="font-semibold text-pure-white">{req.user_name}</p>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-yellow/15 text-green-yellow text-xs font-medium rounded-full ring-1 ring-green-yellow/30">
                        <Clock size={10} /> PENDING
                      </span>
                    </div>
                    <p className="text-xs text-slate-mist mb-2 flex items-center gap-1">
                      <Mail size={11} /> {req.user_email}
                    </p>
                    <div className="space-y-1 text-xs">
                      <p className="text-pure-white/70">
                        <strong className="text-pure-white">Device:</strong> {req.device_name || "Unknown"}
                      </p>
                      <p className="text-pure-white/70">
                        <strong className="text-pure-white">OS:</strong> {req.device_os || "Unknown"}
                      </p>
                      <p className="text-pure-white/70">
                        <strong className="text-pure-white">Type:</strong>{' '}
                        {req.device_type === 'android' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/15 text-emerald-300 rounded-full font-medium text-[10px]">📱 Android</span>
                        ) : req.device_type === 'ios' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-sky-500/15 text-sky-300 rounded-full font-medium text-[10px]">🍎 iOS</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-500/15 text-slate-mist rounded-full font-medium text-[10px]">🌐 Web</span>
                        )}
                      </p>
                      <p className="text-slate-mist font-mono break-all">
                        <strong className="text-pure-white/70">ID:</strong> {req.visitor_id?.substring(0, 30)}…
                      </p>
                      {req.imei && (
                        <p className="text-emerald-300 font-mono break-all">
                          <strong className="text-emerald-200/70">IMEI:</strong> {req.imei}
                        </p>
                      )}
                      {req.serial && (
                        <p className="text-sky-300 font-mono break-all">
                          <strong className="text-sky-200/70">Serial:</strong> {req.serial}
                        </p>
                      )}
                      <p className="text-slate-mist mt-2 flex items-center gap-1">
                        <ClockIcon size={11} />
                        Request: {new Date(req.created_at).toLocaleString("id-ID")}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 shrink-0">
                  <button
                    onClick={() => handleApprove(req.id, req.user_name)}
                    disabled={processingId === req.id}
                    className="px-3 py-2 border-gradient bg-transparent text-pure-white rounded-full text-xs font-medium hover:shadow-lg hover:shadow-emerald-900/30 transition-all disabled:opacity-50 flex items-center gap-1.5 justify-center"
                  >
                    {processingId === req.id ? <RefreshCw size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                    Approve
                  </button>
                  <button
                    onClick={() => setShowRejectModal(req)}
                    disabled={processingId === req.id}
                    className="px-3 py-2 bg-rose-500/15 text-rose-300 rounded-full text-xs font-medium hover:bg-rose-500/25 transition-all flex items-center gap-1.5 justify-center"
                  >
                    <XCircle size={12} />
                    Reject
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showRejectModal && (
        <RejectReasonModal
          request={showRejectModal}
          onClose={() => setShowRejectModal(null)}
          onConfirm={(reason) => handleReject(showRejectModal.id, reason)}
          processing={processingId === showRejectModal.id}
        />
      )}

      <ConfirmSheet open={!!confirmApprove} onClose={() => setConfirmApprove(null)}
        title="Approve Device Request"
        message={`Approve device request dari ${confirmApprove?.userName}?`}
        confirmText="Ya, Setujui" onConfirm={confirmApproveAction} variant="primary" />
    </div>
  );
}

function RejectReasonModal({ request, onClose, onConfirm, processing }) {
  const [reason, setReason] = useState("");

  const reasons = [
    "Bukan permintaan dari pegawai yang bersangkutan",
    "Device tidak dikenali",
    "Pegawai tidak mengajukan ganti HP",
    "Lainnya (isi di bawah)",
  ];

  return (
    <BottomSheet open={!!request} onClose={onClose}
      title="Tolak Request Device" subtitle={request?.user_name}>
      <p className="text-sm text-gray-600 mb-4">
        Tolak request dari <strong className="text-gray-900">{request?.user_name}</strong>?
      </p>

      <div className="space-y-2 mb-4">
        {reasons.map((r) => (
          <label
            key={r}
            className="flex items-center gap-2 cursor-pointer p-2.5 rounded-3xl hover:bg-gray-50 transition-all"
          >
            <input
              type="radio"
              name="reason"
              value={r}
              checked={reason === r}
              onChange={(e) => setReason(e.target.value)}
              className="w-4 h-4 accent-rose-500"
            />
            <span className="text-sm text-gray-800">{r}</span>
          </label>
        ))}
      </div>

      <textarea
        value={reason === "Lainnya (isi di bawah)" ? "" : reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Alasan penolakan (opsional)..."
        rows={2}
        className={`${inputBase} resize-none mb-4`}
      />

      <div className="flex gap-3">
        <button onClick={onClose}
          className="flex-1 py-2.5 border border-gray-300 text-gray-600 rounded-full text-sm font-medium hover:bg-gray-50 transition-all">
          Batal
        </button>
        <button onClick={() => onConfirm(reason)} disabled={processing}
          className="flex-1 py-2.5 bg-rose-500 hover:bg-rose-600 text-white rounded-full text-sm font-medium transition-all disabled:opacity-50 flex items-center justify-center gap-2">
          {processing ? <RefreshCw size={14} className="animate-spin" /> : <XCircle size={14} />}
          Tolak Request
        </button>
      </div>
    </BottomSheet>
  );
}

/* ============================================================
   TAB 5: AUDIT LOG
   ============================================================ */
function TabAuditLog() {
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState("");

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) throw error;
      setLogs(data || []);
    } catch (err) {
      console.error("❌ Fetch logs:", err);
      toast.error("Gagal memuat audit log");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchLogs(); }, []);

  const actionBadge = (action) => {
    const map = {
      CREATE: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
      UPDATE: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
      DELETE: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
      CLOCK_IN: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
      CLOCK_OUT: "bg-green-yellow/15 text-green-yellow ring-green-yellow/30",
      RESET_PASSWORD: "bg-green-yellow/15 text-green-yellow ring-green-yellow/30",
      UPDATE_SETTING: "bg-blue-500/15 text-blue-300 ring-blue-500/30",
      SET_ACTIVE_LOCATION: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/30",
      LOGIN: "bg-indigo-500/15 text-indigo-300 ring-indigo-500/30",
      RESET_DEVICE: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
    };

    const prefix = action?.split("_")[0];
    return map[action] || map[prefix] || "bg-white/5 text-slate-mist ring-white/10";
  };

  const filtered = logs.filter(l =>
    (l.action || "").toLowerCase().includes(filter.toLowerCase()) ||
    (l.user_email || "").toLowerCase().includes(filter.toLowerCase()) ||
    (l.description || "").toLowerCase().includes(filter.toLowerCase())
  );

  if (loading) {
    return <TabSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>Audit Log</h2>
          <p className={sectionSub}>
            100 aktivitas terakhir ({logs.length} log)
          </p>
        </div>
        <button
          onClick={fetchLogs}
          className={btnGhost}
          aria-label="Refresh"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist" />
        <input
          type="text"
          placeholder="Cari berdasarkan aksi, email, atau deskripsi..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className={`w-full pl-10 pr-4 py-2.5 ${inputBase}`}
        />
      </div>

      <div className={`${cardBase} p-4`}>
        {filtered.length === 0 ? (
          <div className="text-center py-12 flex flex-col items-center gap-3">
            <div className="p-4 rounded-2xl bg-white/5">
              <Activity size={32} className="text-slate-mist" />
            </div>
            <p className="text-pure-white/60">Belum ada aktivitas tercatat</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map(log => (
              <div key={log.id} className="flex items-start gap-3 p-3 rounded-3xl hover:bg-white/[0.03] transition-all">
                <div className="p-2 rounded-3xl bg-white/5 shrink-0">
                  <Activity size={14} className="text-slate-mist" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ring-1 ${actionBadge(log.action)}`}>
                      {log.action}
                    </span>
                    <span className="text-xs text-slate-mist">
                      {new Date(log.created_at).toLocaleString("id-ID", {
                        day: "numeric", month: "short", year: "numeric",
                        hour: "2-digit", minute: "2-digit"
                      })}
                    </span>
                  </div>
                  <p className="text-sm text-pure-white/90">{log.description || "-"}</p>
                  {log.user_email && (
                    <p className="text-xs text-slate-mist mt-0.5">oleh: {log.user_email}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   TAB MODUL — modul opsional per instansi (on/off)
   ============================================================ */
function TabModul() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [payrollOn, setPayrollOn] = useState(false);
  const [faceOn, setFaceOn] = useState(false);
  // Konfigurasi lembur (custom oleh admin, berlaku per instansi)
  const [otConfig, setOtConfig] = useState({ rate_per_hour: 15000, min_minutes: 30, max_hours_per_day: 4 });
  const [otSaving, setOtSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setPayrollOn((await getSetting("payroll_enabled", "false")) === "true");
        setFaceOn((await getSetting("face_recognition_enabled", "false")) === "true");
      } catch { /* biarkan default */ }
      finally { setLoading(false); }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await getOvertimeConfig();
        setOtConfig(cfg);
      } catch { /* default */ }
    })();
  }, []);

  const saveOvertime = async () => {
    const rate = Number(otConfig.rate_per_hour);
    const minMin = Number(otConfig.min_minutes);
    const maxH = Number(otConfig.max_hours_per_day);
    if (!Number.isFinite(rate) || rate < 0) return toast.error("Tarif per jam tidak valid");
    if (!Number.isInteger(minMin) || minMin < 0) return toast.error("Minimal menit tidak valid");
    if (!Number.isFinite(maxH) || maxH <= 0 || maxH > 24) return toast.error("Maksimal jam per hari harus 1–24");
    setOtSaving(true);
    try {
      await saveOvertimeConfig({ rate_per_hour: rate, min_minutes: minMin, max_hours_per_day: maxH });
      toast.success("Pengaturan lembur tersimpan — berlaku untuk pengajuan berikutnya");
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menyimpan"));
    } finally {
      setOtSaving(false);
    }
  };


  const togglePayroll = async () => {
    const next = !payrollOn;
    const msg = next
      ? "Aktifkan Modul Gaji?\n\nMenu Gaji muncul di sidebar, slip gaji pegawai tersedia, dan potongan (telat, alpha, tanpa pulang, pulang cepat) dihitung dari absensi."
      : "Nonaktifkan Modul Gaji?\n\nMenu Gaji disembunyikan dan slip gaji pegawai tidak tersedia. Data rekap yang sudah ada TIDAK dihapus dan tampil kembali saat modul diaktifkan lagi.";
    if (!window.confirm(msg)) return;
    setSaving(true);
    try {
      await setSettingValue("payroll_enabled", next ? "true" : "false", "payroll");
      setPayrollOn(next);
      toast.success(next ? "Modul Gaji diaktifkan" : "Modul Gaji dinonaktifkan");
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      console.error(err);
      setPayrollOn(!next);
      toast.error(toUserMessage(err, "Gagal mengubah modul"));
    } finally {
      setSaving(false);
    }
  };

  const toggleFace = async () => {
    const next = !faceOn;
    const msg = next
      ? "Aktifkan Verifikasi Wajah?\n\nPegawai wajib mendaftarkan wajah, dan setiap absen harus cocok dengan wajah terdaftar. Absen yang wajahnya tidak cocok akan DITOLAK."
      : "Nonaktifkan Verifikasi Wajah?\n\nAbsensi kembali seperti semula tanpa pemeriksaan wajah. Data wajah pegawai TIDAK dihapus dan dipakai lagi saat fitur diaktifkan.";
    if (!window.confirm(msg)) return;
    setSaving(true);
    try {
      await setSettingValue("face_recognition_enabled", next ? "true" : "false", "face");
      setFaceOn(next);
      toast.success(next ? "Verifikasi wajah diaktifkan" : "Verifikasi wajah dinonaktifkan");
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      console.error(err);
      setFaceOn(!next);
      toast.error(toUserMessage(err, "Gagal mengubah verifikasi wajah"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <TabSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div className={`${cardBase} p-4 flex items-center justify-between gap-4`}>
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-600/20 flex items-center justify-center shrink-0">
            <Wallet size={18} className="text-periwinkle-glow" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-medium text-pure-white">Modul Gaji</p>
              <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${payrollOn ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-slate-mist"}`}>
                {payrollOn ? "AKTIF" : "NONAKTIF"}
              </span>
            </div>
            <p className="text-[11px] text-slate-mist mt-1 leading-relaxed">
              Potongan otomatis dari absensi (telat, alpha, tanpa pulang, pulang cepat),
              slip gaji pegawai, dan menu Gaji di sidebar.
            </p>
            <p className="text-[10px] text-slate-mist/70 mt-1">
              Menonaktifkan tidak menghapus data rekap — menu &amp; slip kembali saat modul diaktifkan lagi.
            </p>
          </div>
        </div>
        <button
          onClick={togglePayroll}
          disabled={saving}
          title={payrollOn ? "Nonaktifkan Modul Gaji" : "Aktifkan Modul Gaji"}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors duration-200 disabled:opacity-50 ${payrollOn ? "bg-emerald-500" : "bg-slate-400 ring-1 ring-slate-500/40"}`}
          aria-pressed={payrollOn}
        >
          <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${payrollOn ? "translate-x-5" : ""}`} />
        </button>
      </div>

      <div className="rounded-xl px-3 py-2 border border-blue-500/30 bg-blue-600/10">
        <p className="text-[10px] text-slate-mist leading-relaxed">
          Pengaturan berlaku untuk instansi aktif saat ini. Sidebar dan menu pegawai menyesuaikan
          setelah halaman dimuat ulang.
        </p>
      </div>

      <div className={`${cardBase} p-4 flex items-center justify-between gap-4`}>
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-600/20 flex items-center justify-center shrink-0">
            <ScanFace size={18} className="text-periwinkle-glow" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-medium text-pure-white">Verifikasi wajah saat absen</p>
              <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${faceOn ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-slate-mist"}`}>
                {faceOn ? "AKTIF" : "NONAKTIF"}
              </span>
            </div>
            <p className="text-[11px] text-slate-mist mt-1 leading-relaxed">
              Pegawai mendaftarkan wajah, lalu setiap absen harus cocok. Mencegah titip absen.
            </p>
            <p className="text-[10px] text-slate-mist/70 mt-1">
              Hanya menyimpan 128 angka per pegawai (bukan foto) — hemat kuota. Menonaktifkan
              mengembalikan absensi seperti semula tanpa menghapus data wajah.
            </p>
          </div>
        </div>
        <button
          onClick={toggleFace}
          disabled={saving}
          title={faceOn ? "Nonaktifkan verifikasi wajah" : "Aktifkan verifikasi wajah"}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors duration-200 disabled:opacity-50 ${faceOn ? "bg-emerald-500" : "bg-slate-400 ring-1 ring-slate-500/40"}`}
          aria-pressed={faceOn}
        >
          <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${faceOn ? "translate-x-5" : ""}`} />
        </button>
      </div>

      {/* ── PENGATURAN LEMBUR ── */}
      <div className={`${cardBase} p-4 space-y-4`}>
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600/20 flex items-center justify-center shrink-0">
            <Clock size={18} className="text-periwinkle-glow" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-pure-white">Lembur</p>
            <p className="text-[11px] text-slate-mist mt-1 leading-relaxed">
              Tarif dan batas lembur. Uang = jam disetujui × tarif; angka dikunci saat disetujui,
              jadi mengubah tarif di sini tidak mengubah lembur yang sudah lama.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelBase}>Tarif per jam (Rp)</label>
            <input
              type="number" min="0" step="500"
              value={otConfig.rate_per_hour}
              onChange={(e) => setOtConfig({ ...otConfig, rate_per_hour: e.target.value })}
              className={inputBase}
            />
          </div>
          <div>
            <label className={labelBase}>Minimal menit dihitung</label>
            <input
              type="number" min="0" step="5"
              value={otConfig.min_minutes}
              onChange={(e) => setOtConfig({ ...otConfig, min_minutes: e.target.value })}
              className={inputBase}
            />
          </div>
          <div>
            <label className={labelBase}>Maksimal jam / hari</label>
            <input
              type="number" min="1" max="24" step="0.5"
              value={otConfig.max_hours_per_day}
              onChange={(e) => setOtConfig({ ...otConfig, max_hours_per_day: e.target.value })}
              className={inputBase}
            />
          </div>
        </div>

        <button onClick={saveOvertime} disabled={otSaving} className={btnPrimary}>
          <Save size={15} /> Simpan Pengaturan Lembur
        </button>
      </div>
    </div>
  );
}

/* ============================================================
   MAIN PAGE
   ============================================================ */
export default function PengaturanPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("profil");
  // Pull-to-refresh: naikkan refreshKey untuk me-remount tab aktif (re-fetch saat mount)
  const [refreshKey, setRefreshKey] = useState(0);
  const { pullDistance, isRefreshing } = usePullToRefresh(() => setRefreshKey((k) => k + 1));

// Cek role (double safety)
if (!["super_admin", "admin", "admin_puskesmas"].includes(user?.role)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8 animate-fade-in">
        <div className="p-5 rounded-3xl bg-rose-500/10 mb-4">
          <Shield size={48} className="text-rose-300" />
        </div>
        <h2 className="text-2xl font-bold text-pure-white mb-2">Akses Ditolak</h2>
        <p className="text-slate-mist">Halaman ini hanya untuk Super Admin dan Admin.</p>
      </div>
    );
  }

  const tabs = [
    { id: "profil", label: "Lokasi", icon: MapPin },
    { id: "shift", label: "Kelola Shift", icon: Sun },
    { id: "user", label: "Manajemen User", icon: Users },
    { id: "approval", label: "Approval Device", icon: Smartphone },
    { id: "audit", label: "Audit Log", icon: Activity },
    { id: "modul", label: "Modul", icon: Package },
    // Master Data: admin instansi kelola jabatan & status sendiri;
    // bagian Role tetap hanya untuk super_admin (di dalam komponen).
    { id: "master-data", label: "Master Data", icon: Briefcase },
  ];

  const renderTab = () => {
    switch (activeTab) {
      case "profil": return <TabProfilPuskesmas />;
      case "user": return <TabManajemenUser />;
      case "approval": return <TabApprovalDevice />;
      case "audit": return <TabAuditLog />;
      default: return null;
    }
  };

  return (
    <div className="space-y-6 pb-20 animate-fade-in min-w-0">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      {/* Tab nav — horizontal scroll on mobile, grid on desktop */}
      <div className="flex md:grid md:grid-cols-7 gap-2 overflow-x-auto no-scrollbar pb-2 md:overflow-visible md:pb-0"
        style={{ WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain", touchAction: "pan-x" }}>
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`w-[92px] md:w-auto flex-shrink-0 flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border transition-all ${
                isActive
                  ? "bg-[#2F8BF8] border-[#2F8BF8] text-white shadow-[0_2px_6px_rgba(47,139,248,0.20)]"
                  : "bg-white/5 border-white/[0.06] text-slate-mist hover:bg-white/[0.03]"
              }`}
            >
              <Icon size={24} className={isActive ? undefined : "text-slate-mist"} />
              <span className="text-[11px] font-semibold text-center leading-tight">{tab.label.split(" &")[0]}</span>
            </button>
          );
        })}
      </div>

      <div>
        {activeTab === "profil" && <TabProfilPuskesmas key={refreshKey} />}
      {activeTab === "shift" && <TabShift key={refreshKey} />}
      {activeTab === "master-data" && <MasterDataManagementPage key={refreshKey} />}
      {activeTab === "user" && <TabManajemenUser key={refreshKey} />}

        {activeTab === "approval" && <TabApprovalDevice key={refreshKey} />}
        {activeTab === "audit" && <TabAuditLog key={refreshKey} />}
        {activeTab === "modul" && <TabModul key={refreshKey} />}
      </div>
    </div>
  );
}

