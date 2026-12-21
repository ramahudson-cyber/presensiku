import React, { useState, useEffect } from 'react';
import { toUserMessage } from "../../lib/userMessage";
import { createPortal } from 'react-dom';
import { supabase } from '../../lib/supabase'; // ✅ FIX: path yang benar
import { MasterService } from '../../services/masterService';
import { getEmployees, updateEmployee } from '../../services/employeeService';
import { useAuth } from '../../context/AuthContext';
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import { toast } from 'react-toastify';
import {
  UserPlus, Pencil, Trash2, X, Search, Users, Mail,
  Briefcase, User, IdCard, Copy, KeyRound, ScanFace,
} from 'lucide-react';
import ConfirmSheet from '../../components/ConfirmSheet';
import Skeleton from '../../components/Skeleton';
import { resetFaceEnrollment } from '../../services/faceService';

const POSITIONS = [
  "Cleaning Service", "Driver", "Satpam", "Manajemen",
  "Perawat", "Perawat Gigi", "Bidan",
  "Dokter Umum", "Dokter Gigi",
  "Rekam Medis", "Bendahara", "IT", "Apoteker",
  "Nutrisionis", "Sanitarian", "Promotor Kesehatan",
  "Kepala Puskesmas", "Kasubag TU",
];

// Password awal acak per pegawai — ganti satu password awal yang sama
// untuk semua pegawai. 16 karakter, dijamin campuran huruf besar/kecil,
// angka, dan simbol (tanpa karakter ambigu 0/O/1/l/I agar mudah dibaca).
const TEMP_PASSWORD_LENGTH = 16;
const _PW_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const _PW_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const _PW_DIGIT = '23456789';
const _PW_SYMBOL = '!@#$%&*';
const _PW_ALL = _PW_UPPER + _PW_LOWER + _PW_DIGIT + _PW_SYMBOL;

function generateTempPassword() {
  const bytes = new Uint32Array(TEMP_PASSWORD_LENGTH);
  crypto.getRandomValues(bytes);
  const chars = [
    _PW_UPPER[bytes[0] % _PW_UPPER.length],
    _PW_LOWER[bytes[1] % _PW_LOWER.length],
    _PW_DIGIT[bytes[2] % _PW_DIGIT.length],
    _PW_SYMBOL[bytes[3] % _PW_SYMBOL.length],
  ];
  for (let i = 4; i < TEMP_PASSWORD_LENGTH; i++) {
    chars.push(_PW_ALL[bytes[i] % _PW_ALL.length]);
  }
  // Acak urutan supaya 4 karakter wajib tidak selalu di depan.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// cardBase removed — use `design-card` directly in JSX

const inputBase = 'design-input';

const labelBase = 'design-label';

const EmployeesPage = () => {
  const { user } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);
  // Pegawai yang wajahnya akan di-reset (nama disimpan untuk pesan konfirmasi).
  const [confirmResetFace, setConfirmResetFace] = useState(null);
  // Password awal pegawai yang baru dibuat — ditampilkan SEKALI ke admin
  // (modal + tombol salin) lalu dibuang; tidak disimpan di state lain.
  const [createdPassword, setCreatedPassword] = useState(null);
  const [masterData, setMasterData] = useState({ positions: [], roles: [], statuses: [] });
  // Admin instansi hanya boleh kelola pegawai & kepala_unit — super_admin
  // dan admin hanya bisa dibuat oleh super_admin.
  // Terima 'admin' baru + 'admin_puskesmas' lama (masa transisi DB).
  const isAdmin = user?.role === 'admin' || user?.role === 'admin_puskesmas';
  const allowedRoles = user?.role === 'super_admin'
    ? masterData.roles
    : masterData.roles.filter(r => ['pegawai', 'kepala_unit'].includes(r.name));
  const [formData, setFormData] = useState({
    id: '',
    username: '',
    full_name: '',
    email: '',
    role: '',
    employee_status: '',
    position: '',
  });

  const fetchMasterData = async () => {
    const [p, r, s] = await Promise.all([
      MasterService.getPositions(),
      MasterService.getRoles(),
      MasterService.getStatuses(),
    ]);
    // Jangan telan error RLS diam-diam — dropdown kosong tanpa sebab itu bug.
    [p, r, s].forEach(res => {
      if (res.error) console.error('❌ Master data error:', res.error.message);
    });
    setMasterData({ positions: p.data || [], roles: r.data || [], statuses: s.data || [] });
  };

  const fetchEmployees = async () => {
    setLoading(true);
    await fetchMasterData();
    try {
      // Kolom eksplisit: daftar pegawai memuat seluruh profil org.
      const data = await getEmployees({ excludeSuperAdmin: user?.role !== 'super_admin' });
      setEmployees(data || []);
    } catch (err) {
      console.error('❌ Fetch error:', err);
      toast.error(toUserMessage(err, "Gagal memuat data pegawai"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmployees();
  }, []);

  const { pullDistance, isRefreshing } = usePullToRefresh(fetchEmployees);

  const resetForm = () => {
    setFormData({
      id: '', username: '', full_name: '', email: '',
      role: '', employee_status: '', position: '',
    });
    setShowForm(false);
  };

  const handleEdit = (employee) => {
    setFormData(employee);
    setShowForm(true);
  };

  const handleDelete = (employee) => {
    if (employee?.role === 'super_admin') {
      toast.error('Super admin tidak dapat dihapus');
      return;
    }
    setConfirmDelete(employee.id);
  };

  // Reset wajah: hapus pendaftaran wajah pegawai agar ia bisa daftar ulang.
  // Dipakai saat wajah berubah sah (usia, kacamata, kamera baru) atau saat
  // ada kecurigaan penyalahgunaan. RLS membatasi ke instansi admin sendiri.
  const resetFaceAction = async () => {
    if (!confirmResetFace) return;
    const target = confirmResetFace;
    setConfirmResetFace(null);
    try {
      await resetFaceEnrollment(target.id);
      toast.success(`Wajah ${target.full_name || 'pegawai'} berhasil di-reset`);
    } catch (err) {
      toast.error(toUserMessage(err, 'Gagal reset wajah'));
    }
  };

  // Tombol hapus hanya tampil bila memang boleh:
  // - bukan akun sendiri (admin tidak bisa menghapus dirinya)
  // - super_admin boleh menghapus siapa pun kecuali super_admin;
  //   admin hanya boleh menghapus pegawai/kepala unit
  const canDelete = (emp) =>
    emp.role !== 'super_admin'
    && emp.id !== user?.id
    && !(user?.role !== 'super_admin' && emp.role === 'admin');

  // Reset wajah hanya relevan untuk yang ikut absen (pegawai & kepala unit);
  // admin tidak absen sehingga tidak punya verifikasi wajah.
  const canResetFace = (emp) => ['pegawai', 'kepala_unit'].includes(emp.role);

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    const id = confirmDelete;
    setConfirmDelete(null);
    const { data, error } = await supabase.rpc('delete_employee_with_auth', { p_user_id: id });
    if (error || data?.success === false) {
      toast.error(data?.error || error?.message || 'Gagal menghapus pegawai');
    } else if (data?.success === true) {
      toast.success(data.message || 'Pegawai berhasil dihapus');
      fetchEmployees();
    } else {
      toast.error('Respons penghapusan user tidak valid');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (formData.id) {
        // UPDATE — admin instansi tidak boleh naikkan role ke admin/super_admin
        if (user?.role !== 'super_admin' && !['pegawai', 'kepala_unit'].includes(formData.role)) {
          toast.error('Admin hanya dapat mengatur role pegawai/kepala unit');
          setLoading(false);
          return;
        }
        await updateEmployee(formData.id, {
          full_name: formData.full_name,
          email: formData.email,
          role: formData.role,
          employee_status: formData.employee_status,
          position: formData.position,
        });
        toast.success('Pegawai berhasil diperbarui');
      } else {
        // CREATE — admin instansi hanya boleh buat pegawai/kepala_unit
        if (user?.role !== 'super_admin' && !['pegawai', 'kepala_unit'].includes(formData.role)) {
          toast.error('Admin hanya dapat membuat pegawai/kepala unit');
          setLoading(false);
          return;
        }
        // Password awal acak per pegawai (bukan lagi satu password
        // yang sama untuk semua pegawai).
        const tempPassword = generateTempPassword();
        // CREATE via RPC
        const { data: rpcResult, error } = await supabase.rpc('create_employee_with_auth', {
          p_username: formData.username,
          p_full_name: formData.full_name,
          p_email: formData.email,
          p_password: tempPassword,
          p_role: formData.role,
          p_employee_status: formData.employee_status || null,
          p_department: null,
          p_position: formData.position,
        });

        if (error) throw error;
        if (!rpcResult?.success) throw new Error(rpcResult?.error || "Gagal membuat pegawai");
	        // Kirim notif email
	        try {
	          const API_BASE = window.location.origin;
	          const resp = await fetch(API_BASE + '/api/send-email', {
	            method: 'POST',
	            headers: { 'Content-Type': 'application/json' },
	            body: JSON.stringify({
	              to: formData.email,
	              username: formData.username,
	              full_name: formData.full_name,
	              password: tempPassword,
	            }),
	          });
	          if (!resp.ok) {
	            const errBody = await resp.json().catch(() => ({}));
	            throw new Error(errBody.error || `HTTP ${resp.status}`);
	          }
	        } catch (emailErr) {
	          console.warn('Email notif gagal:', emailErr);
	          toast.warning(`Email gagal dikirim ke ${formData.email}: ${emailErr.message}. Pegawai tetap tersimpan.`);
	        }
        // Tampilkan password sekali ke admin — password_changed=false
        // tetap diset RPC, jadi pegawai wajib menggantinya saat login pertama.
        setCreatedPassword({
          username: formData.username,
          full_name: formData.full_name,
          email: formData.email,
          password: tempPassword,
        });
        toast.success('Pegawai berhasil ditambahkan');
      }

      resetForm();
      fetchEmployees();
    } catch (err) {
      console.error('❌ Submit error:', err);
      toast.error(toUserMessage(err, "Gagal"));
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const copyCreatedPassword = async () => {
    if (!createdPassword) return;
    try {
      await navigator.clipboard.writeText(createdPassword.password);
      toast.success('Password disalin');
    } catch {
      toast.error('Gagal menyalin — salin manual dari layar');
    }
  };

  const filtered = employees.filter(emp =>
    (emp.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    (emp.username || '').toLowerCase().includes(search.toLowerCase()) ||
    (emp.email || '').toLowerCase().includes(search.toLowerCase()) ||
    (emp.position || '').toLowerCase().includes(search.toLowerCase())
  );

  // Nilai DB lama 'admin_puskesmas' tampil sebagai 'admin' (masa transisi).
  const roleLabel = (role) => role === 'admin_puskesmas' ? 'admin' : (role || '-');

  const roleBadge = (role) => {
    const map = {
      super_admin: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
      admin: 'bg-blue-500/15 text-blue-300 ring-blue-500/30',
      admin_puskesmas: 'bg-blue-500/15 text-blue-300 ring-blue-500/30',
      kepala_unit: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
      pegawai: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
    };
    return map[role] || 'bg-white/5 text-slate-200 ring-white/10';
  };

  const statusBadge = (status) => {
    const map = {
      asn: 'bg-emerald-500/15 text-emerald-300',
      pppk_penuh_waktu: 'bg-sky-500/15 text-sky-300',
      pppk_paruh_waktu: 'bg-sky-500/15 text-sky-300',
      tpk: 'bg-green-yellow/15 text-green-yellow',
    };
    return map[status] || 'bg-white/5 text-slate-200';
  };

  // Avatar initials
  const initials = (name) => {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  };

  const avatarGradient = (name = '') => {
    const grads = [
      'from-electric-violet to-deep-indigo',
      'from-sky-500 to-blue-700',
      'from-emerald-500 to-teal-700',
      'from-green-yellow to-electric-violet',
      'from-rose-500 to-pink-700',
      'from-sky-500 to-blue-700',
    ];
    let sum = 0;
    for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
    return grads[sum % grads.length];
  };

  return (
    <>
    <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
    <div className="space-y-5 animate-fade-in pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="min-w-0">
          <p className="text-slate-mist text-sm flex items-center gap-1.5">
            <Users size={13} />
            Total: <span className="font-semibold text-pure-white">{employees.length}</span> pegawai
          </p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true); }}
          className="flex items-center justify-center gap-2.5 px-4 py-3 bg-electric-violet text-pure-white rounded-full text-sm font-medium hover:brightness-110 active:brightness-90 transition-all duration-200 w-full sm:w-auto"
        >
          <UserPlus size={16} />
          Tambah Pegawai
        </button>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist" />
        <input
          type="text"
          placeholder="Cari nama, username, atau email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="design-input pl-10"
        />
      </div>

      {/* Modal Form — portal ke body: z-index modal tidak bisa dikalahkan
          BottomNav, dan di HP tampil sebagai bottom sheet full-lebar
          (pola sama dengan form Sanggahkan Pegawai). */}
      {showForm && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-end md:items-center justify-center p-0 md:p-4 animate-fade-in"
          onClick={() => !loading && resetForm()}
        >
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            onClick={(e) => e.stopPropagation()}
            data-no-ptr
            className="relative z-10 w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-t-[28px] md:rounded-3xl mt-auto md:mt-0 animate-slide-up md:animate-fade-in"
            style={{ background: '#F4F2FB', border: '1px solid rgba(31,41,55,0.08)', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}
          >
            <div
              className="flex items-center justify-between p-5 md:p-6 sticky top-0 z-10 backdrop-blur-md"
              style={{ background: 'rgba(244,242,251,0.95)', borderBottom: '1px solid rgba(31,41,55,0.08)' }}
            >
              <div className="flex items-center gap-2.5">
                <div className="w-1 h-4 rounded-full" style={{ background: 'linear-gradient(180deg, #2F8BF8, #3B82F6)' }} />
                <span className="text-sm font-bold" style={{ color: '#0F172A' }}>
                  {formData.id ? 'Edit Pegawai' : 'Tambah Pegawai Baru'}
                </span>
              </div>
              <button
                onClick={resetForm}
                className="p-1.5 rounded-xl transition-all"
                style={{ color: '#94A3B8' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 md:p-6 space-y-4 pb-4">
              {/* Kartu 1 — Akun & Akses */}
              <div
                className="rounded-3xl p-5"
                style={{ background: '#FFFFFF', border: '1px solid rgba(31,41,55,0.08)', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}
              >
                <div className="flex items-center gap-2.5 mb-3">
                  <div className="w-1 h-4 rounded-full" style={{ background: 'linear-gradient(180deg, #2F8BF8, #3B82F6)' }} />
                  <span className="text-xs font-bold" style={{ color: '#0F172A' }}>1. Akun & Akses</span>
                </div>
                <div className="space-y-3">
                  {!formData.id && (
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                        <IdCard size={11} className="inline mr-1" />
                        Username *
                      </label>
                      <input
                        type="text" name="username" value={formData.username}
                        onChange={handleInputChange} required
                        placeholder="Contoh: AMP0001"
                        className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                        style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                      <Mail size={11} className="inline mr-1" />
                      Email *
                    </label>
                    <input
                      type="email" name="email" value={formData.email}
                      onChange={handleInputChange} required
                      placeholder="nama@email.com"
                      className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                      style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                      <Briefcase size={11} className="inline mr-1" />
                      Role *
                    </label>
                    <select
                      name="role" value={formData.role} onChange={handleInputChange} required
                      className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                      style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                    >
                      <option value="">Pilih Role</option>
                      {allowedRoles.map(r => (
                        <option key={r.id} value={r.name}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Kartu 2 — Data Pegawai */}
              <div
                className="rounded-3xl p-5"
                style={{ background: '#FFFFFF', border: '1px solid rgba(31,41,55,0.08)', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}
              >
                <div className="flex items-center gap-2.5 mb-3">
                  <div className="w-1 h-4 rounded-full" style={{ background: 'linear-gradient(180deg, #2F8BF8, #3B82F6)' }} />
                  <span className="text-xs font-bold" style={{ color: '#0F172A' }}>2. Data Pegawai</span>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                      <User size={11} className="inline mr-1" />
                      Nama Lengkap *
                    </label>
                    <input
                      type="text" name="full_name" value={formData.full_name}
                      onChange={handleInputChange} required
                      placeholder="Nama lengkap pegawai"
                      className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                      style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                        <IdCard size={11} className="inline mr-1" />
                        Status{formData.id ? " *" : ""}
                      </label>
                      <select
                        name="employee_status" value={formData.employee_status} onChange={handleInputChange} required={!!formData.id}
                        className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                        style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                      >
                        <option value="">Pilih Status (opsional)</option>
                        {masterData.statuses.map(s => (
                          <option key={s.id} value={s.name}>{s.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-wider mb-2 block" style={{ color: '#94A3B8' }}>
                        <Briefcase size={11} className="inline mr-1" />
                        Jabatan{formData.id ? " *" : ""}
                      </label>
                      <select
                        name="position" value={formData.position} onChange={handleInputChange} required={!!formData.id}
                        className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none"
                        style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)', color: '#0F172A' }}
                      >
                        <option value="">Pilih Jabatan (opsional)</option>
                        {masterData.positions.map(p => (
                          <option key={p.id} value={p.name}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div
                className="flex gap-3 sticky bottom-0 z-10 -mx-5 md:-mx-6 px-5 md:px-6 pt-3 pb-4 backdrop-blur-md"
                style={{ background: 'rgba(244,242,251,0.95)', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}
              >
                <button
                  type="button" onClick={resetForm}
                  className="flex-1 py-2.5 rounded-full text-sm font-semibold transition-all"
                  style={{ background: '#FFFFFF', border: '1px solid rgba(31,41,55,0.12)', color: '#475569' }}
                >
                  Batal
                </button>
                <button
                  type="submit" disabled={loading}
                  className="flex-1 py-2.5 rounded-full text-sm font-bold text-white transition-all active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2"
                  style={{ background: 'linear-gradient(135deg, #2F8BF8, #1F74E0)', boxShadow: '0 1px 2px rgba(47,139,248,0.12)' }}
                >
                  {loading && <RefreshCwIconSpinning />}
                  {loading ? 'Menyimpan...' : formData.id ? 'Update' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      , document.body)}

      {/* Modal password awal — tampil SEKALI setelah pegawai dibuat.
          Password acak tidak disimpan di mana pun selain di sini dan
          di email pegawai; menutup modal membuangnya. */}
      {createdPassword && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-end md:items-center justify-center p-0 md:p-4 animate-fade-in"
          onClick={() => setCreatedPassword(null)}
        >
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            role="dialog" aria-modal="true" aria-label="Password awal pegawai baru"
            onClick={(e) => e.stopPropagation()}
            data-no-ptr
            className="relative z-10 w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-[28px] md:rounded-3xl mt-auto md:mt-0 animate-slide-up md:animate-fade-in p-5 md:p-6"
            style={{ background: '#F4F2FB', border: '1px solid rgba(31,41,55,0.08)', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}
          >
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-1 h-4 rounded-full" style={{ background: 'linear-gradient(180deg, #2F8BF8, #3B82F6)' }} />
              <span className="text-sm font-bold" style={{ color: '#0F172A' }}>
                Pegawai Berhasil Ditambahkan
              </span>
            </div>
            <p className="text-[13px] mb-1" style={{ color: '#475569' }}>
              {createdPassword.full_name} (@{createdPassword.username}) — {createdPassword.email}
            </p>
            <p className="text-[13px] font-semibold mb-3" style={{ color: '#B45309' }}>
              Simpan password awal ini — hanya ditampilkan sekali. Pegawai wajib
              menggantinya saat login pertama.
            </p>
            <div className="flex items-center gap-2 rounded-xl px-3.5 py-3 mb-4"
              style={{ background: '#FAFAFC', border: '1px solid rgba(31,41,55,0.08)' }}
            >
              <KeyRound size={16} className="shrink-0" style={{ color: '#94A3B8' }} />
              <span className="flex-1 font-mono text-[15px] font-bold break-all select-all" style={{ color: '#0F172A' }}>
                {createdPassword.password}
              </span>
            </div>
            <div className="flex gap-3">
              <button
                type="button" onClick={copyCreatedPassword}
                className="flex-1 py-3 rounded-full text-sm font-bold text-white transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                style={{ background: 'linear-gradient(135deg, #2F8BF8, #1F74E0)', boxShadow: '0 1px 2px rgba(47,139,248,0.12)' }}
              >
                <Copy size={16} />
                Salin Password
              </button>
              <button
                type="button" onClick={() => setCreatedPassword(null)}
                className="flex-1 py-3 rounded-full text-sm font-semibold transition-all"
                style={{ background: '#FFFFFF', border: '1px solid rgba(31,41,55,0.12)', color: '#475569' }}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      , document.body)}

      {/* Desktop Table + Mobile Cards */}
        <div className="design-card overflow-hidden">
        {loading ? (
          <div>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-4 px-4 sm:px-6 py-4"
                style={{ borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                <Skeleton dark width={38} height={38} radius={999} />
                <div className="flex-1 min-w-0" style={{ display: "grid", gap: 7 }}>
                  <Skeleton dark width="42%" height={11} />
                  <Skeleton dark width="28%" height={9} />
                </div>
                <Skeleton dark width={90} height={10} />
                <Skeleton dark width={64} height={22} radius={999} />
                <Skeleton dark width={56} height={26} radius={8} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 flex flex-col items-center gap-3">
            <div className="design-empty-icon">
              <Users size={32} className="text-slate-mist" />
            </div>
            <div>
              <p className="text-pure-white/60 font-medium">Tidak ada data pegawai</p>
              <p className="text-slate-mist text-xs mt-1">
                Klik "Tambah Pegawai" untuk menambahkan
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="design-table-header">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">Nama</th>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden xl:table-cell">Username</th>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden xl:table-cell">Email</th>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">Role</th>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden lg:table-cell">Status</th>
                    <th className="text-left px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider hidden xl:table-cell">Jabatan</th>
                    <th className="text-center px-4 py-3 font-semibold text-slate-mist text-xs uppercase tracking-wider">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filtered.map((emp) => (
                    <tr key={emp.id} className="design-table-row">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${avatarGradient(emp.full_name)} flex items-center justify-center text-pure-white text-xs font-bold shadow-lg shrink-0 overflow-hidden`}>
                            {emp.avatar_url ? (
                              <img src={emp.avatar_url} alt={emp.full_name || "Pegawai"} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            ) : (
                              initials(emp.full_name)
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-pure-white">{emp.full_name || '-'}</p>
                            <p className="text-xs text-slate-mist xl:hidden font-mono mt-0.5">{emp.username || '-'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-pure-white/60 font-mono text-xs hidden xl:table-cell">{emp.username || '-'}</td>
                      <td className="px-4 py-3 text-pure-white/60 text-xs hidden xl:table-cell">{emp.email || '-'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ring-1 ${roleBadge(emp.role)}`}>
                          {roleLabel(emp.role)}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell">
                        <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${statusBadge(emp.employee_status)}`}>
                          {emp.employee_status || '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-pure-white/60 hidden xl:table-cell">{emp.position || '-'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <button onClick={() => handleEdit(emp)}
                            className="p-1.5 text-sky-300 hover:bg-sky-500/15 rounded-lg transition-all hover:scale-110"
                            title="Edit">
                            <Pencil size={15} />
                          </button>
                          {canDelete(emp) && (
                            <button onClick={() => handleDelete(emp)}
                              className="p-1.5 text-rose-300 hover:bg-rose-500/15 rounded-lg transition-all hover:scale-110"
                              title="Hapus">
                              <Trash2 size={15} />
                            </button>
                          )}
                          {canResetFace(emp) && (
                            <button onClick={() => setConfirmResetFace(emp)}
                              className="p-1.5 text-amber-300 hover:bg-amber-500/15 rounded-lg transition-all hover:scale-110"
                              title="Reset wajah">
                              <ScanFace size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {filtered.map((emp) => (
                <div key={emp.id} className="p-4 hover:bg-white/[0.03] transition-all">
                  <div className="flex items-start gap-3">
                    <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${avatarGradient(emp.full_name)} flex items-center justify-center text-white text-sm font-bold shadow-lg shrink-0 overflow-hidden`}>
                      {emp.avatar_url ? (
                        <img src={emp.avatar_url} alt={emp.full_name || "Pegawai"} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        initials(emp.full_name)
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-pure-white truncate">{emp.full_name || '-'}</p>
                          <p className="text-xs text-slate-mist font-mono">@{emp.username || '-'}</p>
                          <p className="text-xs text-slate-mist truncate">{emp.email || '-'}</p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => handleEdit(emp)}
                            className="p-1.5 text-sky-300 bg-sky-500/10 rounded-lg active:scale-95 transition-all"
                            aria-label="Edit">
                            <Pencil size={14} />
                          </button>
                          {canDelete(emp) && (
                            <button onClick={() => handleDelete(emp)}
                              className="p-1.5 text-rose-300 bg-rose-500/10 rounded-lg active:scale-95 transition-all"
                              aria-label="Hapus">
                              <Trash2 size={14} />
                            </button>
                          )}
                          {canResetFace(emp) && (
                            <button onClick={() => setConfirmResetFace(emp)}
                              className="p-1.5 text-amber-300 bg-amber-500/10 rounded-lg active:scale-95 transition-all"
                              aria-label="Reset wajah">
                              <ScanFace size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ring-1 ${roleBadge(emp.role)}`}>
                          {roleLabel(emp.role)}
                        </span>
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(emp.employee_status)}`}>
                          {emp.employee_status || '-'}
                        </span>
                      </div>
                      <div className="mt-3 text-xs">
                        <p className="text-slate-mist uppercase tracking-wider">Jabatan</p>
                        <p className="text-pure-white/80 mt-0.5">{emp.position || '-'}</p>
                      </div>

                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>

    <ConfirmSheet open={!!confirmDelete} onClose={() => setConfirmDelete(null)}
      title="Hapus Pegawai" message="Yakin hapus pegawai ini?"
      confirmText="Ya, Hapus" onConfirm={confirmDeleteAction} />

    <ConfirmSheet open={!!confirmResetFace} onClose={() => setConfirmResetFace(null)}
      title="Reset Wajah"
      message={`Hapus data wajah ${confirmResetFace?.full_name || 'pegawai ini'}? Ia bisa mendaftar ulang wajah dari halaman Profil.`}
      confirmText="Ya, Reset" onConfirm={resetFaceAction} />
    </>
  );
};

// tiny inline spinner used by submit button (avoid extra imports)
function RefreshCwIconSpinning() {
  return (
    <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

export default EmployeesPage;

