import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { roleHome } from "./lib/api";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { PendingPage } from "./pages/PendingPage";
import { SuperAdminPage } from "./pages/SuperAdminPage";
import { CaptainPage } from "./pages/CaptainPage";
import { EmployeePage } from "./pages/EmployeePage";
import "./styles/global.css";

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? roleHome(user.role, user.status) : "/login"} replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/pending" element={<PendingPage />} />

      <Route path="/admin/overview" element={<ProtectedRoute roles={["super_admin"]}><SuperAdminPage view="overview" /></ProtectedRoute>} />
      <Route path="/admin/captains" element={<ProtectedRoute roles={["super_admin"]}><SuperAdminPage view="captains" /></ProtectedRoute>} />
      <Route path="/admin/users" element={<ProtectedRoute roles={["super_admin"]}><SuperAdminPage view="users" /></ProtectedRoute>} />
      <Route path="/admin/audit" element={<ProtectedRoute roles={["super_admin"]}><SuperAdminPage view="audit" /></ProtectedRoute>} />

      <Route path="/captain/overview" element={<ProtectedRoute roles={["captain"]}><CaptainPage view="overview" /></ProtectedRoute>} />
      <Route path="/captain/members" element={<ProtectedRoute roles={["captain"]}><CaptainPage view="members" /></ProtectedRoute>} />
      <Route path="/captain/roles" element={<ProtectedRoute roles={["captain"]}><CaptainPage view="roles" /></ProtectedRoute>} />
      <Route path="/captain/feedback" element={<ProtectedRoute roles={["captain"]}><CaptainPage view="feedback" /></ProtectedRoute>} />
     <Route path="/captain/development" element={<ProtectedRoute roles={["captain"]}><CaptainPage view="development" /></ProtectedRoute>} />
      <Route path="/captain/work/today" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="today" /></ProtectedRoute>} />
      <Route path="/captain/work/stores" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="stores" /></ProtectedRoute>} />
      <Route path="/captain/work/performance" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="performance" /></ProtectedRoute>} />
      <Route path="/captain/work/feedback" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="feedback" /></ProtectedRoute>} />
      <Route path="/captain/work/compass" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="compass" /></ProtectedRoute>} />
      <Route path="/captain/work/reviews" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="reviews" /></ProtectedRoute>} />
      <Route path="/captain/work/ai" element={<ProtectedRoute roles={["captain"]}><EmployeePage view="ai" /></ProtectedRoute>} />

      <Route path="/employee/today" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="today" /></ProtectedRoute>} />
      <Route path="/employee/stores" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="stores" /></ProtectedRoute>} />
      <Route path="/employee/performance" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="performance" /></ProtectedRoute>} />
      <Route path="/employee/feedback" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="feedback" /></ProtectedRoute>} />
      <Route path="/employee/compass" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="compass" /></ProtectedRoute>} />
      <Route path="/employee/reviews" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="reviews" /></ProtectedRoute>} />
      <Route path="/employee/ai" element={<ProtectedRoute roles={["employee", "captain"]}><EmployeePage view="ai" /></ProtectedRoute>} />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider><App /></AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
