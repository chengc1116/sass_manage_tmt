import { Clock3, LogOut, RefreshCw } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { roleHome } from "../lib/api";

export function PendingPage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace />;
  if (user.status !== "pending") return <Navigate to={roleHome(user.role, user.status)} replace />;

  async function check() {
    await refresh();
  }

  return (
    <main className="pending-page">
      <section>
        <div className="pending-icon"><Clock3 size={30} /></div>
        <span className="eyebrow">账号已创建</span>
        <h1>{user.role === "captain" ? "等待超级管理员确认" : "等待船长确认"}</h1>
        <p>{user.name}，你的注册申请已提交。{user.role === "captain" ? "通过后将创建团队，并开通个人工作台和团队管理。" : "确认后即可进入员工工作台。"}</p>
        <div className="pending-account"><span>你的登录账号</span><strong>{(location.state as { account?: string } | null)?.account || user.email}</strong><small>请妥善保存，登录时不需要填写个人邮箱。</small></div>
        <div className="pending-actions">
          <button className="primary-button" type="button" onClick={check}><RefreshCw size={17} />检查状态</button>
          <button className="secondary-button" type="button" onClick={async () => { await logout(); navigate("/login"); }}><LogOut size={17} />退出登录</button>
        </div>
      </section>
    </main>
  );
}
