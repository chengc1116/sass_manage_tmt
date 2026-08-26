import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { roleHome, type UserRole } from "../lib/api";
import { Loading } from "./ui";

export function ProtectedRoute({ roles, children }: { roles: UserRole[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.status === "pending") return <Navigate to="/pending" replace />;
  if (!roles.includes(user.role)) return <Navigate to={roleHome(user.role, user.status)} replace />;
  return children;
}
