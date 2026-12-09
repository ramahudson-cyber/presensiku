import { Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import WelcomePage from "../pages/auth/WelcomePage";
import SignInPage from "../pages/auth/SignInPage";
import ChangePasswordPage from "../pages/auth/ChangePasswordPage";
import UnauthorizedPage from "../pages/UnauthorizedPage";
import BlockPage from "../pages/BlockPage";
import NotFoundPage from "../pages/NotFoundPage";
import DiagnosaSesiPage from "../pages/DiagnosaSesiPage";

import ProtectedRoute from "./ProtectedRoute";
import PlatformGuard from "../lib/PlatformGuard";
import AdminLayout from "../layouts/AdminLayout";
import AppBootSkeleton from "../components/AppBootSkeleton";
import { useAuth } from "../context/AuthContext";

// M7: halaman di-lazy per route group (admin / pegawai / kepala unit) agar
// bundle awal tidak memuat ke-40 halaman sekaligus. Eager dipertahankan
// untuk halaman boot & auth (Welcome, login, ubah password, halaman error,
// diagnosa sesi) supaya alur masuk tidak menunggu chunk.
// Halaman wajah memuat face-api.js (±660 KB). Di-lazy agar bobot itu TIDAK
// ikut terunduh pegawai yang fitur wajahnya dimatikan.
const DashboardPage = lazy(() => import("../pages/admin/DashboardPage"));
const EmployeesPage = lazy(() => import("../pages/admin/EmployeesPage"));
const AttendancePage = lazy(() => import("../pages/attendance/AttendancePage"));
const AttendanceHistoryPage = lazy(() => import("../pages/admin/AttendanceHistoryPage"));
const SecurityAttendancePage = lazy(() => import("../pages/admin/SecurityAttendancePage"));
const OvertimeManagementPage = lazy(() => import("../pages/admin/OvertimeManagementPage"));
const OvertimeDashboard = lazy(() => import("../pages/employee/overtime/OvertimeDashboard"));
const OvertimeFormPage = lazy(() => import("../pages/employee/overtime/OvertimeFormPage"));
const OvertimeHistoryPage = lazy(() => import("../pages/employee/overtime/OvertimeHistoryPage"));
const OvertimeDetailPage = lazy(() => import("../pages/employee/overtime/OvertimeDetailPage"));
const OvertimeRulesPage = lazy(() => import("../pages/employee/overtime/OvertimeRulesPage"));
const PengaturanPage = lazy(() => import("../pages/admin/PengaturanPage"));
const EmployeeDashboard = lazy(() => import("../pages/employee/EmployeeDashboard"));
const EmployeeNotificationsPage = lazy(() => import("../pages/employee/EmployeeNotificationsPage"));
const NotificationSettingsPage = lazy(() => import("../pages/employee/NotificationSettingsPage"));
const EmployeeSchedule = lazy(() => import("../pages/employee/EmployeeSchedule"));
const EmployeeProfile = lazy(() => import("../pages/employee/EmployeeProfile"));
const EmployeeHistory = lazy(() => import("../pages/employee/EmployeeHistory"));
const EmployeeHistoryAll = lazy(() => import("../pages/employee/EmployeeHistoryAll"));
const EmployeeEditProfile = lazy(() => import("../pages/employee/EmployeeEditProfile"));
const FaceEnrollmentPage = lazy(() => import("../pages/employee/FaceEnrollmentPage"));
const SchedulingPage = lazy(() => import("../pages/admin/SchedulingPage"));
const LeaveManagementPage = lazy(() => import("../pages/admin/LeaveManagementPage"));
const LeaveRequestPage = lazy(() => import("../pages/employee/LeaveRequestPage"));
const SanggahanPage = lazy(() => import("../pages/admin/SanggahanPage"));
const SanggahPage = lazy(() => import("../pages/employee/SanggahPage"));
const AnnouncementsPage = lazy(() => import("../pages/admin/AnnouncementsPage"));
const PayrollPage = lazy(() => import("../pages/admin/PayrollPage"));
const EmployeeSalary = lazy(() => import("../pages/employee/EmployeeSalary"));
const OrganizationsPage = lazy(() => import("../pages/admin/OrganizationsPage"));
const KepalaUnitDashboard = lazy(() => import("../pages/kepala_unit/MonitoringDashboardPage"));

function RoleBasedDashboard() {
  const { user } = useAuth();
  if (user?.role === "kepala_unit") {
    return <KepalaUnitDashboard />;
  }
  return <DashboardPage />;
}

function AppRoutes() {
  return (
    <Suspense fallback={<AppBootSkeleton />}>
    <Routes>
      {/* PUBLIC */}
      <Route path="/" element={<WelcomePage />} />
      <Route path="/login" element={<SignInPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/block" element={<BlockPage />} />
      {/* Diagnosa sesi: publik & tanpa proteksi supaya tetap bisa dibuka
          walau sesi hilang — di sinilah masalahnya didiagnosis. */}
      <Route path="/cek-sesi" element={<DiagnosaSesiPage />} />

      {/* ADMIN */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas", "kepala_unit"]}>
            <PlatformGuard>
              <AdminLayout />
            </PlatformGuard>
          </ProtectedRoute>
        }
      >
        <Route index element={<RoleBasedDashboard />} />
        <Route path="employees" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <EmployeesPage />
          </ProtectedRoute>
        } />
        {/* Admin tidak melakukan presensi. Tautan lama/bookmark ke
            /admin/attendance dialihkan ke Riwayat Absensi agar tidak dead-end. */}
        <Route path="attendance" element={<Navigate to="/admin/attendance-history" replace />} />
        <Route path="attendance-history" element={<AttendanceHistoryPage />} />
        <Route path="keamanan-absensi" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <SecurityAttendancePage />
          </ProtectedRoute>
        } />
        <Route path="overtime" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <OvertimeManagementPage />
          </ProtectedRoute>
        } />
        <Route path="schedules" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <SchedulingPage />
          </ProtectedRoute>
        } />
        <Route path="leave" element={<LeaveManagementPage />} />
        <Route path="sanggahan" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <SanggahanPage />
          </ProtectedRoute>
        } />
        <Route path="payroll" element={<PayrollPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="organizations" element={
          <ProtectedRoute allowedRoles={["super_admin"]}>
            <OrganizationsPage />
          </ProtectedRoute>
        } />
        <Route path="settings" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas"]}>
            <PengaturanPage />
          </ProtectedRoute>
        } />
        <Route path="profile" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas", "kepala_unit"]}>
            <EmployeeProfile />
          </ProtectedRoute>
        } />
        <Route path="profile/edit" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas", "kepala_unit"]}>
            <EmployeeEditProfile />
          </ProtectedRoute>
        } />
        {/* Kotak masuk pengumuman untuk admin — sebelumnya hanya ada rute
            /employee/notifications (guard pegawai), jadi admin tidak bisa
            membuka inbox dari lonceng. */}
        <Route path="notifications" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas", "kepala_unit"]}>
            <EmployeeNotificationsPage />
          </ProtectedRoute>
        } />
        <Route path="notification-settings" element={
          <ProtectedRoute allowedRoles={["super_admin", "admin", "admin_puskesmas", "kepala_unit"]}>
            <NotificationSettingsPage />
          </ProtectedRoute>
        } />
      </Route>

      {/* PEGAWAI — wajib login (data tetap dilindungi RLS; guard ini
          menutup render halaman kosong saat sesi belum/hilang) */}
      <Route
        path="/employee"
        element={
          <ProtectedRoute allowedRoles={["pegawai"]}>
            <PlatformGuard>
              <AdminLayout />
            </PlatformGuard>
          </ProtectedRoute>
        }
      >
        <Route index element={<EmployeeDashboard />} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="notifications" element={<EmployeeNotificationsPage />} />
        <Route path="notification-settings" element={<NotificationSettingsPage />} />
        <Route path="schedule" element={<EmployeeSchedule />} />
        <Route path="profile" element={<EmployeeProfile />} />
        <Route path="profile/edit" element={<EmployeeEditProfile />} />
        <Route path="face-enrollment" element={<FaceEnrollmentPage />} />
        <Route path="history" element={<EmployeeHistory />} />
        <Route path="history/all" element={<EmployeeHistoryAll />} />
        <Route path="leave" element={<LeaveRequestPage />} />
        <Route path="sanggah" element={<SanggahPage />} />
        <Route path="overtime" element={<OvertimeDashboard />} />
        <Route path="overtime/request" element={<OvertimeFormPage />} />
        <Route path="overtime/history" element={<OvertimeHistoryPage />} />
        <Route path="overtime/rules" element={<OvertimeRulesPage />} />
        <Route path="overtime/:id" element={<OvertimeDetailPage />} />
        <Route path="salary" element={<EmployeeSalary />} />
      </Route>

      {/* UBAH PASSWORD (wajib untuk first login) */}
      <Route
        path="/ubah-password"
        element={
          <ProtectedRoute>
            <ChangePasswordPage />
          </ProtectedRoute>
        }
      />

      {/* REDIRECT */}
      <Route path="/dashboard" element={<Navigate to="/admin" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}

export default AppRoutes;
