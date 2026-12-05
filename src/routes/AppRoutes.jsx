import { Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import WelcomePage from "../pages/auth/WelcomePage";
import SignInPage from "../pages/auth/SignInPage";
import ChangePasswordPage from "../pages/auth/ChangePasswordPage";
import DashboardPage from "../pages/admin/DashboardPage";
import EmployeesPage from "../pages/admin/EmployeesPage";
import AttendancePage from "../pages/attendance/AttendancePage";
import AttendanceHistoryPage from "../pages/admin/AttendanceHistoryPage";
import SecurityAttendancePage from "../pages/admin/SecurityAttendancePage";
import OvertimeManagementPage from "../pages/admin/OvertimeManagementPage";
import OvertimeDashboard from "../pages/employee/overtime/OvertimeDashboard";
import OvertimeFormPage from "../pages/employee/overtime/OvertimeFormPage";
import OvertimeHistoryPage from "../pages/employee/overtime/OvertimeHistoryPage";
import OvertimeDetailPage from "../pages/employee/overtime/OvertimeDetailPage";
import OvertimeRulesPage from "../pages/employee/overtime/OvertimeRulesPage";
import PengaturanPage from "../pages/admin/PengaturanPage";
import EmployeeDashboard from "../pages/employee/EmployeeDashboard";
import EmployeeNotificationsPage from "../pages/employee/EmployeeNotificationsPage";
import EmployeeSchedule from "../pages/employee/EmployeeSchedule";
import EmployeeProfile from "../pages/employee/EmployeeProfile";
import EmployeeHistory from "../pages/employee/EmployeeHistory";
import EmployeeHistoryAll from "../pages/employee/EmployeeHistoryAll";
import EmployeeEditProfile from "../pages/employee/EmployeeEditProfile";
// Halaman wajah memuat face-api.js (±660 KB). Di-lazy agar bobot itu TIDAK
// ikut terunduh pegawai yang fitur wajahnya dimatikan.
const FaceEnrollmentPage = lazy(() => import("../pages/employee/FaceEnrollmentPage"));
import SchedulingPage from "../pages/admin/SchedulingPage";
import LeaveManagementPage from "../pages/admin/LeaveManagementPage";
import LeaveRequestPage from "../pages/employee/LeaveRequestPage";
import SanggahanPage from "../pages/admin/SanggahanPage";
import SanggahPage from "../pages/employee/SanggahPage";
import AnnouncementsPage from "../pages/admin/AnnouncementsPage";
import PayrollPage from "../pages/admin/PayrollPage";
import EmployeeSalary from "../pages/employee/EmployeeSalary";
import OrganizationsPage from "../pages/admin/OrganizationsPage";
import UnauthorizedPage from "../pages/UnauthorizedPage";
import BlockPage from "../pages/BlockPage";
import NotFoundPage from "../pages/NotFoundPage";
import DiagnosaSesiPage from "../pages/DiagnosaSesiPage";

import ProtectedRoute from "./ProtectedRoute";
import PlatformGuard from "../lib/PlatformGuard";
import AdminLayout from "../layouts/AdminLayout";
import { useAuth } from "../context/AuthContext";

import KepalaUnitDashboard from "../pages/kepala_unit/MonitoringDashboardPage";

function RoleBasedDashboard() {
  const { user } = useAuth();
  if (user?.role === "kepala_unit") {
    return <KepalaUnitDashboard />;
  }
  return <DashboardPage />;
}

function AppRoutes() {
  return (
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
        <Route path="schedule" element={<EmployeeSchedule />} />
        <Route path="profile" element={<EmployeeProfile />} />
        <Route path="profile/edit" element={<EmployeeEditProfile />} />
        <Route path="face-enrollment" element={
          <Suspense fallback={null}><FaceEnrollmentPage /></Suspense>
        } />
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
  );
}

export default AppRoutes;
