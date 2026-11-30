import { useState, useEffect } from "react";
import { MasterService } from "../services/masterService";
import { useAuth } from "../context/AuthContext";
import { Pencil, Trash2, Plus, X } from "lucide-react";

const SECTIONS = [
  { key: "positions", label: "Jabatan", desc: "Daftar jabatan pegawai instansi", type: "position",
    empty: "Belum ada jabatan", hint: "Tambahkan jabatan pertama untuk instansi Anda.", placeholder: "Nama jabatan, mis. Perawat", icon: BriefcaseIcon },
  { key: "statuses", label: "Status Kepegawaian", desc: "Daftar status pegawai instansi", type: "status",
    empty: "Belum ada status", hint: "Tambahkan status pertama untuk instansi Anda.", placeholder: "Nama status, mis. PNS", icon: ClipboardIcon },
  { key: "roles", label: "Role", desc: "Role pengguna sistem", type: "role", platformOnly: true,
    empty: "Belum ada role", hint: "Tambahkan role baru.", placeholder: "Nama role", icon: ShieldIcon },
];

function BriefcaseIcon() {
  return <svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18"/></svg>;
}
function ClipboardIcon() {
  return <svg viewBox="0 0 24 24"><path d="M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="m9 15 2 2 4-4"/></svg>;
}
function ShieldIcon() {
  return <svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>;
}

export default function MasterDataManagementPage() {
  const { user } = useAuth();
  const organizationId = user?.active_org_override || user?.organization_id;
  const isPlatformAdmin = user?.role === "super_admin";
  const sections = SECTIONS.filter((s) => !s.platformOnly || isPlatformAdmin);
  const [data, setData] = useState({ positions: [], roles: [], statuses: [] });
  const [editItem, setEditItem] = useState(null); // { type, id, name }
  const [newNames, setNewNames] = useState({});

  const loadData = async () => {
    const [p, r, s] = await Promise.all([
      MasterService.getPositions(),
      MasterService.getRoles(),
      MasterService.getStatuses(),
    ]);
    setData({ positions: p.data || [], roles: r.data || [], statuses: s.data || [] });
  };

  useEffect(() => { loadData(); }, []);

  const handleAdd = async (type) => {
    const name = (newNames[type] || "").trim();
    if (!name) return;
    if (type === "position") await MasterService.addPosition(name, organizationId);
    if (type === "role") await MasterService.addRole(name);
    if (type === "status") await MasterService.addStatus(name, organizationId);
    setNewNames((prev) => ({ ...prev, [type]: "" }));
    loadData();
  };

  const handleUpdate = async () => {
    if (!editItem || !editItem.name.trim()) return;
    if (editItem.type === "position") await MasterService.updatePosition(editItem.id, editItem.name.trim());
    if (editItem.type === "role") await MasterService.updateRole(editItem.id, editItem.name.trim());
    if (editItem.type === "status") await MasterService.updateStatus(editItem.id, editItem.name.trim());
    setEditItem(null);
    loadData();
  };

  const handleDelete = async (type, id) => {
    if (!confirm("Yakin hapus?")) return;
    if (type === "position") await MasterService.deletePosition(id);
    if (type === "role") await MasterService.deleteRole(id);
    if (type === "status") await MasterService.deleteStatus(id);
    loadData();
  };

  return (
    <div className="p-6 md:p-8 text-slate-900 max-w-[1080px] mx-auto w-full">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-[23px] font-extrabold tracking-tight leading-tight">Kelola Master Data</h1>
          <p className="text-[13px] font-semibold text-slate-500 mt-1 leading-relaxed">
            Tambah, edit, atau hapus Jabatan dan Status Kepegawaian milik instansi Anda.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] font-extrabold text-blue-800 whitespace-nowrap">
          <ShieldIcon width="13" height="13" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          Hanya terlihat di instansi Anda
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {sections.map((section) => {
          const items = data[section.key] || [];
          const SectionIcon = section.icon;
          const isEditing = editItem?.type === section.type;

          return (
            <div key={section.key} className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center shrink-0 text-blue-700">
                    <SectionIcon width="17" height="17" stroke="currentColor" strokeWidth="2.1" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold leading-tight">{section.label}</h2>
                    <p className="text-[12px] font-semibold text-slate-500 mt-0.5 leading-tight">{section.desc}</p>
                  </div>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1.5 text-[12px] font-extrabold text-slate-700 whitespace-nowrap">
                  {items.length} item
                </span>
              </div>

              <ul className="px-3 py-2 min-h-[132px]">
                {items.length === 0 ? (
                  <li className="flex flex-col items-center justify-center text-center py-6 min-h-[116px]">
                    <span className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center mb-2 text-slate-400">
                      <SectionIcon width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                    </span>
                    <b className="text-[13px] font-extrabold text-slate-700 leading-relaxed">{section.empty}</b>
                    <span className="text-[12px] font-semibold text-slate-500 mt-1 leading-relaxed">{section.hint}</span>
                  </li>
                ) : (
                  items.map((item) => {
                    const canEdit = isPlatformAdmin || item.organization_id === organizationId;
                    return (
                      <li key={item.id} className="flex items-center justify-between gap-2 rounded-xl px-2 py-2.5 hover:bg-slate-50">
                        {isEditing && editItem.id === item.id ? (
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <input
                              value={editItem.name}
                              onChange={(e) => setEditItem({ ...editItem, name: e.target.value })}
                              className="flex-1 min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-[13px] text-slate-900"
                              autoFocus
                              onKeyDown={(e) => { if (e.key === "Enter") handleUpdate(); if (e.key === "Escape") setEditItem(null); }}
                            />
                            <button onClick={handleUpdate} className="rounded-lg bg-blue-50 px-3 py-2 text-[12px] font-extrabold text-blue-700">Simpan</button>
                            <button onClick={() => setEditItem(null)} className="rounded-lg p-2 text-slate-500" title="Batal"><X size={15} /></button>
                          </div>
                        ) : (
                          <>
                            <span className="text-[13.5px] font-bold text-slate-800 truncate">{item.name}</span>
                            {canEdit && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button onClick={() => setEditItem({ type: section.type, id: item.id, name: item.name })}
                                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-blue-700 hover:bg-blue-50 transition"
                                  title="Edit">
                                  <Pencil size={14} />
                                </button>
                                <button onClick={() => handleDelete(section.type, item.id)}
                                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-red-600 hover:bg-red-50 transition"
                                  title="Hapus">
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>

              {!isEditing && (
                <div className="flex gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/60">
                  <input
                    placeholder={section.placeholder}
                    value={newNames[section.type] || ""}
                    onChange={(e) => setNewNames((prev) => ({ ...prev, [section.type]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === "Enter") handleAdd(section.type); }}
                    className="flex-1 min-w-0 rounded-[10px] border border-slate-200 bg-white px-3 py-2.5 text-[13px] text-slate-900"
                  />
                  <button onClick={() => handleAdd(section.type)}
                    className="shrink-0 inline-flex items-center gap-2 rounded-[10px] bg-blue-700 px-4 py-2.5 text-[13px] font-extrabold text-white hover:bg-blue-800 transition">
                    <Plus size={15} /> Tambah
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5 max-w-[1080px] flex items-start gap-2.5 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3.5">
        <span className="text-blue-700 mt-0.5 shrink-0">
          <svg width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
        </span>
        <p className="text-[13px] font-semibold text-blue-900 leading-relaxed">
          Setiap jabatan dan status yang Anda tambahkan hanya muncul di instansi ini. Baris yang sudah dibuat bisa diedit atau dihapus lewat tombol pensil dan sampah di samping nama.
        </p>
      </div>
    </div>
  );
}
