import { useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { LogOut, Menu, X, type LucideIcon } from "lucide-react";
import { useAuth } from "../lib/auth";

export type NavItem = { to: string; label: string; icon: LucideIcon };

export function AppShell({ roleLabel, nav, children }: { roleLabel: string; nav: NavItem[]; children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className={`app-sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <span className="brand-mark">罗盘</span>
          <div><strong>个人战略罗盘</strong><small>{roleLabel}</small></div>
        </div>
        <button className="mobile-close" type="button" aria-label="关闭菜单" onClick={() => setOpen(false)}><X size={20} /></button>
        <nav>
          {nav.map((item) => {
            const Icon = item.icon;
            return <NavLink key={item.to} to={item.to} onClick={() => setOpen(false)}><Icon size={18} /><span>{item.label}</span></NavLink>;
          })}
        </nav>
        <div className="sidebar-user">
          <span className="avatar">{user?.name.slice(0, 1)}</span>
          <div><strong>{user?.name}</strong><small>{user?.email}</small></div>
          <button type="button" onClick={signOut} aria-label="退出登录" title="退出登录"><LogOut size={18} /></button>
        </div>
      </aside>
      {open && <button className="sidebar-backdrop" type="button" aria-label="关闭菜单" onClick={() => setOpen(false)} />}
      <main className="app-main">
        <button className="mobile-menu" type="button" onClick={() => setOpen(true)}><Menu size={20} /><span>菜单</span></button>
        {children}
      </main>
    </div>
  );
}
